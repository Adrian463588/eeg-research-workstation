"""Scientific tests for Gamma band eligibility, Limited Gamma (30-40 Hz), and Gamma reprocessing."""
import numpy as np
import pytest
from eeg_worker.qeeg_spectral import (
    BANDS,
    LIMITED_GAMMA_BANDS,
    assess_band_eligibility,
    band_table,
)


def test_gamma_band_eligibility_states():
    # 1. Cleaned passband [1.0, 40.0] with 200 Hz sfreq
    limits_40 = (1.0, 40.0)
    rate = 200.0
    counts = np.array([50, 50, 50, 50])

    # Standard Gamma: 30-45 Hz -> LIMITED_BANDWIDTH
    diag_gamma = assess_band_eligibility("Gamma", 30.0, 45.0, limits_40, rate=rate, counts=counts)
    assert diag_gamma["code"] == "LIMITED_BANDWIDTH"
    assert diag_gamma["requested_range_hz"] == [30.0, 45.0]
    assert diag_gamma["validated_range_hz"] == [30.0, 40.0]
    assert "use_limited_gamma" in diag_gamma["suggested_actions"]
    assert "reprocess_gamma" in diag_gamma["suggested_actions"]

    # Limited Gamma: 30-40 Hz -> AVAILABLE
    diag_ltd = assess_band_eligibility("Limited Gamma", 30.0, 40.0, limits_40, rate=rate, counts=counts)
    assert diag_ltd["code"] == "AVAILABLE"
    assert diag_ltd["requested_range_hz"] == [30.0, 40.0]
    assert diag_ltd["validated_range_hz"] == [30.0, 40.0]
    assert diag_ltd["reason"] is None

    # Ultra-high Gamma: 55-70 Hz -> OUTSIDE_EFFECTIVE_PASSBAND
    diag_high = assess_band_eligibility("FastGamma", 55.0, 70.0, limits_40, rate=rate, counts=counts)
    assert diag_high["code"] == "OUTSIDE_EFFECTIVE_PASSBAND"
    assert diag_high["validated_range_hz"] is None

    # Nyquist limitation: 90-120 Hz at 200 Hz sfreq -> NYQUIST_LIMIT
    diag_nyq = assess_band_eligibility("SuperFast", 90.0, 120.0, (1.0, 100.0), rate=rate, counts=counts)
    assert diag_nyq["code"] == "NYQUIST_LIMIT"

    # Zero valid windows -> INSUFFICIENT_VALID_WINDOWS
    zero_counts = np.zeros(4, dtype=int)
    diag_nowin = assess_band_eligibility("Alpha", 8.0, 13.0, limits_40, rate=rate, counts=zero_counts)
    assert diag_nowin["code"] == "INSUFFICIENT_VALID_WINDOWS"


def test_limited_gamma_and_reprocessed_gamma_power_integration():
    # Synthetic signal with known 10 Hz Alpha (10 uV) and 35 Hz Gamma (5 uV)
    rate = 200.0
    duration_s = 20.0
    n_samples = int(rate * duration_s)
    t = np.arange(n_samples) / rate

    # Alpha: 10 uV amplitude -> power = A^2 / 2 = 50 uV^2
    # Gamma 35 Hz: 5 uV amplitude -> power = 5^2 / 2 = 12.5 uV^2
    sig = 10.0 * np.sin(2 * np.pi * 10.0 * t) + 5.0 * np.sin(2 * np.pi * 35.0 * t)
    channels = ["Cz", "Pz"]
    data = np.stack([sig, sig], axis=0)

    # Compute Welch PSD manually for testing band_table
    import scipy.signal
    f, psd = scipy.signal.welch(data, fs=rate, nperseg=int(rate * 2), noverlap=int(rate * 1), axis=-1)
    counts = np.array([10, 10], dtype=int)

    # Case A: Filter limits 1.0 - 40.0 Hz with LIMITED_GAMMA_BANDS
    limits_40 = (1.0, 40.0)
    ref_range = (1.0, 40.0)
    rows_ltd = band_table(channels, psd, f, limits_40, ref_range, counts, bands=LIMITED_GAMMA_BANDS, rate=rate)

    # Find Limited Gamma rows
    ltd_rows = [r for r in rows_ltd if r["band"] == "Limited Gamma"]
    assert len(ltd_rows) == 2
    for r in ltd_rows:
        assert r["status"] == "ok"
        assert r["eligibility"]["code"] == "AVAILABLE"
        # Power in 35 Hz Gamma should be close to 12.5 uV^2 (within 10% Welch windowing tolerance)
        assert np.isclose(r["absolute_uv2"], 12.5, rtol=0.15)

    # Case B: Standard bands on 1.0 - 40.0 Hz data -> Gamma 30-45 Hz is LIMITED_BANDWIDTH
    rows_std_40 = band_table(channels, psd, f, limits_40, ref_range, counts, bands=BANDS, rate=rate)
    gamma_rows_40 = [r for r in rows_std_40 if r["band"] == "Gamma"]
    assert len(gamma_rows_40) == 2
    for r in gamma_rows_40:
        assert r["status"] == "outside_passband"
        assert r["eligibility"]["code"] == "LIMITED_BANDWIDTH"
        assert r["eligibility"]["validated_range_hz"] == [30.0, 40.0]
        assert r["absolute_uv2"] is None

    # Case C: Reprocessed data with passband 1.0 - 45.0 Hz
    limits_45 = (1.0, 45.0)
    ref_range_45 = (1.0, 45.0)
    rows_std_45 = band_table(channels, psd, f, limits_45, ref_range_45, counts, bands=BANDS, rate=rate)
    gamma_rows_45 = [r for r in rows_std_45 if r["band"] == "Gamma"]
    assert len(gamma_rows_45) == 2
    for r in gamma_rows_45:
        assert r["status"] == "ok"
        assert r["eligibility"]["code"] == "AVAILABLE"
        assert np.isclose(r["absolute_uv2"], 12.5, rtol=0.15)


def test_preprocessing_gamma_presets():
    from eeg_worker.preprocess import preprocess_recording
    # Verify that filter_preset='gamma_45' sets h_freq to 45.0
    import tempfile
    from pathlib import Path
    import mne

    # Create synthetic raw FIF
    info = mne.create_info(ch_names=["EEG 001", "EEG 002"], sfreq=200.0, ch_types="eeg")
    data = np.random.randn(2, 2000) * 1e-6
    raw = mne.io.RawArray(data, info, verbose=False)

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        raw_fif = tmp / "raw.fif"
        raw.save(raw_fif, overwrite=True, verbose=False)

        import json
        out_std = tmp / "out_std"
        res_std = preprocess_recording(raw_fif, out_std, "rec_std", config={"preset": "standard_40"})
        manifest_std = json.loads(Path(res_std["manifest_path"]).read_text())
        assert manifest_std["effective_passband_hz"] == [1.0, 40.0]

        out_gamma = tmp / "out_gamma"
        res_gamma = preprocess_recording(raw_fif, out_gamma, "rec_gamma", config={"preset": "gamma_45"})
        manifest_gamma = json.loads(Path(res_gamma["manifest_path"]).read_text())
        assert manifest_gamma["effective_passband_hz"] == [1.0, 45.0]
