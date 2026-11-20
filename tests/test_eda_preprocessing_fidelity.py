import hashlib
from pathlib import Path

import mne
import numpy as np
import pandas as pd
import pytest
from eeg_worker.eda_corr import compute_channel_correlation
from eeg_worker.features import extract_features_to_parquet, inspect_feature_parquet
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.viewer import compute_welch_psd


def _fixture(tmp_path, annotations=False, scale=20):
    sfreq = 200
    t = np.arange(2400) / sfreq
    channels = ["Fp1-A1", "Fp2-A2", "F3-A1", "F4-A2"]
    signals = [
        scale * np.sin(2 * np.pi * hz * t) + 3 * np.sin(2 * np.pi * 50 * t)
        for hz in (5, 10, 13, 35)
    ]
    raw = mne.io.RawArray(np.asarray(signals) * 1e-6, mne.create_info(channels, sfreq, "eeg"),
                          first_samp=400, verbose=False)
    if annotations:
        raw.set_annotations(mne.Annotations([2.0], [2.0], ["BAD_motion"]))
    path = tmp_path / "input_raw.fif"
    raw.save(path, verbose=False)
    return path


def test_preprocessing_preserves_mixed_reference_and_reports_applied_steps(tmp_path):
    path = _fixture(tmp_path, annotations=True)
    result = preprocess_recording(path, tmp_path / "prep", "ref", config={"use_ica": True})
    run = result["manifest"]
    assert result["ica_applied"] is False
    assert "EOG" in result["ica_skipped_reason"]
    assert run["reference_applied"] == "recorded"
    assert result["n_total_epochs"] == 11
    assert run["time_intervals_s"] == [[0, 2], [4, 6], [5, 7], [6, 8], [7, 9], [8, 10], [9, 11], [10, 12]]
    isolated = preprocess_recording(path, tmp_path / "no-bandpass", "ref", config={"bandpass_enabled": False})
    assert result["notch_attenuation_db"] == isolated["notch_attenuation_db"]
    assert (tmp_path / "prep" / "preprocessing_result.json").is_file()


def test_preprocessing_rejects_raw_artifacts_before_filter_and_never_falls_back(tmp_path):
    path = _fixture(tmp_path, scale=1000)
    with pytest.raises(ValueError, match="No usable EEG channels"):
        preprocess_recording(path, tmp_path / "prep", "reject")
    assert not (tmp_path / "prep" / "epochs_clean-epo.fif").exists()
    qc_off = preprocess_recording(path, tmp_path / "off", "qc-off", config={"use_qc": False})
    assert qc_off["n_retained_epochs"] == 11


def test_transient_raw_spikes_can_reject_every_candidate(tmp_path):
    path = _fixture(tmp_path)
    raw = mne.io.read_raw_fif(path, preload=True, verbose=False)
    samples = raw.get_data()
    samples[0, 100::200] = 600e-6
    corrupted = mne.io.RawArray(samples, raw.info, first_samp=raw.first_samp, verbose=False)
    corrupt_path = tmp_path / "spikes_raw.fif"
    corrupted.save(corrupt_path, verbose=False)
    with pytest.raises(ValueError, match="No usable epochs"):
        preprocess_recording(corrupt_path, tmp_path / "rejected", "spikes")
    assert not (tmp_path / "rejected" / "epochs_clean-epo.fif").exists()


def test_welch_band_power_agrees_with_export_and_reports_coverage(tmp_path):
    path = _fixture(tmp_path)
    result = preprocess_recording(path, tmp_path / "prep", "psd", config={"bad_channels": ["F4-A2"]})
    epochs = Path(result["epochs_fif_path"])
    parquet = tmp_path / "features.parquet"
    extract_features_to_parquet(epochs, parquet, "psd", "sub")
    preview = compute_welch_psd(epochs)
    rows = pd.read_parquet(parquet)
    assert preview["signal_source"] == "retained_epochs"
    assert preview["excluded_channels"] == ["F4-A2"]
    assert "F4-A2" not in set(rows.channel)
    assert preview["fmin_applied_hz"] == 1.0
    assert preview["band_ranges_hz"]["gamma"] == (30, 40)
    for band, power in preview["band_summary_uv2"].items():
        assert power == pytest.approx(rows[f"{band}_abs_uv2"].mean(), abs=1e-9)
    assert sum(preview["band_summary_rel_pct"].values()) == pytest.approx(100)


def test_feature_provenance_and_unavailable_band_ratio(tmp_path):
    path = _fixture(tmp_path)
    result = preprocess_recording(path, tmp_path / "prep", "psd", config={"h_freq": 12})
    epochs = Path(result["epochs_fif_path"])
    parquet = tmp_path / "features.parquet"
    extract_features_to_parquet(epochs, parquet, "psd", "sub", processing_run_id="test-run")
    metadata = inspect_feature_parquet(parquet)["schema_metadata"]
    assert metadata["processing_run_id"] == "test-run"
    assert metadata["epochs_fif_sha256"] == hashlib.sha256(epochs.read_bytes()).hexdigest()
    assert metadata["n_epochs"] == compute_welch_psd(epochs)["n_epochs"] == result["n_retained_epochs"]
    rows = pd.read_parquet(parquet)
    assert rows["beta_abs_uv2"].isna().all()
    assert rows["theta_beta_ratio"].isna().all()


def test_descriptive_correlation_nulls_excluded_channels(tmp_path):
    path = _fixture(tmp_path)
    result = compute_channel_correlation(path, bad_channels=["Fp2-A2"])
    index = result["channels"].index("Fp2-A2")
    assert result["matrix"][index] == [None] * 4
    assert all(pair["status"] == "excluded_bad_channel" for pair in result["pairs"]
               if "Fp2-A2" in (pair["channel_a"], pair["channel_b"]))
