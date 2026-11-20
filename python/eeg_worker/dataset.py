"""Subject-disjoint dataset builder and INV-04 leakage audit."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.model_selection import GroupKFold, LeaveOneGroupOut


class LeakageGuardError(ValueError):
    """Raised whenever dataset splitting attempts to break subject-disjoint grouping."""


def validate_training_classes(labels: np.ndarray, train_indices: list[int] | np.ndarray, fold: int) -> None:
    if set(labels[train_indices]) != {0, 1}:
        raise LeakageGuardError(
            f"Training fold {fold} must contain both classes (0 and 1). "
            "For LOSO, each class must be represented by at least two distinct labeled participants."
        )



def _aggregate_epoch_features(parquet_path: Path, session_id: str, label: int) -> pd.DataFrame:
    raw_df = pd.read_parquet(parquet_path)
    meta_cols = {"participant_id", "recording_id", "epoch_index", "channel", "protocol_stage", "label"}
    num_cols = [c for c in raw_df.columns if c not in meta_cols]
    wide_parts: list[pd.DataFrame] = []

    grouped = raw_df.groupby(["participant_id", "recording_id", "epoch_index"], sort=False)
    for (part_id, rec_id, ep_idx), grp in grouped:
        row: dict[str, Any] = {
            "participant_id": str(part_id),
            "session_id": session_id,
            "recording_id": str(rec_id),
            "epoch_index": int(ep_idx),
            "label": int(label),
        }
        for _, ch_row in grp.iterrows():
            ch = str(ch_row["channel"])
            for feat in num_cols:
                val = ch_row[feat]
                row[f"{ch}__{feat}"] = 0.0 if pd.isna(val) else float(val)
        wide_parts.append(pd.DataFrame([row]))
    return pd.concat(wide_parts, ignore_index=True) if wide_parts else pd.DataFrame()


def build_dataset_snapshot(
    records: list[dict[str, Any]],
    output_dir: Path,
    split_strategy: str = "loso",
    group_before_windowing: bool = True,
    k_folds: int = 5,
) -> dict[str, Any]:
    """Assemble versioned ML/DL snapshot and strictly group subjects BEFORE window splits."""
    if not group_before_windowing:
        raise LeakageGuardError(
            "INV-04 violation: splitting overlapping epochs before grouping by participant_id is forbidden."
        )
    if not records:
        raise ValueError("Cannot build dataset snapshot from empty records list.")

    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # Enforce 1 participant_id mapped cleanly without crossing folds
    feature_frames: list[pd.DataFrame] = []
    tensor_chunks: list[np.ndarray] = []
    channel_names_ref: list[str] | None = None
    sfreq_ref: float | None = None

    for rec in records:
        part_id = str(rec["participant_id"])
        sess_id = str(rec.get("session_id") or f"ses-{part_id}")
        label = int(rec["label"])

        wide_df = _aggregate_epoch_features(Path(rec["parquet_path"]), sess_id, label)
        tensor = np.load(Path(rec["epochs_npy_path"])).astype(np.float32)
        if tensor.ndim != 3 or wide_df.empty:
            raise ValueError(f"Missing feature rows or invalid epoch tensor for {sess_id}.")
        if len(wide_df) != tensor.shape[0]:
            raise ValueError(f"Epoch mismatch between Parquet ({len(wide_df)}) and NPY ({tensor.shape[0]}).")
        if tensor_chunks and tensor.shape[1:] != tensor_chunks[0].shape[1:]:
            raise ValueError("Recordings must have matching channel counts and epoch lengths.")

        prep_manifest_path = Path(rec["epochs_npy_path"]).with_name("preprocessing_manifest.json")
        if prep_manifest_path.exists():
            prep_meta = json.loads(prep_manifest_path.read_text(encoding="utf-8"))
            channels = list(prep_meta["channel_names"])
            sfreq = float(prep_meta["sfreq_hz"])
            if channel_names_ref is not None and (channels != channel_names_ref or sfreq != sfreq_ref):
                raise ValueError("Recordings must have matching channel order and sampling rates.")
            channel_names_ref = channels
            sfreq_ref = sfreq

        feature_frames.append(wide_df)
        tensor_chunks.append(tensor)

    all_df = pd.concat(feature_frames, ignore_index=True).fillna(0.0)
    all_tensor = np.concatenate(tensor_chunks, axis=0).astype(np.float32)

    features_path = out_dir / "features_epoch_wide.parquet"
    tensor_path = out_dir / "epochs_tensor.npy"
    groups = all_df["participant_id"].to_numpy()
    unique_subjects = sorted(set(groups))
    if len(unique_subjects) < 2:
        raise LeakageGuardError("At least 2 distinct participants are required for subject-disjoint splits.")

    splitter = (
        LeaveOneGroupOut()
        if split_strategy == "loso"
        else GroupKFold(n_splits=min(int(k_folds), len(unique_subjects)))
    )

    folds: list[dict[str, Any]] = []
    dummy_x = np.zeros((len(all_df), 1), dtype=np.float32)
    y = all_df["label"].to_numpy()
    for fold_idx, (train_idx, test_idx) in enumerate(splitter.split(dummy_x, y, groups=groups)):
        validate_training_classes(y, train_idx, fold_idx + 1)
        train_subs = sorted(set(groups[train_idx].tolist()))
        test_subs = sorted(set(groups[test_idx].tolist()))
        train_sess = sorted(set(all_df.iloc[train_idx]["session_id"].tolist()))
        test_sess = sorted(set(all_df.iloc[test_idx]["session_id"].tolist()))
        overlap_subs = set(train_subs) & set(test_subs)
        overlap_sess = set(train_sess) & set(test_sess)
        if overlap_subs or overlap_sess:
            raise LeakageGuardError(
                f"Detected leakage in fold {fold_idx}: subs={overlap_subs}, sess={overlap_sess}"
            )
        folds.append(
            {
                "fold": fold_idx,
                "train_subjects": train_subs,
                "test_subjects": test_subs,
                "train_sessions": train_sess,
                "test_sessions": test_sess,
                "train_indices": [int(i) for i in train_idx],
                "test_indices": [int(i) for i in test_idx],
            }
        )

    all_df.to_parquet(features_path, index=False)
    np.save(tensor_path, all_tensor)
    dataset_sha256 = hashlib.sha256(
        features_path.read_bytes() + tensor_path.read_bytes()
    ).hexdigest()

    meta_cols = {"participant_id", "session_id", "recording_id", "epoch_index", "label"}
    feature_cols = [c for c in all_df.columns if c not in meta_cols]

    manifest = {
        "dataset_sha256": dataset_sha256,
        "split_strategy": split_strategy,
        "group_before_windowing": True,
        "n_subjects": len(unique_subjects),
        "n_epochs": len(all_df),
        "tensor_shape": list(all_tensor.shape),
        "channel_order": channel_names_ref or [f"ch_{i}" for i in range(all_tensor.shape[1])],
        "sfreq_hz": sfreq_ref or 256.0,
        "feature_columns": feature_cols,
        "features_table_path": str(features_path),
        "epochs_tensor_path": str(tensor_path),
        "folds": folds,
        "class_balance": {str(k): int(v) for k, v in all_df["label"].value_counts().items()},
    }
    manifest_path = out_dir / "dataset_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return {
        "manifest_path": str(manifest_path),
        "features_table_path": str(features_path),
        "epochs_tensor_path": str(tensor_path),
        "dataset_sha256": dataset_sha256,
        "n_folds": len(folds),
        "n_subjects": len(unique_subjects),
    }


def verify_subject_disjoint_folds(manifest_path: Path | str) -> dict[str, Any]:
    """Audit saved folds and verify zero shared participant_id or session_id."""
    manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
    shared_subjects = 0
    shared_sessions = 0
    for fold in manifest["folds"]:
        shared_subjects += len(set(fold["train_subjects"]) & set(fold["test_subjects"]))
        shared_sessions += len(set(fold["train_sessions"]) & set(fold["test_sessions"]))
    return {
        "n_folds": len(manifest["folds"]),
        "shared_subjects_count": shared_subjects,
        "shared_sessions_count": shared_sessions,
        "leakage_free": shared_subjects == 0 and shared_sessions == 0,
    }
