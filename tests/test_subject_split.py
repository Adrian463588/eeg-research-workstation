"""FR-05 & INV-04: Adversarial leakage-free subject-disjoint split verification."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from conftest import make_synthetic_raw
from eeg_worker.dataset import (
    LeakageGuardError,
    build_dataset_snapshot,
    verify_subject_disjoint_folds,
)
from eeg_worker.features import extract_features_to_parquet
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.trainer import train_model


def test_overlapping_windows_never_cross_subject_splits(tmp_path: Path) -> None:
    subject_artifacts = []
    for idx in range(6):
        sub_id = f"sub-{idx + 1:03d}"
        stress = idx % 2 == 1
        raw = make_synthetic_raw(duration_s=10.0, seed=200 + idx, stress_mode=stress)
        raw_path = tmp_path / f"{sub_id}_raw.fif"
        raw.save(raw_path, overwrite=True, verbose=False)

        prep = preprocess_recording(
            canonical_raw_path=raw_path,
            output_dir=tmp_path / f"prep_{sub_id}",
            recording_id=f"rec-{sub_id}",
            config={"epoch_duration_s": 2.0, "epoch_overlap": 0.5},  # overlapping!
        )
        pq_path = tmp_path / f"{sub_id}.parquet"
        extract_features_to_parquet(
            epochs_npz_or_fif=Path(prep["epochs_fif_path"]),
            output_parquet_path=pq_path,
            recording_id=f"rec-{sub_id}",
            participant_id=sub_id,
            label=1 if stress else 0,
            protocol_stage="stress_task" if stress else "baseline",
        )
        subject_artifacts.append(
            {
                "participant_id": sub_id,
                "session_id": f"ses-{sub_id}",
                "recording_id": f"rec-{sub_id}",
                "label": 1 if stress else 0,
                "parquet_path": str(pq_path),
                "epochs_npy_path": prep["epochs_npy_path"],
            }
        )

    snapshot = build_dataset_snapshot(
        records=subject_artifacts,
        output_dir=tmp_path / "dataset_v1",
        split_strategy="loso",
        group_before_windowing=True,
    )
    audit = verify_subject_disjoint_folds(snapshot["manifest_path"])
    assert audit["shared_subjects_count"] == 0
    assert audit["shared_sessions_count"] == 0
    assert audit["n_folds"] == 6
    assert len(snapshot["dataset_sha256"]) == 64

    df = pd.read_parquet(snapshot["features_table_path"])
    assert {"participant_id", "session_id", "epoch_index", "label"}.issubset(df.columns)
    manifest_path = Path(snapshot["manifest_path"])
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    fold = manifest["folds"][0]
    fold["train_indices"].append(fold["test_indices"][0])
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    assert not verify_subject_disjoint_folds(manifest_path)["leakage_free"]
    with pytest.raises(LeakageGuardError):
        train_model(manifest_path, tmp_path / "rejected_model")
    assert not (tmp_path / "rejected_model").exists()


def test_batch_features_align_to_epoch_tensor_and_exclude_provenance(tmp_path: Path) -> None:
    records = []
    for idx in range(4):
        subject = f"subject-{idx}"
        folder = tmp_path / subject
        folder.mkdir()
        parquet, tensor = folder / "features.parquet", folder / "epochs_tensor.npy"
        pd.DataFrame({
            "participant_id": [subject] * 2, "recording_id": [subject] * 2,
            "session_id": ["source-session"] * 2, "source_hash": ["abc"] * 2,
            "processing_run_id": ["run"] * 2, "window_start_s": [1.0, 0.0],
            "epoch_index": [1, 0], "channel": ["Cz", "Cz"], "rms_uv": [12.0, 8.0],
        }).to_parquet(parquet)
        np.save(tensor, np.array([[[8.0]], [[12.0]]], dtype=np.float32))
        (folder / "preprocessing_manifest.json").write_text(json.dumps({
            "channel_names": ["Cz"], "sfreq_hz": 200, "units": "uV",
        }), encoding="utf-8")
        records.append({
            "participant_id": subject, "recording_id": subject, "label": idx % 2,
            "parquet_path": parquet, "epochs_npy_path": tensor,
        })
    snapshot = build_dataset_snapshot(records, tmp_path / "ordered")
    manifest = json.loads(Path(snapshot["manifest_path"]).read_text(encoding="utf-8"))
    assert manifest["feature_columns"] == ["Cz__rms_uv"]
    frame = pd.read_parquet(snapshot["features_table_path"])
    assert frame["epoch_index"].tolist() == [0, 1] * 4
    np.testing.assert_array_equal(frame["Cz__rms_uv"], np.load(snapshot["epochs_tensor_path"])[:, 0, 0])


def test_disabling_subject_grouping_raises_leakage_guard_error(tmp_path: Path) -> None:
    with pytest.raises(LeakageGuardError):
        build_dataset_snapshot(
            records=[],
            output_dir=tmp_path / "bad_ds",
            split_strategy="loso",
            group_before_windowing=False,
        )


def test_loso_rejects_folds_that_lose_a_class(tmp_path: Path) -> None:
    records = []
    for label in (0, 1):
        participant = f"sub-{label}"
        parquet = tmp_path / f"{participant}.parquet"
        folder = tmp_path / participant
        folder.mkdir()
        tensor = folder / "epochs_tensor.npy"
        (folder / "preprocessing_manifest.json").write_text(json.dumps({
            "channel_names": ["Cz"], "sfreq_hz": 200, "units": "uV",
        }), encoding="utf-8")
        pd.DataFrame({
            "participant_id": [participant], "recording_id": [participant],
            "epoch_index": [0], "channel": ["Cz"], "rms_uv": [1.0],
        }).to_parquet(parquet)
        np.save(tensor, np.zeros((1, 1, 8), dtype=np.float32))
        records.append({
            "participant_id": participant, "recording_id": participant, "label": label,
            "parquet_path": parquet, "epochs_npy_path": tensor,
        })
    with pytest.raises(LeakageGuardError, match="both classes"):
        build_dataset_snapshot(records, tmp_path / "snapshot")
