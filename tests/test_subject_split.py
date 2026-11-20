"""FR-05 & INV-04: Adversarial leakage-free subject-disjoint split verification."""

from __future__ import annotations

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
        tensor = tmp_path / f"{participant}.npy"
        pd.DataFrame({
            "participant_id": [participant], "recording_id": [participant],
            "epoch_index": [0], "channel": ["Cz"], "rms_uv": [1.0],
        }).to_parquet(parquet)
        np.save(tensor, np.zeros((1, 1, 8), dtype=np.float32))
        records.append({
            "participant_id": participant, "label": label,
            "parquet_path": parquet, "epochs_npy_path": tensor,
        })
    with pytest.raises(LeakageGuardError, match="both classes"):
        build_dataset_snapshot(records, tmp_path / "snapshot")
