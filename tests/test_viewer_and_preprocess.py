"""FR-02, FR-03 & NFR-02: Decimated waveform viewer, PSD, preprocessing & QC tests."""

from __future__ import annotations

import json
from pathlib import Path

import mne
import pytest
from conftest import make_synthetic_raw
from eeg_worker.importer import import_recording
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.viewer import compute_welch_psd, read_waveform_window


def test_decimated_waveform_payload_and_bad_channel_flag(
    synthetic_fif_file: Path,
    tmp_path: Path,
) -> None:
    ws = tmp_path / "ws"
    imported = import_recording(synthetic_fif_file, ws, participant_id="sub-v1")
    win = read_waveform_window(
        fif_path=Path(imported["canonical_raw_path"]),
        start_s=0.0,
        duration_s=10.0,
        max_buckets=250,
        bad_channels=["F3"],
    )
    payload_bytes = len(json.dumps(win).encode("utf-8"))
    assert payload_bytes < 1_000_000
    assert win["unit"] == "uV"
    assert len(win["traces"]) == 8
    f3_trace = next(t for t in win["traces"] if t["channel"] == "F3")
    assert f3_trace["is_bad"] is True
    assert len(f3_trace["min_uv"]) == len(f3_trace["max_uv"])


def test_welch_psd_and_nyquist_clamp(
    synthetic_fif_file: Path,
    tmp_path: Path,
) -> None:
    ws = tmp_path / "ws"
    imported = import_recording(synthetic_fif_file, ws, participant_id="sub-psd")
    psd = compute_welch_psd(Path(imported["canonical_raw_path"]), fmax_hz=200.0)
    assert psd["nyquist_hz"] == pytest.approx(128.0)
    assert max(psd["freqs_hz"]) <= 128.0
    assert psd["unit"] == "uV^2/Hz"


def test_preprocess_detects_flatline_and_preserves_metadata(tmp_path: Path) -> None:
    raw = make_synthetic_raw(duration_s=12.0, seed=55)
    # Inject flatline on channel 2 (F3)
    data = raw.get_data()
    data[2, :] = 0.0
    raw_bad = mne.io.RawArray(data, raw.info, verbose=False)
    bad_fif = tmp_path / "flatline_raw.fif"
    raw_bad.save(bad_fif, overwrite=True, verbose=False)

    res1 = preprocess_recording(
        canonical_raw_path=bad_fif,
        output_dir=tmp_path / "prep1",
        recording_id="rec-flat-1",
        config={
            "l_freq": 1.0,
            "h_freq": 40.0,
            "notch_hz": 50.0,
            "reref": "average",
            "epoch_duration_s": 2.0,
            "epoch_overlap": 0.5,
        },
    )
    res2 = preprocess_recording(
        canonical_raw_path=bad_fif,
        output_dir=tmp_path / "prep2",
        recording_id="rec-flat-1",
        config={
            "l_freq": 1.0,
            "h_freq": 40.0,
            "notch_hz": 50.0,
            "reref": "average",
            "epoch_duration_s": 2.0,
            "epoch_overlap": 0.5,
        },
    )

    assert "F3" in res1["qc_summary"]["flatline_channels"]
    assert res1["epochs_shape"][1:] == [8, 512]
    assert res1["manifest"]["units"] == "uV"
    assert res1["manifest"]["source_recording_id"] == "rec-flat-1"
    assert res1["npy_sha256"] == res2["npy_sha256"]
