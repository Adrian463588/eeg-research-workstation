from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import time
from pathlib import Path

import mne
import numpy as np
import pandas as pd


def test_probe_inspects_real_csv_50_rows_and_edf_header_and_corrupt_binary(tmp_path: Path) -> None:
    from eeg_worker.importer import probe_recording

    # 1) 70-row CSV -> should return up to 50 real preview rows + real columns
    csv_path = tmp_path / "trial_70rows.csv"
    t = np.arange(70, dtype=np.float64) / 256.0
    df = pd.DataFrame(
        {
            "time_s": np.round(t, 5),
            "Fp1": np.round(18.0 * np.sin(2.0 * np.pi * 10.0 * t), 3),
            "Fp2": np.round(14.0 * np.cos(2.0 * np.pi * 10.0 * t), 3),
        }
    )
    df.to_csv(csv_path, index=False)

    csv_probe = probe_recording(csv_path)
    assert csv_probe["supported"] is True
    assert csv_probe["requires_mapping"] is True
    assert csv_probe["columns"] == ["time_s", "Fp1", "Fp2"]
    assert len(csv_probe["preview_rows"]) == 50
    assert abs(float(csv_probe["preview_rows"][1]["Fp1"]) - float(df.iloc[1]["Fp1"])) < 1e-3

    # 2) Valid EDF -> should include header channel names & sampling rate
    edf_path = tmp_path / "valid_header.edf"
    sfreq = 256.0
    x = 20e-6 * np.sin(2.0 * np.pi * 10.0 * (np.arange(int(sfreq * 6)) / sfreq))
    raw = mne.io.RawArray(np.vstack([x, x * 0.8]), mne.create_info(["Fp1", "Fp2"], sfreq, "eeg"), verbose=False)
    mne.export.export_raw(edf_path, raw, fmt="edf", overwrite=True, verbose=False)

    edf_probe = probe_recording(edf_path)
    assert edf_probe["supported"] is True
    assert edf_probe["channel_names"] == ["Fp1", "Fp2"]
    assert edf_probe["sfreq_hz"] == 256.0
    assert edf_probe["n_channels"] == 2
    assert edf_probe["duration_s"] >= 5.5

    # 3) Corrupt EDF bytes -> structured error without unhandled exception
    corrupt_edf = tmp_path / "broken.edf"
    corrupt_edf.write_bytes(b"NOT_A_VALID_EDF_HEADER_BYTES")
    corrupt_probe = probe_recording(corrupt_edf)
    assert corrupt_probe["supported"] is False
    assert corrupt_probe["error_code"] == "INVALID_EEG_FILE"


def test_viewer_montage_transformations(tmp_path: Path) -> None:
    from eeg_worker.viewer import read_waveform_window

    sfreq = 256.0
    t = np.arange(int(sfreq * 10.0), dtype=np.float64) / sfreq
    ch_names = ["Fp1", "Fp2", "F3", "F4"]
    # Distinct signals per channel so average & bipolar transformations differ numerically
    sigs = np.vstack(
        [
            40e-6 * np.sin(2 * np.pi * 10 * t),
            10e-6 * np.sin(2 * np.pi * 10 * t),
            -20e-6 * np.sin(2 * np.pi * 12 * t),
            5e-6 * np.sin(2 * np.pi * 6 * t),
        ]
    )
    raw = mne.io.RawArray(sigs, mne.create_info(ch_names, sfreq, "eeg"), verbose=False)
    fif_path = tmp_path / "montage_raw.fif"
    raw.save(fif_path, overwrite=True, verbose=False)

    w_std = read_waveform_window(fif_path, start_s=0.0, duration_s=4.0, max_buckets=100, montage="10-20 Standard")
    w_car = read_waveform_window(
        fif_path,
        start_s=0.0,
        duration_s=4.0,
        max_buckets=100,
        montage="Average Reference",
        bad_channels=["F4"],
    )
    w_bip = read_waveform_window(fif_path, start_s=0.0, duration_s=4.0, max_buckets=100, montage="Bipolar Longitudinal")

    assert w_std["montage"] == "10-20 Standard"
    assert w_car["traces"][3]["is_bad"] is True
    assert w_car["traces"][0]["rms_uv"] != w_std["traces"][0]["rms_uv"]
    assert w_bip["traces"][0]["channel"] != "Fp1" or w_bip["traces"][0]["rms_uv"] != w_std["traces"][0]["rms_uv"]


def test_preprocessing_steps_ica_gating_streaming_and_before_after(tmp_path: Path) -> None:
    from eeg_worker.preprocess import preprocess_recording

    sfreq = 256.0
    t = np.arange(int(sfreq * 20.0), dtype=np.float64) / sfreq
    rng = np.random.default_rng(42)
    ch_names = ["Fp1", "Fp2", "F3", "F4", "C3", "C4", "O1", "O2"]
    blink = 120e-6 * np.exp(-((t - 5.0) ** 2) / 0.04)
    sigs = []
    for idx in range(len(ch_names)):
        base = 18e-6 * np.sin(2 * np.pi * (9.5 + 0.3 * idx) * t)
        mains_50 = 35e-6 * np.sin(2 * np.pi * 50.0 * t)
        noise = rng.normal(0.0, 2e-6, size=t.size)
        sigs.append(base + mains_50 + (blink if idx < 2 else 0.0) + noise)
    raw = mne.io.RawArray(np.vstack(sigs), mne.create_info(ch_names, sfreq, "eeg"), verbose=False)
    raw_fif = tmp_path / "prep_raw.fif"
    raw.save(raw_fif, overwrite=True, verbose=False)

    milestones: list[dict[str, object]] = []
    res = preprocess_recording(
        raw_fif,
        tmp_path / "out_full",
        "rec-prep-1",
        config={
            "l_freq": 1.0,
            "h_freq": 40.0,
            "notch_hz": 50.0,
            "reref": "average",
            "use_ica": True,
            "epoch_duration_s": 2.0,
            "epoch_overlap": 0.5,
        },
        progress_cb=lambda evt: milestones.append(evt),
    )

    assert len(milestones) >= 5
    assert res["ica_applied"] is True
    assert res["notch_attenuation_db"] < -8.0
    assert res["n_total_epochs"] >= 18
    assert res["n_retained_epochs"] == res["epochs_shape"][0]
    assert len(res["before_window"]["traces"]) == 4
    assert len(res["after_window"]["traces"]) == 4

    # Inadequate good channels for ICA (<3 good): mark 6 channels bad -> must skip ICA cleanly
    res_skip = preprocess_recording(
        raw_fif,
        tmp_path / "out_skip_ica",
        "rec-prep-2",
        config={
            "use_ica": True,
            "bad_channels": ["Fp2", "F3", "F4", "C3", "C4", "O1"],
            "epoch_duration_s": 2.0,
            "epoch_overlap": 0.5,
        },
    )
    assert res_skip["ica_applied"] is False
    assert "3" in str(res_skip["ica_skipped_reason"]) or "good" in str(res_skip["ica_skipped_reason"]).lower()


def test_analytical_features_and_csv_export(tmp_path: Path) -> None:
    from eeg_worker.features import extract_features_to_parquet

    sfreq = 256.0
    t = np.arange(int(sfreq * 4.0), dtype=np.float64) / sfreq
    a_f3 = 20.0  # uV
    a_f4 = 40.0  # uV
    ch_names = ["Fp1", "Fp2", "F3", "F4"]
    sigs = np.vstack(
        [
            (15e-6) * np.sin(2 * np.pi * 10.0 * t),
            (15e-6) * np.sin(2 * np.pi * 10.0 * t),
            (a_f3 * 1e-6) * np.sin(2 * np.pi * 10.0 * t),
            (a_f4 * 1e-6) * np.sin(2 * np.pi * 10.0 * t),
        ]
    )
    raw = mne.io.RawArray(sigs, mne.create_info(ch_names, sfreq, "eeg"), verbose=False)
    epochs = mne.make_fixed_length_epochs(raw, duration=2.0, overlap=0.0, preload=True, verbose=False)
    ep_fif = tmp_path / "clean-epo.fif"
    epochs.save(ep_fif, overwrite=True, verbose=False)

    pq_path = tmp_path / "features.parquet"
    res = extract_features_to_parquet(
        ep_fif,
        pq_path,
        "rec-ana-1",
        "sub-ana-1",
        label=0,
        protocol_stage="Baseline",
        export_csv=True,
    )
    assert Path(res["csv_path"]).exists()
    df = pd.read_parquet(pq_path)
    f3 = df[df["channel"] == "F3"].iloc[0]
    f4 = df[df["channel"] == "F4"].iloc[0]

    assert math.isclose(float(f3["rms_uv"]), a_f3 / math.sqrt(2.0), rel_tol=0.02)
    assert math.isclose(float(f4["rms_uv"]), a_f4 / math.sqrt(2.0), rel_tol=0.02)
    assert math.isclose(float(f3["var_uv2"]), (a_f3**2) / 2.0, rel_tol=0.02)
    assert math.isclose(float(f3["ptp_uv"]), 2.0 * a_f3, rel_tol=0.02)
    assert math.isclose(float(f3["hjorth_activity"]), float(f3["var_uv2"]), rel_tol=1e-6)
    assert float(f3["hjorth_mobility"]) > 0.0
    assert "summary_rows" in res and len(res["summary_rows"]) >= 8


def test_cli_lazy_health_fast_and_60min_endurance(tmp_path: Path) -> None:
    from eeg_worker.preprocess import preprocess_recording
    from eeg_worker.viewer import read_waveform_window

    env = {**os.environ, "PYTHONPATH": str(Path(__file__).resolve().parents[1] / "python")}
    t0 = time.perf_counter()
    proc = subprocess.run(
        [sys.executable, "-m", "eeg_worker", "health", "--fast"],
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    elapsed = time.perf_counter() - t0
    payload = json.loads(proc.stdout.strip().splitlines()[-1])
    assert payload["status"] == "ok"
    assert elapsed < 3.0, f"CLI cold start too slow ({elapsed:.2f}s) -- eager torch/mne import leak!"

    # 60-minute continuous EEG endurance check at 128 Hz x 8 channels (460,800 samples/ch)
    sfreq = 128.0
    n_samples = int(sfreq * 3600.0)
    t = np.arange(n_samples, dtype=np.float32) / sfreq
    ch_names = ["Fp1", "Fp2", "F3", "F4", "C3", "C4", "O1", "O2"]
    base = (20e-6 * np.sin(2.0 * np.pi * 10.0 * t)).astype(np.float32)
    data = np.vstack([base * (0.9 + 0.05 * idx) for idx in range(len(ch_names))])
    raw = mne.io.RawArray(data, mne.create_info(ch_names, sfreq, "eeg"), verbose=False)
    long_fif = tmp_path / "long_60m_raw.fif"
    raw.save(long_fif, overwrite=True, verbose=False)

    win = read_waveform_window(long_fif, start_s=1800.0, duration_s=10.0, max_buckets=400)
    assert len(win["traces"]) == 8
    assert len(json.dumps(win).encode("utf-8")) < 512 * 1024

    prep = preprocess_recording(
        long_fif,
        tmp_path / "long_out",
        "rec-60m",
        config={"epoch_duration_s": 4.0, "epoch_overlap": 0.5, "use_ica": False},
    )
    assert prep["epochs_shape"][0] > 800


def test_synthetic_study_demo_generator_and_onnx_roundtrip(tmp_path: Path) -> None:
    from eeg_worker.dataset import build_dataset_snapshot
    from eeg_worker.onnx_export import export_model_and_verify_parity
    from eeg_worker.synthetic_study import create_synthetic_study
    from eeg_worker.trainer import train_model

    records = create_synthetic_study(tmp_path / "data", n_subjects=4)
    assert len(records) == 4
    snap = build_dataset_snapshot(records, tmp_path / "datasets" / "demo")
    train_meta = train_model(Path(snap["manifest_path"]), tmp_path / "models" / "svm", track="classical_ml", algorithm="svm_rbf")
    onnx_meta = export_model_and_verify_parity(tmp_path / "models" / "svm", parity_tolerance=1e-5)
    assert onnx_meta["parity_passed"] is True
    assert train_meta["loso_metrics"]["macro_f1"] >= 0.5
