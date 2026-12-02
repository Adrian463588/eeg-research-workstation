"""Sprint 15 WP3 tests: CSV/XLSX label import audit, flexible target snapshots & real EEG numerical parity."""

from __future__ import annotations

import json
from pathlib import Path

import mne
import numpy as np
import pandas as pd
import pytest
from eeg_worker.dataset import build_dataset_snapshot
from eeg_worker.importer import import_recording
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.qeeg_spectral import BANDS, band_table
from eeg_worker.spectral import welch_density
from scipy.signal import welch

ROOT = Path(__file__).resolve().parents[1]
REAL_EDF = ROOT / "A1" / "EEG32EDFCase" / "0000888.EDF"


def test_real_edf_psd_and_bandpower_match_independent_scipy_reference(tmp_path: Path) -> None:
    if not REAL_EDF.is_file():
        pytest.skip("Authorized local A1/EEG32EDFCase/0000888.EDF not present")

    imp = import_recording(
        REAL_EDF,
        tmp_path / "ws",
        participant_id="sub-A1",
        consent_ref="IRB-UGM",
        protocol_name="Rest",
        recording_id="rec-a1",
        allow_partial=True,
        partial_reviewer="QA",
    )
    prep = preprocess_recording(
        Path(imp["canonical_raw_path"]),
        tmp_path / "prep",
        "rec-a1",
        {
            "filter_preset": "gamma_45",
            "bandpass_enabled": True,
            "l_freq": 1.0,
            "h_freq": 45.0,
            "notch_enabled": True,
            "notch_hz": 50.0,
            "reref": "average",
            "use_ica": False,
            "use_qc": True,
            "epoch_duration_s": 2.0,
            "epoch_overlap": 0.5,
        },
    )
    epochs = mne.read_epochs(prep["epochs_fif_path"], preload=True, verbose=False)
    chs = list(epochs.ch_names[:4])
    sfreq = float(epochs.info["sfreq"])
    data_uv = epochs.get_data(picks=chs) * 1e6

    # Worker Welch + trapezoidal integration
    nperseg = min(epochs.get_data().shape[2], round(2.0 * sfreq))
    freqs_w, psd_epochs = welch_density(data_uv, sfreq, nperseg=nperseg)
    psd_w = np.mean(psd_epochs, axis=0)

    # Independent SciPy Welch reference over epochs per channel
    freqs_ref, pxx_ref = welch(
        data_uv,
        fs=sfreq,
        nperseg=nperseg,
        noverlap=nperseg // 2,
        window="hann_periodic",
        detrend="constant",
        scaling="density",
        axis=-1,
    )
    psd_ref = np.mean(pxx_ref, axis=0)
    assert np.allclose(freqs_w, freqs_ref, atol=1e-9)
    assert np.allclose(psd_w, psd_ref, rtol=1e-4, atol=1e-8)

    rows = band_table(
        chs,
        psd_w,
        freqs_w,
        (1.0, 45.0),
        (1.0, 45.0),
        np.full(len(chs), epochs.get_data().shape[0], dtype=int),
        bands=BANDS,
        rate=sfreq,
    )
    for idx, ch in enumerate(chs):
        alpha_mask = (freqs_ref >= 8.0) & (freqs_ref <= 13.0)
        alpha_ref = float(np.trapezoid(psd_ref[idx, alpha_mask], freqs_ref[alpha_mask]))
        row = next(r for r in rows if r["channel"] == ch and r["band"] == "Alpha")
        assert np.isclose(row["absolute_uv2"], alpha_ref, rtol=1e-3, atol=1e-2)
        gamma_row = next(r for r in rows if r["channel"] == ch and r["band"] == "Gamma")
        assert gamma_row["status"] == "ok"


def test_import_labels_audits_matches_duplicates_missing_and_exports_audit_csv(tmp_path: Path) -> None:
    from eeg_worker.labels_import import inspect_label_table, match_and_audit_labels

    label_xlsx = tmp_path / "study_labels.xlsx"
    pd.DataFrame(
        [
            {"participant_id": "sub-01", "group": "Control", "score": 11.0},
            {"participant_id": "sub-02", "group": "Experiment", "score": 22.5},
            {"participant_id": "sub-02", "group": "Experiment", "score": 23.0},  # duplicate
            {"participant_id": "sub-03", "group": None, "score": None},          # missing target
            {"participant_id": "sub-99", "group": "Control", "score": 9.0},      # unmatched external row
        ]
    ).to_excel(label_xlsx, index=False)

    inventory = [
        {"recording_id": "rec-01", "participant_id": "sub-01", "session_id": "ses-1"},
        {"recording_id": "rec-02", "participant_id": "sub-02", "session_id": "ses-1"},
        {"recording_id": "rec-03", "participant_id": "sub-03", "session_id": "ses-1"},
        {"recording_id": "rec-04", "participant_id": "sub-04", "session_id": "ses-1"},  # unmatched recording
    ]

    info = inspect_label_table(label_xlsx)
    assert set(info["columns"]) >= {"participant_id", "group", "score"}

    res = match_and_audit_labels(
        label_path=label_xlsx,
        inventory=inventory,
        participant_col="participant_id",
        target_col="score",
        task_type="regression",
        output_dir=tmp_path / "audit_out",
    )
    audit = res["audit"]
    assert audit["matched_count"] == 1
    assert audit["duplicate_count"] == 1
    assert audit["missing_value_count"] == 1
    assert audit["unmatched_label_count"] == 1
    assert audit["unmatched_recording_count"] == 1
    assert "sub-04" in audit["unmatched_recordings"]
    assert "sub-99" in audit["unmatched_labels"]
    assert "sub-02" in audit["duplicate_participants"]
    assert Path(res["audit_csv_path"]).is_file()
    assert len(res["matched_targets"]) == 1
    assert res["matched_targets"][0]["numeric_value"] == pytest.approx(11.0)


def test_build_dataset_snapshot_supports_regression_multiclass_and_stratified_group_kfold(tmp_path: Path) -> None:
    rng = np.random.default_rng(7)
    records_reg = []
    records_mc = []
    for idx in range(6):
        pid = f"sub-{idx:02d}"
        rid = f"rec-{idx:02d}"
        pdir = tmp_path / rid
        pdir.mkdir(parents=True)
        pq = pdir / "features.parquet"
        npy = pdir / "epochs_tensor.npy"
        pd.DataFrame(
            [
                {
                    "participant_id": pid,
                    "session_id": "ses-01",
                    "recording_id": rid,
                    "epoch_index": ep,
                    "channel": ch,
                    "alpha_power": float(10.0 + idx * 1.5 + rng.normal(0, 0.2)),
                    "beta_power": float(5.0 + idx * 0.8),
                }
                for ep in range(4)
                for ch in ("Fp1", "Fp2")
            ]
        ).to_parquet(pq, index=False)
        np.save(npy, rng.normal(0, 10, size=(4, 2, 128)).astype(np.float32))
        (pdir / "preprocessing_manifest.json").write_text(
            json.dumps({
                "pipeline_version": "1.0.0",
                "effective_passband_hz": [1.0, 40.0],
                "notch_applied_hz": 50.0,
                "reference_applied": "average",
                "config": {"bandpass_enabled": True},
                "channel_names": ["Fp1", "Fp2"],
                "sfreq_hz": 128.0,
                "units": "uV",
                "source_recording_id": rid,
                "epochs_shape": [4, 2, 128],
            }),
            encoding="utf-8",
        )
        records_reg.append(
            {
                "participant_id": pid,
                "session_id": "ses-01",
                "recording_id": rid,
                "label": float(8.0 + idx * 3.5),
                "parquet_path": str(pq),
                "epochs_npy_path": str(npy),
            }
        )
        records_mc.append(
            {
                "participant_id": pid,
                "session_id": "ses-01",
                "recording_id": rid,
                "label": int(idx % 3),
                "parquet_path": str(pq),
                "epochs_npy_path": str(npy),
            }
        )

    reg_snap = build_dataset_snapshot(
        records_reg,
        tmp_path / "ds_reg",
        split_strategy="group_kfold",
        k_folds=3,
        task_type="regression",
        target_name="PSS_continuous",
    )
    assert reg_snap["task_type"] == "regression"
    assert reg_snap["n_folds"] == 3

    mc_snap = build_dataset_snapshot(
        records_mc,
        tmp_path / "ds_mc",
        split_strategy="stratified_group_kfold",
        k_folds=2,
        task_type="multiclass",
        target_name="GroupStage",
    )
    assert mc_snap["task_type"] == "multiclass"
    assert mc_snap["n_folds"] == 2
