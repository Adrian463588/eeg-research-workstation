import numpy as np
import mne
import pytest
from eeg_worker.qeeg_spectral import (
    reviewed_montage,
    estimate,
    EEG32_BANDS,
    BANDS,
)
from eeg_worker.qeeg_figures import assess_spatial_mode, _scalp_image
from eeg_worker.qeeg import analyze


def create_mock_eeg():
    """Create 16-channel EEG with standard 10-20 layout."""
    ch_names = [
        "Fp1", "Fp2", "F7", "F3", "Fz", "F4", "F8",
        "T3", "C3", "Cz", "C4", "T4",
        "T5", "P3", "P4", "T6"
    ]
    sfreq = 200.0
    rng = np.random.default_rng(42)
    # 10 seconds of signal
    data = rng.normal(scale=10e-6, size=(len(ch_names), int(sfreq * 10)))
    montage = mne.channels.make_standard_montage("standard_1020")
    info = mne.create_info(ch_names, sfreq, "eeg")
    info.set_montage(montage)
    raw = mne.io.RawArray(data, info, verbose=False)
    manifest = {
        "format": "edf",
        "sampling_rate_hz": sfreq,
        "effective_passband_hz": [1.0, 45.0],
        "reference_applied": "average",
        "bads": [],
        "qc_summary": {"bad_channels": []},
        "time_intervals_s": [[0.0, 10.0]],
        "config": {"flatline_uv": 0.1, "clip_uv": 500.0},
    }
    return raw, manifest, ch_names


def test_assess_spatial_mode():
    montage = mne.channels.make_standard_montage("standard_1020")
    # All 16 channels spanning whole head -> full_scalp
    all_16 = [
        "Fp1", "Fp2", "F7", "F3", "Fz", "F4", "F8",
        "T3", "C3", "Cz", "C4", "T4",
        "T5", "P3", "P4", "T6"
    ]
    info_all = mne.create_info(all_16, 200, "eeg")
    info_all.set_montage(montage)
    assert assess_spatial_mode(all_16, info_all) == "full_scalp"

    # Frontal cluster (4 or more localized) -> regional
    frontal = ["Fp1", "Fp2", "F3", "F4"]
    info_frontal = mne.create_info(frontal, 200, "eeg")
    info_frontal.set_montage(montage)
    assert assess_spatial_mode(frontal, info_frontal) == "regional"

    # 3 channels (F7, F3, F4) -> sensor_level
    sparse = ["F7", "F3", "F4"]
    info_sparse = mne.create_info(sparse, 200, "eeg")
    info_sparse.set_montage(montage)
    assert assess_spatial_mode(sparse, info_sparse) == "sensor_level"


def test_reviewed_montage_sparse_selection():
    raw, manifest, ch_names = create_mock_eeg()
    # 3 channels: F7, F3, F4
    sparse = ["F7", "F3", "F4"]
    cand, review = reviewed_montage(
        raw,
        sparse,
        {"standard": "standard_1020", "reviewer": "Dr. Researcher", "allow_subset": True},
    )
    assert cand is not None
    assert review["issue"] is None
    assert review["coverage_mode"] == "sensor_level"
    assert cand.ch_names == sparse


def test_reviewed_montage_regional_selection():
    raw, manifest, ch_names = create_mock_eeg()
    # Frontal region: Fp1, Fp2, F7, F3, Fz, F4, F8
    frontal = ["Fp1", "Fp2", "F7", "F3", "Fz", "F4", "F8"]
    cand, review = reviewed_montage(
        raw,
        frontal,
        {"standard": "standard_1020", "reviewer": "Dr. Researcher", "allow_subset": True},
    )
    assert cand is not None
    assert review["issue"] is None
    assert review["coverage_mode"] in ("regional", "full_scalp")
    assert cand.ch_names == frontal


def test_numerical_invariance_on_channel_selection():
    """Filtering channels must not alter the Welch PSD or power of retained channels."""
    raw, manifest, ch_names = create_mock_eeg()
    record = {
        "recording_id": "rec-001",
        "participant_id": "sub-001",
        "session_id": "ses-01",
        "source_hash": "a" * 64,
        "processing_run_id": "run-001",
    }
    settings = {
        "window_s": 2,
        "overlap": 0.5,
        "fft_multiplier": 1,
        "reference_hz": [1, 45],
        "bands": BANDS,
        "montage": {"standard": "standard_1020", "reviewer": "Dr. Researcher", "allow_subset": True},
        "labels": False,
        "contours": 0,
        "color_scale": "independent",
        "interpolation": "linear",
        "show_markers": True,
        "log_power": False,
    }

    # Run full analysis
    res_all = analyze(
        record,
        (raw, manifest, "cleaned_continuous_fif", {}),
        None,
        {},
        settings,
        "All Channels",
    )

    # Run subset analysis (F7, F3, F4)
    res_subset = analyze(
        record,
        (raw, manifest, "cleaned_continuous_fif", {}),
        None,
        {"channels": ["F7", "F3", "F4"]},
        settings,
        "Subset Channels",
    )

    # Compare power values for F3 in Delta band
    row_all_f3 = next(r for r in res_all["rows"] if r["channel"] == "F3" and r["band"] == "Alpha")
    row_sub_f3 = next(r for r in res_subset["rows"] if r["channel"] == "F3" and r["band"] == "Alpha")

    # Absolute power and relative power for F3 must match exactly
    assert np.isclose(row_all_f3["absolute_uv2"], row_sub_f3["absolute_uv2"], rtol=1e-5)
    assert np.isclose(row_all_f3["relative_percent"], row_sub_f3["relative_percent"], rtol=1e-5)
    print("Numerical invariance confirmed: F3 absolute power matches within 1e-5!")
