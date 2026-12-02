"""Subject-disjoint dataset builder and INV-04 leakage audit."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.model_selection import GroupKFold, LeaveOneGroupOut, StratifiedGroupKFold


class LeakageGuardError(ValueError):
    """Raised whenever dataset splitting attempts to break subject-disjoint grouping."""


def validate_training_classes(
    labels: np.ndarray,
    train_indices: list[int] | np.ndarray,
    fold: int,
    task_type: str = "binary",
) -> None:
    sub = labels[train_indices]
    if task_type == "regression":
        finite = sub[np.isfinite(sub)]
        if finite.size < 2 or float(np.std(finite)) <= 1e-8:
            raise LeakageGuardError(
                f"Training fold {fold} has constant or insufficient numeric target values for regression."
            )
        return
    distinct = set(sub.tolist())
    if task_type == "binary" and distinct != {0, 1}:
        raise LeakageGuardError(
            f"Training fold {fold} must contain both classes (0 and 1). "
            "For LOSO, each class must be represented by at least two distinct labeled participants."
        )
    if len(distinct) < 2:
        raise LeakageGuardError(f"Training fold {fold} requires at least two distinct classes.")

ROW_KEYS = ["participant_id", "session_id", "recording_id", "epoch_index", "label"]
FEATURE_METADATA = set(ROW_KEYS) | {"channel", "protocol_stage", "condition", "window_start_s", "window_end_s",
                                    "source_hash", "source_sha256", "processing_run_id", "qc_status"}
LABELS_REQUIRED = "BLOCKED — LABELS REQUIRED"


def preprocessing_signature(manifest):
    return {key: manifest.get(key) for key in ("pipeline_version", "effective_passband_hz",
                                              "notch_applied_hz", "reference_applied", "config")}


def _scoped_session_id(part_id: str, raw_session: Any) -> str:
    """Scope BIDS/shared session labels (e.g. 'ses-01') to participant_id so distinct subjects do not collide."""
    raw = str(raw_session or "").strip()
    if not raw:
        return f"ses-{part_id}"
    if raw == f"ses-{part_id}" or raw.startswith(f"{part_id}/"):
        return raw
    return f"{part_id}/{raw}"


def _aggregate_epoch_features(rec: dict[str, Any], channels: list[str], epoch_count: int) -> pd.DataFrame:
    rows = pd.read_parquet(rec["parquet_path"])
    part_id, rec_id = str(rec["participant_id"]), str(rec["recording_id"])
    if (rows.empty or set(rows["participant_id"]) != {part_id} or set(rows["recording_id"]) != {rec_id}
            or rows["channel"].isna().any() or not set(rows["channel"]).issubset(channels)
            or not pd.api.types.is_integer_dtype(rows["epoch_index"])
            or rows["epoch_index"].isna().any() or set(rows["epoch_index"]) != set(range(epoch_count))
            or rows.duplicated(["epoch_index", "channel"]).any()
            or len(rows) != epoch_count * rows["channel"].nunique()):
        raise ValueError("Feature identity, channel coverage, or epoch order does not match the recording tensor.")
    numeric = [col for col in rows.select_dtypes(include="number").columns if col not in FEATURE_METADATA]
    if not numeric or np.isinf(rows[numeric].to_numpy(dtype=float)).any():
        raise ValueError("Finite numeric feature columns are required.")
    wide = rows.pivot(index="epoch_index", columns="channel", values=numeric).sort_index()
    wide.columns = [f"{channel}__{feature}" for feature, channel in wide.columns]
    wide = wide.fillna(0.0).reset_index()
    return wide.assign(participant_id=part_id, session_id=_scoped_session_id(part_id, rec.get("session_id")),
                       recording_id=rec_id,
                       label=rec["epoch_labels"] if "epoch_labels" in rec else rec["label"])


def dataset_digest(features_path: Path, tensor_path: Path) -> str:
    digest = hashlib.sha256()
    for path in (features_path, tensor_path):
        with path.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
    return digest.hexdigest()


def build_dataset_snapshot(
    records: list[dict[str, Any]],
    output_dir: Path,
    split_strategy: str = "loso",
    group_before_windowing: bool = True,
    k_folds: int = 5,
    phase_labels: list[str] | None = None,
    task_type: str = "binary",
    target_name: str = "participant_classification",
) -> dict[str, Any]:
    """Assemble versioned ML/DL snapshot and strictly group subjects BEFORE window splits."""
    if not group_before_windowing:
        raise LeakageGuardError(
            "Participant-disjoint guard violation: splitting overlapping epochs before grouping by participant_id is forbidden."
        )
    if not records:
        raise ValueError("Cannot build dataset snapshot from empty records list.")
    if task_type not in {"binary", "multiclass", "regression", "verified_experimental_phase"}:
        raise ValueError(f"Unsupported task_type '{task_type}'.")
    if split_strategy not in {"loso", "group_kfold", "stratified_group_kfold"} or (
        split_strategy in {"group_kfold", "stratified_group_kfold"} and int(k_folds) < 2
    ):
        raise ValueError("Choose LOSO, Group K-Fold, or Stratified Group K-Fold with at least two folds.")
    if split_strategy == "stratified_group_kfold" and task_type == "regression":
        raise ValueError("StratifiedGroupKFold applies to classification targets; use LOSO or GroupKFold for regression.")
    if phase_labels is not None and (len(phase_labels) != 2 or len(set(phase_labels)) != 2 or any(not label for label in phase_labels)):
        raise ValueError("Select two distinct approved experimental phases.")
    if phase_labels is None:
        if any("epoch_labels" in rec for rec in records):
            raise LeakageGuardError(LABELS_REQUIRED)
        for rec in records:
            val = rec.get("label")
            if val is None or (isinstance(val, float) and not np.isfinite(val)):
                raise LeakageGuardError(LABELS_REQUIRED)
            if task_type == "binary" and val not in (0, 1):
                raise LeakageGuardError(LABELS_REQUIRED)
    labels_by_subject: dict[str, Any] = {}
    recording_ids: set[str] = set()

    out_dir = Path(output_dir)

    # Enforce 1 participant_id mapped cleanly without crossing folds
    feature_frames: list[pd.DataFrame] = []
    tensor_chunks: list[np.ndarray] = []
    channel_names_ref: list[str] | None = None
    sfreq_ref: float | None = None
    preprocessing: list[dict[str, Any]] = []

    for rec in records:
        part_id = str(rec["participant_id"])
        rec_id = str(rec["recording_id"])
        label = rec.get("label")
        if rec_id in recording_ids or (phase_labels is None and labels_by_subject.setdefault(part_id, label) != label):
            raise LeakageGuardError("Duplicate recording or conflicting classification labels for one participant.")
        recording_ids.add(rec_id)
        tensor_path = Path(rec["epochs_npy_path"])
        tensor = np.load(tensor_path, mmap_mode="r")
        if tensor.ndim != 3 or not all(tensor.shape) or not np.isfinite(tensor).all():
            raise ValueError("Missing or invalid cleaned epoch tensor.")
        if phase_labels is not None:
            epoch_labels = rec.get("epoch_labels")
            if not isinstance(epoch_labels, list) or len(epoch_labels) != tensor.shape[0] or not set(epoch_labels).issubset({0, 1}):
                raise LeakageGuardError("Verified phase labels must correspond to each selected epoch.")
        if tensor_chunks and tensor.shape[1:] != tensor_chunks[0].shape[1:]:
            raise ValueError("Recordings must have matching channel counts and epoch lengths.")

        prep_meta = json.loads(tensor_path.with_name("preprocessing_manifest.json").read_text(encoding="utf-8"))
        channels = list(prep_meta["channel_names"])
        sfreq = float(prep_meta["sfreq_hz"])
        if (len(channels) != tensor.shape[1] or len(set(channels)) != len(channels)
                or prep_meta.get("units") != "uV" or not np.isfinite(sfreq) or sfreq <= 0
                or prep_meta.get("source_recording_id", rec_id) != rec_id
                or tuple(prep_meta.get("epochs_shape", tensor.shape)) != tensor.shape):
            raise ValueError("Preprocessing metadata does not match the recorded epoch tensor.")
        if channel_names_ref is not None and (channels != channel_names_ref or sfreq != sfreq_ref):
            raise ValueError("Recordings must have matching channel order and sampling rates.")
        channel_names_ref, sfreq_ref = channels, sfreq
        processing = preprocessing_signature(prep_meta)
        if processing not in preprocessing:
            preprocessing.append(processing)
        wide_df = _aggregate_epoch_features(rec, channels, tensor.shape[0])
        if feature_frames and not wide_df.columns.equals(feature_frames[0].columns):
            raise ValueError("Recordings must have matching feature columns and feature channels.")

        feature_frames.append(wide_df)
        tensor_chunks.append(tensor)

    all_df = pd.concat(feature_frames, ignore_index=True)
    all_tensor = np.concatenate(tensor_chunks, axis=0).astype(np.float32)

    features_path = out_dir / "features_epoch_wide.parquet"
    tensor_path = out_dir / "epochs_tensor.npy"
    groups = all_df["participant_id"].to_numpy()
    unique_subjects = sorted(set(groups))
    if len(unique_subjects) < 2:
        raise LeakageGuardError("At least 2 distinct participants are required for subject-disjoint splits.")

    if split_strategy == "loso":
        splitter = LeaveOneGroupOut()
    elif split_strategy == "stratified_group_kfold":
        splitter = StratifiedGroupKFold(n_splits=min(int(k_folds), len(unique_subjects)))
    else:
        splitter = GroupKFold(n_splits=min(int(k_folds), len(unique_subjects)))

    folds: list[dict[str, Any]] = []
    dummy_x = np.zeros((len(all_df), 1), dtype=np.float32)
    y = all_df["label"].to_numpy()
    for fold_idx, (train_idx, test_idx) in enumerate(splitter.split(dummy_x, y, groups=groups)):
        validate_training_classes(y, train_idx, fold_idx + 1, task_type=task_type)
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

    out_dir.mkdir(parents=True, exist_ok=True)
    all_df.to_parquet(features_path, index=False)
    np.save(tensor_path, all_tensor)
    dataset_sha256 = dataset_digest(features_path, tensor_path)
    feature_cols = [c for c in all_df.columns if c not in ROW_KEYS]

    manifest = {
        "dataset_sha256": dataset_sha256,
        "split_strategy": split_strategy,
        "task_type": task_type,
        "target": target_name,
        "group_before_windowing": True,
        "n_subjects": len(unique_subjects),
        "n_epochs": len(all_df),
        "tensor_shape": list(all_tensor.shape),
        "channel_order": channel_names_ref,
        "sfreq_hz": sfreq_ref,
        "units": "uV",
        "preprocessing": preprocessing,
        "feature_columns": feature_cols,
        "features_table_path": str(features_path),
        "epochs_tensor_path": str(tensor_path),
        "folds": folds,
        "class_balance": (
            {"mean": round(float(all_df["label"].mean()), 4), "sd": round(float(all_df["label"].std(ddof=1)) if len(all_df) > 1 else 0.0, 4)}
            if task_type == "regression"
            else {str(k): int(v) for k, v in all_df["label"].value_counts().items()}
        ),
    }
    if phase_labels is not None:
        manifest.update(target="verified_experimental_phase", label_map=dict(enumerate(phase_labels)))
    manifest_path = out_dir / "dataset_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return {
        "manifest_path": str(manifest_path),
        "features_table_path": str(features_path),
        "epochs_tensor_path": str(tensor_path),
        "dataset_sha256": dataset_sha256,
        "n_folds": len(folds),
        "n_subjects": len(unique_subjects),
        "task_type": task_type,
        "target": target_name,
    }


def audit_folds(manifest: dict[str, Any], rows: pd.DataFrame) -> dict[str, Any]:
    """Resolve membership against the actual row indices used by the trainer."""
    folds = manifest["folds"]
    n_rows = len(rows)
    task_type = manifest.get("task_type", "binary")
    valid_labels = (
        np.isfinite(rows["label"].to_numpy(dtype=float)).all()
        if task_type == "regression"
        else rows["label"].nunique() >= 2
        if task_type == "multiclass"
        else set(rows["label"]) == {0, 1}
    )
    membership_ok = (len(folds) >= 2 and manifest.get("group_before_windowing") is True
                     and manifest.get("split_strategy") in {"loso", "group_kfold", "stratified_group_kfold"}
                     and not rows[ROW_KEYS].isna().any().any()
                     and not rows.duplicated(["recording_id", "epoch_index"]).any()
                     and (manifest.get("target") == "verified_experimental_phase"
                          or rows.groupby("participant_id")["label"].nunique().eq(1).all())
                     and valid_labels)
    coverage = np.zeros(n_rows, dtype=np.int64)
    shared_subjects = 0
    shared_sessions = 0
    for fold in folds:
        train, test = fold["train_indices"], fold["test_indices"]
        if not train or not test or any(type(i) is not int or i < 0 or i >= n_rows for i in train + test):
            membership_ok = False
            continue
        coverage[test] += 1
        membership_ok &= len(set(train + test)) == len(train) + len(test) == n_rows
        for field, kind in (("participant_id", "subjects"), ("session_id", "sessions")):
            actual_train = set(rows.iloc[train][field])
            actual_test = set(rows.iloc[test][field])
            membership_ok &= (actual_train == set(fold[f"train_{kind}"])
                              and actual_test == set(fold[f"test_{kind}"]))
            if field == "participant_id":
                shared_subjects += len(actual_train & actual_test)
                membership_ok &= manifest.get("split_strategy") != "loso" or len(actual_test) == 1
            else:
                shared_sessions += len(actual_train & actual_test)
    return {
        "n_folds": len(folds),
        "shared_subjects_count": shared_subjects,
        "shared_sessions_count": shared_sessions,
        "leakage_free": bool(membership_ok and shared_subjects == shared_sessions == 0 and np.all(coverage == 1)),
    }


def verify_subject_disjoint_folds(manifest_path: Path | str) -> dict[str, Any]:
    manifest = json.loads(Path(manifest_path).read_text(encoding="utf-8"))
    return audit_folds(manifest, pd.read_parquet(manifest["features_table_path"], columns=ROW_KEYS))
