"""Multi-format EEG file probing and immutable workspace ingestion."""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import shutil
import uuid
import xml.etree.ElementTree as ET
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import TYPE_CHECKING, Any

from .constants import NATIVE_MNE_EXTENSIONS, TABULAR_EXTENSIONS, UNIT_TO_VOLTS

if TYPE_CHECKING:
    import mne
    import pandas as pd

_EDF_SIGNATURES = {b"0       ": "edf", b"\xffBIOSEMI": "bdf"}
_PARTIAL_DESCRIPTION = "EEG_WORKSTATION_INCOMPLETE_SOURCE_REVIEW_ONLY"
_APPROVED_PARTIAL_DESCRIPTION = "EEG_WORKSTATION_APPROVED_PARTIAL_RECORDING"
_MAX_PARTIAL_BYTES = 256 * 1024**2


class ImportValidationError(ValueError):
    """Structured ingestion validation failure leaving database/workspace unmodified."""

    def __init__(
        self, code: str, message: str, remediation: str = "", integrity=None
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.remediation = remediation
        self.integrity = integrity


class RecordCountMismatch(ValueError):
    """The declared EDF/BDF sampling records disagree with the binary payload."""


def compute_sha256(path: Path) -> str:
    """Compute SHA-256 digest of a local file without altering it."""
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _inspect_edf_layout(
    path: Path,
) -> tuple[dict[str, Any], list[tuple[int, int, int, int]]]:
    """Read the fixed header and binary record boundaries without decoder inference."""
    with path.open("rb") as stream:
        fixed = stream.read(256)
        detected = _EDF_SIGNATURES.get(fixed[:8])
        if len(fixed) == 256 and os.fstat(stream.fileno()).st_size == 256:
            raise ValueError(
                "The file contains only a fixed header and no signal data."
            )
        if len(fixed) != 256 or detected is None:
            raise ValueError("Invalid EDF/BDF signature or incomplete fixed header.")
        width = 3 if detected == "bdf" else 2
        count = int(fixed[252:256])
        header_bytes = int(fixed[184:192])
        declared = int(fixed[236:244])
        seconds = float(fixed[244:252])
        if not (
            1 <= count <= 4096
            and header_bytes == 256 * (1 + count)
            and math.isfinite(seconds)
            and seconds > 0
            and declared >= -1
            and math.isfinite(seconds * max(declared, 1))
        ):
            raise ValueError(
                "Invalid EDF/BDF channel count, header size, duration or record count."
            )
        columns = stream.read(256 * count)
        if len(columns) != 256 * count:
            raise ValueError("Incomplete EDF/BDF signal headers.")

        def field(offset, index, parse):
            start = offset * count + index * 8
            return parse(columns[start : start + 8])

        samples = [field(216, index, int) for index in range(count)]
        if min(samples) <= 0:
            raise ValueError(
                "Every EDF/BDF signal must declare positive samples per record."
            )
        labels = [
            columns[index * 16 : (index + 1) * 16].decode("latin-1").strip()
            for index in range(count)
        ]
        if not all(labels):
            raise ValueError("Every EDF/BDF signal must have a label.")
        first = 0
        restricted = []
        encoding_min = -(1 << (width * 8 - 1))
        encoding_max = -encoding_min - 1
        for index, label in enumerate(labels):
            low, high = (field(offset, index, float) for offset in (104, 112))
            lo_code, hi_code = (field(offset, index, int) for offset in (120, 128))
            if (
                not math.isfinite(high - low)
                or low == high
                or not encoding_min <= lo_code < hi_code <= encoding_max
            ):
                raise ValueError("Invalid EDF/BDF channel calibration.")
            end = first + samples[index]
            if (lo_code, hi_code) != (
                encoding_min,
                encoding_max,
            ) and label.casefold() not in {
                "status",
                "trigger",
                "edf annotations",
                "bdf annotations",
            }:
                restricted.append((first, end, lo_code, hi_code))
            first = end
        payload = os.fstat(stream.fileno()).st_size - header_bytes
    stride = sum(samples) * width
    records, remainder = divmod(payload, stride)
    signal_samples = [
        n
        for label, n in zip(labels, samples, strict=True)
        if label not in {"EDF Annotations", "BDF Annotations"}
    ]
    rates = sorted({n / seconds for n in signal_samples})
    if (
        not rates
        or not all(math.isfinite(rate) for rate in rates)
        or not math.isfinite(records * seconds)
    ):
        raise ValueError("Invalid EDF/BDF signal sampling metadata.")
    return {
        "format": detected,
        "header_bytes": header_bytes,
        "record_bytes": stride,
        "declared_records": declared,
        "records": records,
        "trailing_bytes": remainder,
        "payload_bytes": payload,
        "expected_payload_bytes": None if declared == -1 else declared * stride,
        "record_duration_s": seconds,
        "sample_rates_hz": rates,
        "declared_duration_s": None if declared == -1 else declared * seconds,
        "available_duration_s": records * seconds,
        "validated_duration_s": None,
        "continuous": fixed[192:197] not in {b"EDF+D", b"BDF+D"},
        "has_annotations": len(signal_samples) != len(samples),
    }, restricted


def _count_issue(layout: dict) -> str:
    return (
        f"Header declares {layout['declared_records']} data records; payload contains "
        f"{layout['records']} complete records and {layout['trailing_bytes']} trailing bytes."
    )


def _complete_layout(layout: dict) -> bool:
    return (
        layout["continuous"]
        and layout["records"] > 0
        and not layout["trailing_bytes"]
        and layout["declared_records"] in (-1, layout["records"])
    )


def _partial_prefix_eligible(layout: dict) -> bool:
    return (
        layout["continuous"]
        and 0 < layout["records"] < layout["declared_records"]
        and not layout["has_annotations"]
        and len(layout["sample_rates_hz"]) == 1
        and layout["header_bytes"] + layout["payload_bytes"] <= _MAX_PARTIAL_BYTES
    )


def _whole_record_count_mismatch(layout: dict) -> bool:
    return _partial_prefix_eligible(layout) and layout["trailing_bytes"] == 0


def edf_layout(path: Path) -> dict[str, Any]:
    """Strict canonical source check. QEEG uses this to recheck recorded provenance."""
    layout, _ = _inspect_edf_layout(path)
    if path.suffix.lower() != f".{layout['format']}":
        raise ValueError("The extension does not match the EDF/BDF signature.")
    if not layout["continuous"]:
        raise ValueError("Discontinuous EDF+D/BDF+D timing is unsupported.")
    if not _complete_layout(layout):
        raise RecordCountMismatch(_count_issue(layout))
    return layout


def inspect_edf_header_summary(path: Path) -> dict[str, Any]:
    """Classify EDF/BDF header and complete-record boundaries without decoding signal samples."""
    ext = path.suffix.lower()
    try:
        layout, _ = _inspect_edf_layout(path)
    except (OSError, ValueError, RuntimeError, EOFError, IndexError) as exc:
        return {
            "integrity_status": "CORRUPT_UNSUPPORTED",
            "format": ext.lstrip(".") or "unknown",
            "reason": str(exc),
        }
    if ext != f".{layout['format']}":
        return {
            **layout,
            "integrity_status": "CORRUPT_UNSUPPORTED",
            "reason": f"The binary signature is {layout['format'].upper()}, but its filename ends with {ext}.",
        }
    if not layout["continuous"]:
        return {
            **layout,
            "integrity_status": "CORRUPT_UNSUPPORTED",
            "reason": "Discontinuous EDF+D/BDF+D timing is unsupported.",
        }
    if _complete_layout(layout):
        return {**layout, "integrity_status": "VALID", "reason": None}
    reason = _count_issue(layout)
    if _partial_prefix_eligible(layout):
        status = (
            "HEADER_COUNT_MISMATCH"
            if layout["trailing_bytes"] == 0
            else "RECOVERABLE_PARTIAL"
        )
        return {
            **layout,
            "integrity_status": status,
            "incomplete": True,
            "header_count_mismatch": status == "HEADER_COUNT_MISMATCH",
            "missing_interval_s": [layout["available_duration_s"], layout["declared_duration_s"]],
            "reason": reason,
        }
    return {
        **layout,
        "integrity_status": "CORRUPT_UNSUPPORTED",
        "reason": f"{reason} A continuous, uniform-rate complete-record prefix could not be established.",
    }


def _open_probe_reader(path: Path, ext: str):
    import warnings

    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        raw = _load_native_raw(path, ext, preload=False)
    return raw, sorted({str(w.message) for w in caught})


def _header_metadata(raw, warnings) -> dict[str, Any]:
    sfreq = float(raw.info["sfreq"])
    duration_s = float(raw.n_times / sfreq) if sfreq > 0 else 0.0
    return {
        "channel_names": list(raw.ch_names),
        "n_channels": len(raw.ch_names),
        "sfreq_hz": sfreq,
        "n_samples": int(raw.n_times),
        "duration_s": round(duration_s, 3),
        "parser_warnings": warnings,
    }


def _verify_decoded_edf(raw, layout: dict, *, entire: bool) -> None:
    import warnings

    import numpy as np

    rate = raw.info["sfreq"]
    if (
        not raw.ch_names
        or not raw.n_times
        or not math.isfinite(rate)
        or rate <= 0
        or not math.isclose(
            raw.n_times / rate, layout["available_duration_s"], rel_tol=1e-9
        )
    ):
        raise ValueError(
            "The reader's decoded length or sampling rate disagrees with the complete data records."
        )
    chunk = max(1, (1024 * 1024) // len(raw.ch_names)) if entire else 128
    starts = (
        range(0, raw.n_times, chunk) if entire else {0, max(0, raw.n_times - chunk)}
    )
    with warnings.catch_warnings():
        warnings.filterwarnings(
            "ignore", message="Loading an EDF with mixed sampling frequencies.*"
        )
        for start in starts:
            stop = min(start + chunk, raw.n_times)
            values = raw.get_data(start=start, stop=stop)
            if (
                values.shape != (len(raw.ch_names), stop - start)
                or not np.isfinite(values).all()
            ):
                raise ValueError(
                    "The EDF/BDF decoder returned missing or non-finite signal samples."
                )


def _verify_digital_ranges(
    path: Path, layout: dict, restricted: list[tuple[int, int, int, int]]
) -> None:
    if not restricted:
        return
    import numpy as np

    stride = layout["record_bytes"]
    batch = max(1, 2**20 // stride)
    with path.open("rb") as source:
        source.seek(layout["header_bytes"])
        for start in range(0, layout["records"], batch):
            records = min(batch, layout["records"] - start)
            block = source.read(records * stride)
            if len(block) != records * stride:
                raise ValueError("The source changed while reading complete records.")
            if layout["format"] == "edf":
                codes = np.frombuffer(block, dtype="<i2").reshape(records, -1)
            else:
                triples = (
                    np.frombuffer(block, dtype=np.uint8)
                    .reshape(records, -1, 3)
                    .astype(np.int32)
                )
                codes = (
                    triples[..., 0] | (triples[..., 1] << 8) | (triples[..., 2] << 16)
                )
                codes = (codes ^ 0x800000) - 0x800000
            for first, end, low, high in restricted:
                channel = codes[:, first:end]
                if channel.min() < low or channel.max() > high:
                    raise ValueError(
                        "A decoded sample falls outside its declared digital calibration range."
                    )


def _probe_edf(path: Path) -> dict[str, Any]:
    ext = path.suffix.lower()
    status = "CORRUPT_UNSUPPORTED"
    layout: dict[str, Any] = {"status": status}
    detected = "unknown"
    reason = ""
    code = "INVALID_EEG_FILE"
    header_meta: dict[str, Any] = {}
    digest = ""
    try:
        measured, restricted = _inspect_edf_layout(path)
        layout.update(measured)
        detected = layout["format"]
        digest = compute_sha256(path)
        if ext != f".{detected}":
            code = "FORMAT_MISMATCH"
            raise ValueError(
                f"The binary signature is {detected.upper()}, but its filename ends with {ext}."
            )
        if not layout["continuous"]:
            code = "UNSUPPORTED_FORMAT"
            raise ValueError("Discontinuous EDF+D/BDF+D timing is unsupported.")
        complete = _complete_layout(layout)
        whole_mismatch = (not complete) and _whole_record_count_mismatch(layout)
        if not complete and not whole_mismatch:
            code = "CORRUPT_SOURCE"
            reason = _count_issue(layout)
            if not _partial_prefix_eligible(layout):
                raise ValueError(
                    "A continuous, uniform-rate complete-record prefix could not be established."
                )
        _verify_digital_ranges(path, layout, restricted)
        raw, parser_warnings = _open_probe_reader(path, ext)
        _verify_decoded_edf(raw, layout, entire=not complete)
        if not complete and compute_sha256(path) != digest:
            raise ValueError(
                "The source changed during partial verification. Probe the current source again."
            )
        if whole_mismatch:
            notice = (
                f"Header declares {layout['declared_records']} data records ({layout['declared_duration_s']:g} s), "
                f"but payload contains {layout['records']} complete whole records ({layout['available_duration_s']:g} s) "
                "with 0 trailing bytes. Importing verified complete records without altering source bytes."
            )
            header_warnings = [notice, *[w for w in parser_warnings if w != notice]]
            status = "HEADER_COUNT_MISMATCH"
            layout["incomplete"] = True
            layout["header_count_mismatch"] = True
        elif complete:
            header_warnings = parser_warnings
            status = "VALID"
        else:
            header_warnings = []
            status = "RECOVERABLE_PARTIAL"
        header_meta = _header_metadata(raw, header_warnings)
        layout["validated_duration_s"] = layout["available_duration_s"]
        if not complete:
            layout["missing_interval_s"] = [
                layout["available_duration_s"],
                layout["declared_duration_s"],
            ]
    except (
        OSError,
        ValueError,
        RuntimeError,
        EOFError,
        IndexError,
        AssertionError,
    ) as exc:
        reason = f"{reason} {exc}".strip()
    layout["status"] = status
    response = {
        **header_meta,
        "supported": status in {"VALID", "HEADER_COUNT_MISMATCH"},
        "format": detected,
        "requires_mapping": False,
        "source_integrity": layout,
    }
    if digest:
        response.update(
            sha256=digest, size_bytes=layout["header_bytes"] + layout["payload_bytes"]
        )
    if not response["supported"]:
        remediation = (
            "Review the available data for a separate partial export or choose a verified recording."
            if status == "RECOVERABLE_PARTIAL"
            else "Choose a verified recording export with the correct file extension."
        )
        response.update(error_code=code, message=reason, remediation=remediation)
    return response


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
    if ext in {".edf", ".bdf"}:
        return _probe_edf(path)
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
            header_meta = _header_metadata(*_open_probe_reader(path, ext))
        except ImportValidationError as exc:
            return {"supported": False, "format": ext[1:], "requires_mapping": False,
                    "error_code": exc.code, "message": exc.message, "remediation": exc.remediation,
                    "source_integrity": exc.integrity}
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


def _normalize_non_eeg_channel_types(raw: mne.io.BaseRaw) -> None:
    """Classify obvious auxiliary physiological labels (ECG/EKG, EOG, EMG) so EEG QC/PSD exclude non-cortical leads."""
    mapping: dict[str, str] = {}
    for ch_name, cur_type in zip(raw.ch_names, raw.get_channel_types(), strict=True):
        if cur_type != "eeg":
            continue
        upper = ch_name.strip().upper()
        if re.match(r"^(?:ECG|EKG)(?:\b|\s|[-_0-9])", upper):
            mapping[ch_name] = "ecg"
        elif re.match(r"^(?:V?H?EOG)(?:\b|\s|[-_0-9])", upper):
            mapping[ch_name] = "eog"
        elif re.match(r"^(?:EMG)(?:\b|\s|[-_0-9])", upper):
            mapping[ch_name] = "emg"
    if mapping:
        raw.set_channel_types(mapping, verbose=False)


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
            raw = loader(path, preload=preload, verbose="CRITICAL")
        reject_partial_export(raw)
        _normalize_non_eeg_channel_types(raw)
        return raw
    finally:
        mne.set_log_level(prev_level)


def reject_partial_export(raw: mne.io.BaseRaw) -> None:
    if raw.info.get("description") == _PARTIAL_DESCRIPTION:
        raise ImportValidationError(
            "PARTIAL_REVIEW_ONLY", "This FIF is an incomplete-source review export.",
            "Choose a complete recording for standard analysis.", {"status": "CORRUPT_UNSUPPORTED"},
        )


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


def require_supported_recording(
    source: Path,
    *,
    allow_partial: bool = False,
    partial_reviewer: str = "",
    expected_sha256: str = "",
) -> dict[str, Any]:
    probe = probe_recording(source)
    if expected_sha256 and probe.get("sha256") and probe.get("sha256") != expected_sha256:
        raise ImportValidationError(
            "CHECKSUM_MISMATCH",
            "The source changed since probing. Probe the file again.",
            "Click Retry Validation before importing.",
            probe.get("source_integrity"),
        )
    if not probe.get("supported"):
        integrity = probe.get("source_integrity") or {}
        if allow_partial and integrity.get("status") == "RECOVERABLE_PARTIAL":
            reviewer = partial_reviewer.strip()
            if not 1 <= len(reviewer) <= 100:
                raise ImportValidationError(
                    "REVIEW_REQUIRED",
                    "Provide a researcher reviewer name (1–100 characters) to approve partial EDF/BDF import.",
                    "Enter the reviewer name and approve partial import.",
                    integrity,
                )
            enriched = {
                **integrity,
                "incomplete": True,
                "approved_partial": True,
                "reviewer": reviewer,
            }
            warnings = list(probe.get("parser_warnings") or [])
            warnings.append(
                f"Approved partial import ({reviewer}): verified {integrity.get('available_duration_s')} s "
                f"of {integrity.get('declared_duration_s')} s declared; missing interval "
                f"{(integrity.get('missing_interval_s') or ['?', '?'])[0]}–"
                f"{(integrity.get('missing_interval_s') or ['?', '?'])[1]} s."
            )
            return {
                **probe,
                "supported": True,
                "parser_warnings": warnings,
                "source_integrity": enriched,
            }
        raise ImportValidationError(
            str(probe.get("error_code", "UNSUPPORTED_FORMAT")),
            str(probe.get("message", "Unsupported file format.")),
            str(probe.get("remediation", "")),
            probe.get("source_integrity"),
        )
    return probe


def save_partial_recording(
    source: Path, workspace: Path, expected_sha256: str, reviewer: str
) -> dict:
    """Export the verified prefix for review outside the registered analysis workflow."""
    reviewer = reviewer.strip()
    if not 1 <= len(reviewer) <= 100 or not expected_sha256:
        raise ImportValidationError(
            "REVIEW_REQUIRED", "Provide the reviewer's name and the probed SHA-256."
        )
    if source.suffix.lower() not in {".edf", ".bdf"}:
        raise ImportValidationError(
            "PARTIAL_UNAVAILABLE", "Partial export requires an eligible EDF/BDF source."
        )
    probe = probe_recording(source)
    layout = probe.get("source_integrity", {})
    if (
        layout.get("status") not in {"RECOVERABLE_PARTIAL", "HEADER_COUNT_MISMATCH"}
        or probe.get("sha256") != expected_sha256
    ):
        raise ImportValidationError(
            "PARTIAL_UNAVAILABLE",
            "The source is ineligible or has changed. Probe it again.",
        )
    raw, _ = _open_probe_reader(source, source.suffix.lower())
    raw.info["description"] = _PARTIAL_DESCRIPTION
    root = workspace / "partial"
    root.mkdir(parents=True, exist_ok=True)
    folder = root / ("partial-" + uuid.uuid4().hex)
    with TemporaryDirectory(prefix=".review-", dir=root) as temporary:
        stage = Path(temporary) / "export"
        stage.mkdir()
        output = stage / "partial_raw.fif"
        raw.save(output, fmt="double", verbose=False)
        if compute_sha256(source) != expected_sha256:
            raise ImportValidationError(
                "CHECKSUM_MISMATCH", "The original changed during partial export."
            )
        manifest = {
            "schema_version": 1,
            "incomplete": True,
            "canonical": False,
            "reviewer": reviewer,
            "reviewed_at_utc": datetime.now(UTC).isoformat(),
            "source_path": str(source),
            "source_sha256": expected_sha256,
            "source_integrity": layout,
            "included_interval_s": [0, layout["validated_duration_s"]],
            "missing_interval_s": layout["missing_interval_s"],
            "excluded_trailing_bytes": layout["trailing_bytes"],
            "sample_count": int(raw.n_times),
            "sampling_rate_hz": raw.info["sfreq"],
            "artifact": output.name,
            "artifact_sha256": compute_sha256(output),
        }
        (stage / "review.json").write_text(
            json.dumps(manifest, indent=2, allow_nan=False), encoding="utf-8"
        )
        stage.rename(folder)
    return {**manifest, "folder": str(folder), "fif_path": str(folder / output.name)}


def import_recording(
    source_path: Path,
    workspace_dir: Path,
    participant_id: str,
    csv_mapping: dict[str, Any] | None = None,
    recording_id: str | None = None,
    consent_ref: str = "",
    protocol_name: str = "resting_or_stress",
    allow_partial: bool = False,
    partial_reviewer: str = "",
    expected_sha256: str = "",
) -> dict[str, Any]:
    """Validate, copy raw read-only bytes into workspace, and write canonical SI-Volt FIF."""
    src = Path(source_path)
    probe = require_supported_recording(
        src,
        allow_partial=allow_partial,
        partial_reviewer=partial_reviewer,
        expected_sha256=expected_sha256,
    )

    ext = src.suffix.lower()
    import warnings

    parser_warnings: list[str] = list(probe.get("parser_warnings") or [])
    integrity = probe.get("source_integrity") or {}
    approved_partial = bool(integrity.get("approved_partial"))
    header_mismatch = integrity.get("status") == "HEADER_COUNT_MISMATCH"
    incomplete_source = approved_partial or header_mismatch
    if ext in TABULAR_EXTENSIONS:
        raw = _build_raw_from_tabular(src, csv_mapping)
    else:
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            raw = _load_native_raw(src, ext)
        if ext in {".edf", ".bdf"}:
            _verify_decoded_edf(raw, integrity, entire=True)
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

    if incomplete_source:
        raw.info["description"] = _APPROVED_PARTIAL_DESCRIPTION

    canonical_raw_path = proc_dest_dir / "canonical_raw.fif"
    raw.save(canonical_raw_path, overwrite=True, verbose=False)

    if incomplete_source:
        review_manifest = {
            "schema_version": 1,
            "mode": "approved_partial" if approved_partial else "whole_record_header_mismatch",
            "incomplete": True,
            "header_count_mismatch": header_mismatch,
            "approved_partial": approved_partial,
            "reviewer": integrity.get("reviewer"),
            "reviewed_at_utc": datetime.now(UTC).isoformat(),
            "source_path": str(src),
            "source_sha256": src_sha256,
            "source_integrity": integrity,
            "included_interval_s": [0, integrity.get("validated_duration_s")],
            "missing_interval_s": integrity.get("missing_interval_s"),
            "excluded_trailing_bytes": integrity.get("trailing_bytes", 0),
            "sample_count": int(raw.n_times),
            "sampling_rate_hz": float(raw.info["sfreq"]),
            "canonical_raw_sha256": compute_sha256(canonical_raw_path),
        }
        (proc_dest_dir / "partial_import_review.json").write_text(
            json.dumps(review_manifest, indent=2, allow_nan=False), encoding="utf-8"
        )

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
