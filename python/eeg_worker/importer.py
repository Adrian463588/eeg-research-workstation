"""Multi-format EEG file probing and immutable workspace ingestion."""

from __future__ import annotations

import hashlib
import math
import os
import shutil
import uuid
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import TYPE_CHECKING, Any

from .constants import NATIVE_MNE_EXTENSIONS, TABULAR_EXTENSIONS, UNIT_TO_VOLTS

if TYPE_CHECKING:
    import mne
    import pandas as pd


class ImportValidationError(ValueError):
    """Structured ingestion validation failure leaving database/workspace unmodified."""

    def __init__(self, code: str, message: str, remediation: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.remediation = remediation


class RecordCountMismatch(ValueError):
    """The declared EDF/BDF sampling records disagree with the binary payload."""


def compute_sha256(path: Path) -> str:
    """Compute SHA-256 digest of a local file without altering it."""
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def edf_layout(path: Path) -> dict[str, Any]:
    """Validate fixed-width headers and whole binary record counts before MNE."""
    is_bdf = path.suffix.lower() == ".bdf"
    width = 3 if is_bdf else 2
    with path.open("rb") as stream:
        fixed = stream.read(256)
        if os.fstat(stream.fileno()).st_size <= 256:
            raise ValueError("The file is incomplete and contains no signal data.")
        if len(fixed) != 256 or fixed[:8] != (b"\xffBIOSEMI" if is_bdf else b"0       "):
            raise ValueError("Invalid EDF/BDF signature or incomplete fixed header.")
        count = int(fixed[252:256])
        header_bytes = int(fixed[184:192])
        declared = int(fixed[236:244])
        seconds = float(fixed[244:252])
        if not (1 <= count <= 4096 and header_bytes == 256 * (1 + count)
                and math.isfinite(seconds) and seconds > 0 and declared >= -1):
            raise ValueError("Invalid EDF/BDF channel count, header size, duration or record count.")
        columns = stream.read(256 * count)
        if len(columns) != 256 * count:
            raise ValueError("Incomplete EDF/BDF signal headers.")
        def field(offset, index, parse):
            start = offset * count + index * 8
            return parse(columns[start:start + 8])
        samples = [field(216, index, int) for index in range(count)]
        if min(samples) <= 0:
            raise ValueError("Every EDF/BDF signal must declare positive samples per record.")
        for index in range(count):
            low, high = (field(offset, index, float) for offset in (104, 112))
            lo_code, hi_code = (field(offset, index, int) for offset in (120, 128))
            if (not math.isfinite(low) or not math.isfinite(high) or low == high
                    or not -(1 << (width * 8 - 1)) <= lo_code < hi_code < (1 << (width * 8 - 1))):
                raise ValueError("Invalid EDF/BDF channel calibration.")
        payload = os.fstat(stream.fileno()).st_size - header_bytes
    stride = sum(samples) * width
    records, remainder = divmod(payload, stride)
    if remainder or records < 1 or (declared != -1 and records != declared):
        raise RecordCountMismatch(f"Header declares {declared} data records; payload contains {records} complete records "
                                  f"and {remainder} trailing bytes. Obtain a verified export before analysis.")
    return {"declared_records": declared, "records": records, "payload_bytes": payload,
            "record_duration_s": seconds, "sample_rates_hz": sorted({n / seconds for n in samples})}


def _probe_native_header(path: Path, ext: str) -> dict[str, Any]:
    """Read native EEG file header safely without preloading full sample matrix."""
    import warnings

    if ext in {".edf", ".bdf"} and path.stat().st_size <= 256:
        raise ValueError("The file is incomplete and contains no signal data.")

    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        raw = _load_native_raw(path, ext, preload=False)
    sfreq = float(raw.info["sfreq"])
    duration_s = float(raw.n_times / sfreq) if sfreq > 0 else 0.0
    warn_msgs = sorted({str(w.message) for w in caught})
    return {
        "channel_names": list(raw.ch_names),
        "n_channels": len(raw.ch_names),
        "sfreq_hz": sfreq,
        "n_samples": int(raw.n_times),
        "duration_s": round(duration_s, 3),
        "parser_warnings": warn_msgs,
    }


def probe_recording(source_path: Path) -> dict[str, Any]:
    """Detect format, container validity, companion file needs, and tabular column headers."""
    path = Path(source_path)
    if path.is_dir():
        extensions = NATIVE_MNE_EXTENSIONS | TABULAR_EXTENSIONS
        candidates = sorted(
            file for file in path.rglob("*")
            if file.suffix.lower() in extensions and file.is_file()
        )
        return {
            "supported": False,
            "format": "directory",
            "error_code": "RECORDING_FILE_REQUIRED",
            "message": "Select a recording from this folder.",
            "remediation": "Browse for the recording file directly if it is not listed.",
            "recording_files": [
                {
                    "path": str(file),
                    "relative_entry": file.relative_to(path).as_posix(),
                    "format": file.suffix[1:].lower(),
                }
                for file in candidates
            ],
        }
    if not path.is_file():
        return {
            "supported": False,
            "format": "missing",
            "error_code": "FILE_NOT_FOUND",
            "message": f"File not found: {path}",
            "remediation": "Select an existing local EEG file.",
        }

    ext = path.suffix.lower()
    if ext in NATIVE_MNE_EXTENSIONS:
        companions: list[str] = []
        if ext == ".vhdr":
            stem = path.with_suffix("")
            for comp in (stem.with_suffix(".eeg"), stem.with_suffix(".vmrk")):
                if not comp.exists():
                    companions.append(comp.name)
        if companions:
            return {
                "supported": False,
                "format": ext.lstrip("."),
                "requires_mapping": False,
                "missing_companions": companions,
                "error_code": "MISSING_COMPANIONS",
                "message": f"Missing companion BrainVision file(s): {', '.join(companions)}",
                "remediation": "Keep .vhdr, .eeg, and .vmrk files in the same directory.",
            }
        try:
            integrity = edf_layout(path) if ext in {".edf", ".bdf"} else {}
            header_meta = _probe_native_header(path, ext)
        except RecordCountMismatch as exc:
            return {"supported": False, "format": ext[1:], "requires_mapping": False,
                    "error_code": "CORRUPT_SOURCE", "message": str(exc),
                    "remediation": "Obtain a verified recording export. The original bytes were preserved."}
        except (OSError, ValueError, RuntimeError, EOFError) as exc:
            return {
                "supported": False,
                "format": ext.lstrip("."),
                "requires_mapping": False,
                "error_code": "INVALID_EEG_FILE",
                "message": f"Failed to parse {ext} header: {exc}",
                "remediation": "Verify the file is not truncated or corrupted and matches its container extension.",
            }
        return {
            "supported": True,
            "format": ext.lstrip("."),
            "requires_mapping": False,
            "missing_companions": companions,
            "size_bytes": path.stat().st_size,
            "sha256": compute_sha256(path),
            "source_integrity": integrity,
            **header_meta,
        }

    if ext in TABULAR_EXTENSIONS:
        columns, preview_rows, error_msg = _preview_tabular(path, max_rows=50)
        if error_msg or not columns:
            return {
                "supported": False,
                "format": ext.lstrip("."),
                "requires_mapping": True,
                "error_code": "INVALID_TABULAR_FILE",
                "message": error_msg or f"Could not inspect tabular columns in {path.name}",
                "remediation": "Ensure the file has a valid header row and numeric samples.",
            }
        return {
            "supported": True,
            "format": ext.lstrip("."),
            "requires_mapping": True,
            "columns": columns,
            "preview_rows": preview_rows,
            "size_bytes": path.stat().st_size,
            "sha256": compute_sha256(path),
        }

    return {
        "supported": False,
        "format": ext.lstrip(".") or "unknown",
        "requires_mapping": False,
        "error_code": "UNSUPPORTED_FORMAT",
        "message": f"Unsupported proprietary or unknown format '{path.suffix or path.name}'.",
        "remediation": (
            "Export recording from vendor software as EDF/EDF+, BDF, BrainVision (.vhdr), "
            "EEGLAB (.set), FIF (.fif), or mapped CSV/TSV/XLSX with sampling rate and unit."
        ),
    }


def _read_xlsx_dataframe(path: Path) -> pd.DataFrame:
    """Minimal OOXML .xlsx reader using stdlib zipfile + XML without external deps."""
    import pandas as pd

    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with zipfile.ZipFile(path, "r") as zf:
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root_ss = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root_ss.findall(f"{ns}si"):
                text = "".join(t.text or "" for t in si.iter(f"{ns}t"))
                shared_strings.append(text)

        sheet_names = sorted(
            name for name in zf.namelist() if name.startswith("xl/worksheets/sheet") and name.endswith(".xml")
        )
        if not sheet_names:
            raise ImportValidationError("INVALID_XLSX", "Workbook contains no worksheet XML.", "Verify .xlsx file.")
        root = ET.fromstring(zf.read(sheet_names[0]))

    rows: list[list[Any]] = []
    for row_el in root.findall(f".//{ns}sheetData/{ns}row"):
        row_vals: list[Any] = []
        for cell in row_el.findall(f"{ns}c"):
            ctype = cell.attrib.get("t", "")
            val_el = cell.find(f"{ns}v")
            is_el = cell.find(f"{ns}is")
            if ctype == "inlineStr" and is_el is not None:
                row_vals.append("".join(t.text or "" for t in is_el.iter(f"{ns}t")))
            elif ctype == "s" and val_el is not None and val_el.text is not None:
                row_vals.append(shared_strings[int(val_el.text)])
            elif val_el is not None and val_el.text is not None:
                try:
                    row_vals.append(float(val_el.text))
                except ValueError:
                    row_vals.append(val_el.text)
            else:
                row_vals.append("")
        if row_vals:
            rows.append(row_vals)

    if len(rows) < 2:
        raise ImportValidationError("EMPTY_TABULAR", "Spreadsheet has fewer than 2 rows.", "Include header and samples.")
    headers = [str(c).strip() for c in rows[0]]
    return pd.DataFrame(rows[1:], columns=headers)


def _read_tabular_dataframe(path: Path, header_rows: int = 1) -> pd.DataFrame:
    import pandas as pd

    ext = path.suffix.lower()
    if ext == ".csv":
        return pd.read_csv(path, skiprows=max(0, header_rows - 1))
    if ext == ".tsv":
        return pd.read_csv(path, sep="\t", skiprows=max(0, header_rows - 1))
    if ext == ".xlsx":
        return _read_xlsx_dataframe(path)
    raise ImportValidationError("UNSUPPORTED_FORMAT", f"Unsupported tabular extension {ext}.")


def _preview_tabular(path: Path, max_rows: int = 50) -> tuple[list[str], list[dict[str, Any]], str | None]:
    try:
        import numpy as np

        df = _read_tabular_dataframe(path)
        preview_df = df.head(max_rows).replace({np.nan: None})
        return [str(c) for c in preview_df.columns], preview_df.to_dict(orient="records"), None
    except (OSError, ValueError, ImportValidationError) as exc:
        return [], [], str(exc)


def _load_native_raw(path: Path, ext: str, preload: bool = True) -> mne.io.BaseRaw:
    import contextlib
    import io

    import mne

    mne_loaders = {
        ".edf": mne.io.read_raw_edf,
        ".bdf": mne.io.read_raw_bdf,
        ".vhdr": mne.io.read_raw_brainvision,
        ".set": mne.io.read_raw_eeglab,
        ".fif": mne.io.read_raw_fif,
    }
    loader = mne_loaders.get(ext)
    if loader is None:
        raise ImportValidationError("UNSUPPORTED_FORMAT", f"No MNE reader for {ext}.")
    # Suppress MNE stderr/stdout header chatter; warnings.catch_warnings preserves metadata warnings
    buf = io.StringIO()
    prev_level = mne.set_log_level("CRITICAL", return_old_level=True)
    try:
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
            return loader(path, preload=preload, verbose="CRITICAL")
    finally:
        mne.set_log_level(prev_level)


def _build_raw_from_tabular(path: Path, mapping: dict[str, Any] | None) -> mne.io.RawArray:
    import mne
    import numpy as np
    import pandas as pd

    if not mapping:
        raise ImportValidationError(
            "MISSING_CSV_MAPPING",
            "Tabular EEG files require explicit channel columns, unit, and sampling rate.",
            "Provide channel_columns, unit (uV/mV/V), and sfreq_hz > 0.",
        )

    channel_cols = mapping.get("channel_columns") or []
    unit_raw = str(mapping.get("unit", "")).strip().lower()
    sfreq = mapping.get("sfreq_hz")

    if not channel_cols or not isinstance(channel_cols, list):
        raise ImportValidationError(
            "MISSING_CSV_MAPPING",
            "Missing non-empty 'channel_columns' list in tabular mapping.",
            "Select at least one numeric EEG channel column.",
        )
    if unit_raw not in UNIT_TO_VOLTS:
        raise ImportValidationError(
            "MISSING_CSV_MAPPING",
            f"Missing or invalid voltage unit '{unit_raw}'.",
            "Specify explicit unit: 'uV', 'mV', or 'V'.",
        )
    if sfreq is None or float(sfreq) <= 0.0:
        raise ImportValidationError(
            "MISSING_CSV_MAPPING",
            "Missing or non-positive 'sfreq_hz' sampling rate.",
            "Provide sampling frequency in Hz (e.g., 128, 256, 500).",
        )

    header_rows = int(mapping.get("header_rows", 1))
    df = _read_tabular_dataframe(path, header_rows=header_rows)
    missing_cols = [col for col in channel_cols if col not in df.columns]
    if missing_cols:
        raise ImportValidationError(
            "MISSING_CSV_MAPPING",
            f"Channel columns not found in file: {missing_cols}",
            "Match mapped column names exactly to file header.",
        )

    scale_to_volts = UNIT_TO_VOLTS[unit_raw]
    numeric_df = df[channel_cols].apply(pd.to_numeric, errors="coerce")
    if numeric_df.isna().any().any():
        raise ImportValidationError(
            "INVALID_TABULAR_VALUES",
            "Non-numeric or missing values found in mapped EEG channel columns.",
            "Clean or map only numeric amplitude columns.",
        )
    data_volts = numeric_df.to_numpy(dtype=np.float64).T * scale_to_volts
    info = mne.create_info(ch_names=[str(c) for c in channel_cols], sfreq=float(sfreq), ch_types="eeg")
    return mne.io.RawArray(data_volts, info, verbose=False)


def import_recording(
    source_path: Path,
    workspace_dir: Path,
    participant_id: str,
    csv_mapping: dict[str, Any] | None = None,
    recording_id: str | None = None,
    consent_ref: str = "",
    protocol_name: str = "resting_or_stress",
) -> dict[str, Any]:
    """Validate, copy raw read-only bytes into workspace, and write canonical SI-Volt FIF."""
    src = Path(source_path)
    probe = probe_recording(src)
    if not probe.get("supported"):
        raise ImportValidationError(
            str(probe.get("error_code", "UNSUPPORTED_FORMAT")),
            str(probe.get("message", "Unsupported file format.")),
            str(probe.get("remediation", "")),
        )

    ext = src.suffix.lower()
    import warnings

    parser_warnings: list[str] = list(probe.get("parser_warnings") or [])
    if ext in TABULAR_EXTENSIONS:
        raw = _build_raw_from_tabular(src, csv_mapping)
    else:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            raw = _load_native_raw(src, ext)
        parser_warnings = sorted(set(parser_warnings) | {str(w.message) for w in caught})

    rec_id = recording_id or str(uuid.uuid4())
    src_sha256 = str(probe["sha256"])

    raw_dest_dir = Path(workspace_dir) / "raw" / rec_id
    proc_dest_dir = Path(workspace_dir) / "processed" / rec_id
    raw_dest_dir.mkdir(parents=True, exist_ok=True)
    proc_dest_dir.mkdir(parents=True, exist_ok=True)

    raw_copy_path = raw_dest_dir / src.name
    if not raw_copy_path.exists():
        shutil.copyfile(src, raw_copy_path)
    if compute_sha256(raw_copy_path) != src_sha256:
        raise ImportValidationError("CHECKSUM_MISMATCH", "Copied raw file SHA-256 mismatch.")
    try:
        os.chmod(raw_copy_path, 0o444)
    except OSError:
        pass

    canonical_raw_path = proc_dest_dir / "canonical_raw.fif"
    raw.save(canonical_raw_path, overwrite=True, verbose=False)

    ch_types = raw.get_channel_types()
    channels = [
        {
            "index": idx,
            "name": name,
            "ch_type": ch_types[idx],
            "unit": "uV",
            "is_bad": name in raw.info.get("bads", []),
        }
        for idx, name in enumerate(raw.ch_names)
    ]
    events = [
        {
            "onset_s": float(ann["onset"]),
            "duration_s": float(ann["duration"]),
            "description": str(ann["description"]),
        }
        for ann in raw.annotations
    ]

    return {
        "recording_id": rec_id,
        "participant_id": participant_id,
        "consent_ref": consent_ref,
        "protocol_name": protocol_name,
        "format": str(probe["format"]),
        "sha256": src_sha256,
        "raw_copy_path": str(raw_copy_path),
        "canonical_raw_path": str(canonical_raw_path),
        "sfreq_hz": float(raw.info["sfreq"]),
        "n_samples": int(raw.n_times),
        "duration_s": float(raw.n_times / raw.info["sfreq"]),
        "display_unit": "uV",
        "read_only_verified": True,
        "warnings": parser_warnings,
        "source_integrity": probe.get("source_integrity", {}),
        "channels": channels,
        "events": events,
    }
