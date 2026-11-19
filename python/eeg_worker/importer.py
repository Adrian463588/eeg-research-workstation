"""Multi-format EEG file probing and immutable workspace ingestion."""

from __future__ import annotations

import hashlib
import os
import shutil
import uuid
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

import mne
import numpy as np
import pandas as pd

from .constants import NATIVE_MNE_EXTENSIONS, TABULAR_EXTENSIONS, UNIT_TO_VOLTS


class ImportValidationError(ValueError):
    """Structured ingestion validation failure leaving database/workspace unmodified."""

    def __init__(self, code: str, message: str, remediation: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.remediation = remediation


def compute_sha256(path: Path) -> str:
    """Compute SHA-256 digest of a local file without altering it."""
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def probe_recording(source_path: Path) -> dict[str, Any]:
    """Detect format, container validity, companion file needs, and tabular column headers."""
    path = Path(source_path)
    if not path.exists() or not path.is_file():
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
        return {
            "supported": True,
            "format": ext.lstrip("."),
            "requires_mapping": False,
            "missing_companions": companions,
            "size_bytes": path.stat().st_size,
            "sha256": compute_sha256(path),
        }

    if ext in TABULAR_EXTENSIONS:
        columns, preview_rows = _preview_tabular(path, max_rows=5)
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
    ext = path.suffix.lower()
    if ext == ".csv":
        return pd.read_csv(path, skiprows=max(0, header_rows - 1))
    if ext == ".tsv":
        return pd.read_csv(path, sep="\t", skiprows=max(0, header_rows - 1))
    if ext == ".xlsx":
        return _read_xlsx_dataframe(path)
    raise ImportValidationError("UNSUPPORTED_FORMAT", f"Unsupported tabular extension {ext}.")


def _preview_tabular(path: Path, max_rows: int = 5) -> tuple[list[str], list[dict[str, Any]]]:
    try:
        df = _read_tabular_dataframe(path)
        return [str(c) for c in df.columns], df.head(max_rows).to_dict(orient="records")
    except (OSError, ValueError, ImportValidationError):
        return [], []


def _load_native_raw(path: Path, ext: str) -> mne.io.BaseRaw:
    if ext == ".edf":
        return mne.io.read_raw_edf(path, preload=True, verbose=False)
    if ext == ".bdf":
        return mne.io.read_raw_bdf(path, preload=True, verbose=False)
    if ext == ".vhdr":
        return mne.io.read_raw_brainvision(path, preload=True, verbose=False)
    if ext == ".set":
        return mne.io.read_raw_eeglab(path, preload=True, verbose=False)
    if ext == ".fif":
        return mne.io.read_raw_fif(path, preload=True, verbose=False)
    raise ImportValidationError("UNSUPPORTED_FORMAT", f"No MNE reader for {ext}.")


def _build_raw_from_tabular(path: Path, mapping: dict[str, Any] | None) -> mne.io.RawArray:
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
    if ext in TABULAR_EXTENSIONS:
        raw = _build_raw_from_tabular(src, csv_mapping)
    else:
        raw = _load_native_raw(src, ext)

    rec_id = recording_id or str(uuid.uuid4())
    src_sha256 = str(probe["sha256"])

    raw_dest_dir = Path(workspace_dir) / "raw" / rec_id
    proc_dest_dir = Path(workspace_dir) / "processed" / rec_id
    raw_dest_dir.mkdir(parents=True, exist_ok=True)
    proc_dest_dir.mkdir(parents=True, exist_ok=True)

    raw_copy_path = raw_dest_dir / src.name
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
        "channels": channels,
        "events": events,
    }
