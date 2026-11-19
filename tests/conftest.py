"""Shared synthetic EEG fixtures and Python path setup for eeg_worker TDD suites."""

from __future__ import annotations

import sys
import zipfile
from pathlib import Path
from typing import Any

import mne
import numpy as np
import pandas as pd
import pytest

PROJECT_ROOT = Path(__file__).resolve().parents[1]
PYTHON_SRC = PROJECT_ROOT / "python"
if str(PYTHON_SRC) not in sys.path:
    sys.path.insert(0, str(PYTHON_SRC))

STANDARD_8CH = ["Fp1", "Fp2", "F3", "F4", "C3", "C4", "O1", "O2"]


def pytest_configure(config: Any) -> None:
    config.addinivalue_line("markers", "cpu_only: offline CPU-only execution checks")
    config.addinivalue_line("markers", "hardware_p2: deferred P2 live acquisition checks")


def make_synthetic_raw(
    sfreq: float = 256.0,
    duration_s: float = 16.0,
    ch_names: list[str] | None = None,
    seed: int = 42,
    stress_mode: bool = False,
) -> mne.io.RawArray:
    """Create deterministic multi-channel synthetic EEG (SI Volts) with baseline vs stress contrast."""
    channels = ch_names or list(STANDARD_8CH)
    n_samples = int(sfreq * duration_s)
    t = np.arange(n_samples, dtype=np.float64) / sfreq
    rng = np.random.default_rng(seed)

    signals = np.zeros((len(channels), n_samples), dtype=np.float64)
    for idx, _name in enumerate(channels):
        alpha_amp = 10e-6 if stress_mode else 24e-6
        beta_amp = 16e-6 if stress_mode else 6e-6
        theta_amp = 12e-6 if stress_mode else 8e-6
        phase = idx * 0.35
        sig = (
            alpha_amp * np.sin(2.0 * np.pi * 10.0 * t + phase)
            + beta_amp * np.sin(2.0 * np.pi * 21.0 * t + phase)
            + theta_amp * np.sin(2.0 * np.pi * 6.0 * t + phase)
            + 2e-6 * np.sin(2.0 * np.pi * 50.0 * t)
            + rng.normal(0.0, 2.5e-6, size=n_samples)
        )
        signals[idx] = sig

    info = mne.create_info(ch_names=channels, sfreq=sfreq, ch_types="eeg")
    raw = mne.io.RawArray(signals, info, verbose=False)
    annotations = mne.Annotations(
        onset=[1.0, duration_s / 2.0],
        duration=[2.0, 2.0],
        description=["Baseline" if not stress_mode else "Task", "Recovery"],
    )
    raw.set_annotations(annotations)
    return raw


@pytest.fixture
def synthetic_edf_file(tmp_path: Path) -> Path:
    raw = make_synthetic_raw(duration_s=12.0, seed=101)
    target = tmp_path / "source_sub001.edf"
    mne.export.export_raw(target, raw, fmt="edf", overwrite=True, verbose=False)
    return target


@pytest.fixture
def synthetic_fif_file(tmp_path: Path) -> Path:
    raw = make_synthetic_raw(duration_s=12.0, seed=102)
    target = tmp_path / "source_sub002_raw.fif"
    raw.save(target, overwrite=True, verbose=False)
    return target


@pytest.fixture
def synthetic_csv_file(tmp_path: Path) -> Path:
    sfreq = 128.0
    n_samples = int(sfreq * 10)
    t = np.arange(n_samples, dtype=np.float64) / sfreq
    rng = np.random.default_rng(7)
    df = pd.DataFrame(
        {
            "time_s": t,
            "Fp1": 22.0 * np.sin(2.0 * np.pi * 10.0 * t) + rng.normal(0.0, 1.5, n_samples),
            "Fp2": 18.0 * np.sin(2.0 * np.pi * 10.5 * t) + rng.normal(0.0, 1.5, n_samples),
            "F3": 15.0 * np.sin(2.0 * np.pi * 9.5 * t) + rng.normal(0.0, 1.5, n_samples),
            "F4": 17.0 * np.sin(2.0 * np.pi * 11.0 * t) + rng.normal(0.0, 1.5, n_samples),
        }
    )
    target = tmp_path / "tabular_eeg.csv"
    df.to_csv(target, index=False)
    return target


@pytest.fixture
def synthetic_xlsx_file(tmp_path: Path) -> Path:
    """Create minimal valid OOXML .xlsx spreadsheet without needing openpyxl."""
    target = tmp_path / "tabular_eeg.xlsx"
    headers = ["time_s", "Fp1", "Fp2", "F3", "F4"]
    rows_xml = [
        "<row r=\"1\">"
        + "".join(
            f'<c r="{chr(65 + c)}1" t="inlineStr"><is><t>{h}</t></is></c>'
            for c, h in enumerate(headers)
        )
        + "</row>"
    ]
    sfreq = 64.0
    for i in range(256):
        t = i / sfreq
        vals = [
            round(t, 6),
            round(15.0 * np.sin(2 * np.pi * 10 * t), 4),
            round(14.0 * np.sin(2 * np.pi * 10 * t), 4),
            round(12.0 * np.sin(2 * np.pi * 9 * t), 4),
            round(16.0 * np.sin(2 * np.pi * 11 * t), 4),
        ]
        r_idx = i + 2
        cells = "".join(
            f'<c r="{chr(65 + c)}{r_idx}"><v>{val}</v></c>'
            for c, val in enumerate(vals)
        )
        rows_xml.append(f'<row r="{r_idx}">{cells}</row>')

    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheetData>{"".join(rows_xml)}</sheetData></worksheet>'
    )
    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="EEG" sheetId="1" r:id="rId1"/></sheets></workbook>'
    )
    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        'Target="worksheets/sheet1.xml"/></Relationships>'
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="xl/workbook.xml"/></Relationships>'
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '</Types>'
    )
    with zipfile.ZipFile(target, "w") as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", rels_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return target
