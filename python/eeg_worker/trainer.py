"""Dual-track CPU/optional-CUDA model trainer: Classical ML & Clean-Room EEGNet."""

from __future__ import annotations

import copy
import itertools
import json
import pickle
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import torch
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
from sklearn.dummy import DummyClassifier, DummyRegressor
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import (
    accuracy_score,
    balanced_accuracy_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    mean_absolute_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
    root_mean_squared_error,
)
from sklearn.model_selection import StratifiedShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC, SVR
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

from .dataset import (
    LABELS_REQUIRED,
    ROW_KEYS,
    LeakageGuardError,
    audit_folds,
    dataset_digest,
    validate_training_classes,
)
from .importer import compute_sha256

CLASSICAL_CLASSIFIERS = {"svm_rbf", "random_forest", "lda", "logreg"}
CLASSICAL_REGRESSORS = {"ridge", "svr_rbf", "random_forest_reg"}


class CleanEEGNet(nn.Module):
    """Clean-room PyTorch EEGNet-style architecture operating on [batch, channels, samples]."""

    def __init__(self, n_channels: int, n_samples: int, n_classes: int = 2, f1: int = 8, d: int = 2) -> None:
        super().__init__()
        self.n_channels = n_channels
        self.n_samples = n_samples
        self.n_classes = n_classes
        f2 = f1 * d

        self.temporal = nn.Sequential(
            nn.Conv2d(1, f1, kernel_size=(1, 32), padding=(0, 16), bias=False),
            nn.BatchNorm2d(f1),
        )
        self.spatial = nn.Sequential(
            nn.Conv2d(f1, f2, kernel_size=(n_channels, 1), groups=f1, bias=False),
            nn.BatchNorm2d(f2),
            nn.ELU(),
            nn.AvgPool2d(kernel_size=(1, 4)),
            nn.Dropout(p=0.25),
        )
        self.separable = nn.Sequential(
            nn.Conv2d(f2, f2, kernel_size=(1, 16), padding=(0, 8), groups=f2, bias=False),
            nn.Conv2d(f2, f2, kernel_size=(1, 1), bias=False),
            nn.BatchNorm2d(f2),
            nn.ELU(),
            nn.AvgPool2d(kernel_size=(1, 8)),
            nn.Dropout(p=0.25),
        )
        with torch.no_grad():
            dummy = torch.zeros(1, 1, n_channels, n_samples)
            feat_dim = int(self._forward_features(dummy).shape[1])
        self.classifier = nn.Linear(feat_dim, n_classes)

    def _forward_features(self, x: torch.Tensor) -> torch.Tensor:
        x = self.temporal(x)
        x = self.spatial(x)
        x = self.separable(x)
        return torch.flatten(x, start_dim=1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        # Input contract: [batch, channels, samples]
        x4d = x.unsqueeze(1)
        feats = self._forward_features(x4d)
        return self.classifier(feats)


def _compute_ece(y_true: np.ndarray, y_probs: np.ndarray, n_bins: int = 10) -> float:
    confidences = np.max(y_probs, axis=1)
    predictions = np.argmax(y_probs, axis=1)
    accuracies = (predictions == y_true).astype(np.float64)
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    for b_lo, b_hi in itertools.pairwise(bins):
        mask = (confidences > b_lo) & (confidences <= b_hi)
        if np.any(mask):
            ece += (np.sum(mask) / len(y_true)) * abs(float(np.mean(accuracies[mask]) - np.mean(confidences[mask])))
    return round(float(ece), 5)


def _safe_roc_auc(y_true: np.ndarray, y_probs: np.ndarray, labels: list[int]) -> float | None:
    if len(set(y_true.tolist())) < 2:
        return None
    try:
        if len(labels) == 2 and y_probs.shape[1] == 2:
            return round(float(roc_auc_score(y_true, y_probs[:, 1])), 4)
        return round(float(roc_auc_score(y_true, y_probs, multi_class="ovr", average="macro", labels=labels)), 4)
    except ValueError:
        return None


def _safe_brier(y_true: np.ndarray, y_probs: np.ndarray, labels: list[int]) -> float | None:
    try:
        if len(labels) == 2 and y_probs.shape[1] == 2:
            y_bin = (y_true == labels[1]).astype(np.int64)
            return round(float(brier_score_loss(y_bin, y_probs[:, 1])), 5)
        y_idx = np.array([labels.index(int(val)) for val in y_true], dtype=np.int64)
        onehot = np.eye(len(labels), dtype=np.float64)[y_idx]
        return round(float(np.mean(np.sum((y_probs - onehot) ** 2, axis=1))), 5)
    except ValueError:
        return None


def _compute_classification_metrics(
    y_true: np.ndarray,
    y_probs: np.ndarray,
    labels: list[int],
    label_map: dict[str, str],
) -> dict[str, Any]:
    pred_idx = np.argmax(y_probs, axis=1)
    y_pred = np.array([labels[i] for i in pred_idx], dtype=np.int64)
    cm = confusion_matrix(y_true, y_pred, labels=labels)
    acc = float(accuracy_score(y_true, y_pred))
    macro_f1 = float(f1_score(y_true, y_pred, labels=labels, average="macro", zero_division=0))
    bal_acc = float(balanced_accuracy_score(y_true, y_pred))
    prec_macro = float(precision_score(y_true, y_pred, labels=labels, average="macro", zero_division=0))
    rec_macro = float(recall_score(y_true, y_pred, labels=labels, average="macro", zero_division=0))

    per_class: dict[str, dict[str, float]] = {}
    total = float(np.sum(cm))
    for i, lbl in enumerate(labels):
        tp = float(cm[i, i])
        fn = float(np.sum(cm[i, :]) - tp)
        fp = float(np.sum(cm[:, i]) - tp)
        tn = float(total - tp - fn - fp)
        sens = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        spec = tn / (tn + fp) if (tn + fp) > 0 else 0.0
        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        f1_c = (2 * prec * sens / (prec + sens)) if (prec + sens) > 0 else 0.0
        per_class[label_map.get(str(lbl), str(lbl))] = {
            "sensitivity": round(sens, 4),
            "specificity": round(spec, 4),
            "precision": round(prec, 4),
            "recall": round(sens, 4),
            "f1": round(f1_c, 4),
            "support": int(tp + fn),
        }

    y_idx = np.array([labels.index(int(val)) for val in y_true], dtype=np.int64)
    return {
        "accuracy": round(acc, 4),
        "macro_f1": round(macro_f1, 4),
        "balanced_accuracy": round(bal_acc, 4),
        "precision_macro": round(prec_macro, 4),
        "recall_macro": round(rec_macro, 4),
        "roc_auc": _safe_roc_auc(y_true, y_probs, labels),
        "brier_score": _safe_brier(y_true, y_probs, labels),
        "ece": _compute_ece(y_idx, y_probs),
        "confusion_matrix": cm.tolist(),
        "class_labels": [label_map.get(str(lbl), str(lbl)) for lbl in labels],
        "per_class": per_class,
    }


def _compute_regression_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, Any]:
    mae = float(mean_absolute_error(y_true, y_pred))
    rmse = float(root_mean_squared_error(y_true, y_pred))
    r2 = float(r2_score(y_true, y_pred)) if len(y_true) >= 2 else 0.0
    if len(y_true) >= 2 and float(np.std(y_true)) > 0 and float(np.std(y_pred)) > 0:
        pearson_r: float | None = round(float(np.corrcoef(y_true, y_pred)[0, 1]), 4)
    else:
        pearson_r = None
    return {
        "mae": round(mae, 4),
        "rmse": round(rmse, 4),
        "r2": round(r2, 4),
        "pearson_r": pearson_r,
    }


def _compute_participant_classification_metrics(
    participants: list[str],
    y_true: np.ndarray,
    y_probs: np.ndarray,
    labels: list[int],
    label_map: dict[str, str],
) -> dict[str, Any]:
    part_arr = np.asarray(participants, dtype=object)
    unique_parts = sorted(set(participants))
    p_true: list[int] = []
    p_probs: list[np.ndarray] = []
    for pid in unique_parts:
        mask = part_arr == pid
        vals, counts = np.unique(y_true[mask], return_counts=True)
        p_true.append(int(vals[int(np.argmax(counts))]))
        p_probs.append(np.mean(y_probs[mask], axis=0))
    summary = _compute_classification_metrics(np.asarray(p_true, dtype=np.int64), np.vstack(p_probs), labels, label_map)
    summary["n_participants"] = len(unique_parts)
    return summary


def _compute_participant_regression_metrics(
    participants: list[str],
    y_true: np.ndarray,
    y_pred: np.ndarray,
) -> dict[str, Any]:
    part_arr = np.asarray(participants, dtype=object)
    unique_parts = sorted(set(participants))
    p_true = np.array([float(np.mean(y_true[part_arr == pid])) for pid in unique_parts], dtype=np.float64)
    p_pred = np.array([float(np.mean(y_pred[part_arr == pid])) for pid in unique_parts], dtype=np.float64)
    summary = _compute_regression_metrics(p_true, p_pred)
    summary["n_participants"] = len(unique_parts)
    return summary


def fit_fold_classical_pipeline(
    x_train: np.ndarray,
    y_train: np.ndarray,
    *,
    algorithm: str = "logreg",
    task_type: str = "binary",
    seed: int = 42,
) -> Pipeline:
    """Fit train-only imputer + standardizer + classical estimator without test-fold leakage."""
    if task_type == "regression":
        regressors = {
            "ridge": Ridge(alpha=1.0),
            "svr_rbf": SVR(kernel="rbf", C=1.0),
            "random_forest_reg": RandomForestRegressor(n_estimators=100, random_state=seed),
        }
        if algorithm not in regressors:
            raise ValueError(f"Unsupported classical regression algorithm '{algorithm}'.")
        pipe = Pipeline(
            [
                ("imputer", SimpleImputer(strategy="median")),
                ("scaler", StandardScaler()),
                ("reg", regressors[algorithm]),
            ]
        )
        pipe.fit(x_train, y_train.astype(np.float64))
        return pipe

    estimators = {
        "svm_rbf": SVC(kernel="rbf", probability=True, class_weight="balanced", random_state=seed),
        "random_forest": RandomForestClassifier(n_estimators=100, class_weight="balanced", random_state=seed),
        "lda": LinearDiscriminantAnalysis(),
        "logreg": LogisticRegression(max_iter=500, class_weight="balanced", random_state=seed),
    }
    if algorithm not in estimators:
        raise ValueError(f"Unsupported classical ML algorithm '{algorithm}'.")
    pipe = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            ("clf", estimators[algorithm]),
        ]
    )
    pipe.fit(x_train, y_train.astype(np.int64))
    return pipe


def _split_train_val_indices(
    y_train: np.ndarray,
    train_subjects: np.ndarray | None,
    seed: int,
) -> tuple[np.ndarray, np.ndarray, list[str], list[str]]:
    """Split strictly inside training data (subject-grouped when >=3 subjects exist)."""
    n = len(y_train)
    all_idx = np.arange(n)
    if train_subjects is not None:
        unique_subs = sorted(set(train_subjects.tolist()))
        if len(unique_subs) >= 3:
            # Prefer a validation subject preserving class diversity when possible
            for cand in unique_subs:
                tr_mask = train_subjects != cand
                if len(set(y_train[tr_mask].tolist())) == len(set(y_train.tolist())):
                    va_mask = ~tr_mask
                    return all_idx[tr_mask], all_idx[va_mask], sorted(set(train_subjects[tr_mask].tolist())), [cand]

    if n >= 6 and len(set(y_train.tolist())) >= 2 and min(np.bincount(y_train.astype(np.int64))) >= 2:
        try:
            splitter = StratifiedShuffleSplit(n_splits=1, test_size=0.2, random_state=seed)
            sub_tr, sub_va = next(splitter.split(all_idx, y_train))
            tr_subs = sorted(set(train_subjects[sub_tr].tolist())) if train_subjects is not None else []
            return sub_tr, sub_va, tr_subs, []
        except ValueError:
            pass
    split_pt = max(1, int(n * 0.8))
    if split_pt >= n:
        split_pt = max(1, n - 1)
    tr_subs = sorted(set(train_subjects[:split_pt].tolist())) if train_subjects is not None else []
    va_subs = sorted(set(train_subjects[split_pt:].tolist())) if train_subjects is not None else []
    return all_idx[:split_pt], all_idx[split_pt:], tr_subs, [s for s in va_subs if s not in tr_subs]


def _train_torch_fold(
    x_train: np.ndarray,
    y_train: np.ndarray,
    n_classes: int,
    seed: int,
    max_epochs: int,
    device: torch.device,
    *,
    train_subjects: np.ndarray | None = None,
    patience: int = 4,
    epoch_cb: Callable[[int, float, float, float], None] | None = None,
) -> tuple[CleanEEGNet, float, float, list[dict[str, float]], dict[str, Any]]:
    torch.manual_seed(seed)
    tr_sub_idx, va_sub_idx, inner_tr_subs, inner_va_subs = _split_train_val_indices(y_train, train_subjects, seed)
    mean = float(np.mean(x_train[tr_sub_idx]))
    std = float(np.std(x_train[tr_sub_idx])) or 1.0
    x_tr_norm = ((x_train[tr_sub_idx] - mean) / std).astype(np.float32)
    x_va_norm = ((x_train[va_sub_idx] - mean) / std).astype(np.float32)

    model = CleanEEGNet(n_channels=x_train.shape[1], n_samples=x_train.shape[2], n_classes=n_classes).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=1e-4)
    criterion = nn.CrossEntropyLoss()

    ds = TensorDataset(torch.from_numpy(x_tr_norm), torch.from_numpy(y_train[tr_sub_idx].astype(np.int64)))
    loader = DataLoader(ds, batch_size=min(32, len(ds)), shuffle=True)
    x_va_t = torch.from_numpy(x_va_norm).to(device)
    y_va_t = torch.from_numpy(y_train[va_sub_idx].astype(np.int64)).to(device)

    epoch_curves: list[dict[str, float]] = []
    best_val_loss = float("inf")
    best_state = copy.deepcopy(model.state_dict())
    stale_epochs = 0
    early_stopped_epoch = max(1, max_epochs)

    for ep_idx in range(1, max(1, max_epochs) + 1):
        model.train()
        total_loss = 0.0
        batches = 0
        for bx, by in loader:
            bx = bx.to(device)
            by = by.to(device)
            optimizer.zero_grad()
            logits = model(bx)
            loss = criterion(logits, by)
            loss.backward()
            optimizer.step()
            total_loss += float(loss.item())
            batches += 1
        train_loss = round(total_loss / max(1, batches), 5)

        model.eval()
        with torch.no_grad():
            va_logits = model(x_va_t)
            val_loss = round(float(criterion(va_logits, y_va_t).item()), 5)
            va_pred = torch.argmax(va_logits, dim=-1).cpu().numpy()
            val_f1 = round(float(f1_score(y_train[va_sub_idx], va_pred, average="macro", zero_division=0)), 4)

        epoch_curves.append(
            {"epoch": ep_idx, "train_loss": train_loss, "val_loss": val_loss, "val_metric": val_f1}
        )
        if epoch_cb is not None:
            epoch_cb(ep_idx, train_loss, val_loss, val_f1)

        if val_loss < best_val_loss - 1e-4:
            best_val_loss = val_loss
            best_state = copy.deepcopy(model.state_dict())
            stale_epochs = 0
            early_stopped_epoch = ep_idx
        else:
            stale_epochs += 1
            if ep_idx >= 3 and stale_epochs >= patience:
                break

    model.load_state_dict(best_state)
    model.eval()
    val_detail = {
        "train_subjects": inner_tr_subs,
        "val_subjects": inner_va_subs,
        "early_stopped_epoch": early_stopped_epoch,
        "best_val_loss": round(best_val_loss if np.isfinite(best_val_loss) else 0.0, 5),
    }
    return model, mean, std, epoch_curves, val_detail


def train_model(
    dataset_manifest_path: Path,
    output_dir: Path,
    track: str = "classical_ml",
    algorithm: str = "svm_rbf",
    seed: int = 42,
    max_epochs: int = 20,
    prefer_cuda: bool = False,
    progress_cb: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Train classical ML or PyTorch EEGNet across subject-disjoint folds and persist reference model."""
    manifest = json.loads(Path(dataset_manifest_path).read_text(encoding="utf-8"))
    if manifest.get("supervision_status") == LABELS_REQUIRED:
        raise LeakageGuardError(LABELS_REQUIRED)
    features_path, tensor_path = Path(manifest["features_table_path"]), Path(manifest["epochs_tensor_path"])
    parent = Path(dataset_manifest_path).resolve().parent
    if any(not path.resolve().parent.samefile(parent) for path in (features_path, tensor_path)):
        raise LeakageGuardError("Dataset artifact paths must belong to the snapshot directory.")
    if dataset_digest(features_path, tensor_path) != manifest.get("dataset_sha256"):
        raise LeakageGuardError("Dataset artifact checksum changed. Rebuild the snapshot.")
    df = pd.read_parquet(features_path)
    if not audit_folds(manifest, df)["leakage_free"]:
        raise LeakageGuardError("Saved folds do not match the participant-disjoint dataset rows.")
    if manifest.get("target") == "verified_experimental_phase":
        ledger = parent / "phase_provenance.parquet"
        if not ledger.is_file() or compute_sha256(ledger) != manifest.get("phase_provenance_sha256"):
            raise LeakageGuardError("Verified phase provenance is missing or changed.")
        phase = pd.read_parquet(ledger, columns=["recording_id", "epoch_index", "condition"])
        keyed = df.merge(phase, on=["recording_id", "epoch_index"], how="left", validate="one_to_one")
        if len(phase) != len(df) or not keyed["label"].astype(str).map(manifest["label_map"]).eq(keyed["condition"]).all():
            raise LeakageGuardError("Dataset labels disagree with the reviewed experimental phases.")
    feat_cols: list[str] = list(manifest["feature_columns"])
    if not feat_cols or set(feat_cols) != set(df.columns) - set(ROW_KEYS) or len(set(feat_cols)) != len(feat_cols):
        raise LeakageGuardError("Dataset predictors do not match the verified feature schema.")
    raw_feat = df[feat_cols].to_numpy(dtype=np.float32)
    x_feat = np.where(np.isfinite(raw_feat), raw_feat, np.nan).astype(np.float32)
    x_tensor = np.load(tensor_path, mmap_mode="r")
    if x_tensor.ndim != 3 or x_tensor.shape[0] != len(df) or list(x_tensor.shape) != manifest["tensor_shape"]:
        raise LeakageGuardError("Dataset tensor shape does not match verified feature rows.")

    task_type = str(manifest.get("task_type") or "binary")
    is_regression = task_type == "regression"
    y = df["label"].to_numpy(dtype=np.float64 if is_regression else np.int64)
    classes: list[int] = [] if is_regression else sorted(set(y.tolist()))
    label_map: dict[str, str] = (
        {}
        if is_regression
        else {str(k): str(v) for k, v in manifest.get("label_map", {str(c): f"class_{c}" for c in classes}).items()}
    )

    oof_true: list[float] = []
    oof_probs: list[np.ndarray] = []
    oof_preds_reg: list[float] = []
    oof_participants: list[str] = []
    oof_recordings: list[str] = []
    oof_epochs: list[int] = []
    fold_history: list[dict[str, Any]] = []
    fold_val_details: list[dict[str, Any]] = []
    all_epoch_curves: list[list[dict[str, float]]] = []
    part_series = df["participant_id"].to_numpy(dtype=object)
    rec_series = df["recording_id"].to_numpy(dtype=object)
    epoch_series = df["epoch_index"].to_numpy(dtype=np.int64)

    folds = list(manifest["folds"])
    for index, fold in enumerate(folds, 1):
        validate_training_classes(y, fold["train_indices"], index, task_type=task_type)
    total_folds = max(1, len(folds))
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    def emit(done: int, msg: str) -> None:
        if progress_cb is not None:
            progress_cb({"event": "progress", "stage": "training", "completed": done, "total": total_folds + 1, "message": msg})

    if track == "classical_ml":
        device_str = "cpu"
        for f_idx, fold in enumerate(folds):
            emit(f_idx, f"{algorithm} · Fold {f_idx + 1}/{total_folds}")
            tr_idx = fold["train_indices"]
            te_idx = fold["test_indices"]
            pipe = fit_fold_classical_pipeline(
                x_feat[tr_idx], y[tr_idx], algorithm=algorithm, task_type=task_type, seed=seed
            )
            oof_true.extend(y[te_idx].tolist())
            oof_participants.extend([str(v) for v in part_series[te_idx]])
            oof_recordings.extend([str(v) for v in rec_series[te_idx]])
            oof_epochs.extend([int(v) for v in epoch_series[te_idx]])
            if is_regression:
                preds = np.asarray(pipe.predict(x_feat[te_idx]), dtype=np.float64).reshape(-1)
                oof_preds_reg.extend(preds.tolist())
                fold_mae = float(mean_absolute_error(y[te_idx], preds))
                fold_history.append({"fold": f_idx + 1, "val_mae": round(fold_mae, 4)})
            else:
                probs = pipe.predict_proba(x_feat[te_idx])
                oof_probs.append(probs)
                pred_labels = np.array([classes[i] for i in np.argmax(probs, axis=1)], dtype=np.int64)
                fold_f1 = float(f1_score(y[te_idx], pred_labels, average="macro", zero_division=0))
                fold_history.append({"fold": f_idx + 1, "val_f1": round(fold_f1, 4)})

        emit(total_folds, f"{algorithm} · Fitting final reference model")
        final_model = fit_fold_classical_pipeline(
            x_feat, y, algorithm=algorithm, task_type=task_type, seed=seed
        )
        ref_sample = x_feat[: min(4, len(x_feat))].astype(np.float32)
        t_inf0 = time.perf_counter()
        ref_raw = (
            final_model.predict(ref_sample).reshape(-1, 1)
            if is_regression
            else final_model.predict_proba(ref_sample)
        )
        ref_outputs = np.asarray(ref_raw, dtype=np.float32)
        inference_latency_ms = round(((time.perf_counter() - t_inf0) * 1000.0) / max(1, len(ref_sample)), 3)

        model_artifact_path = out_dir / "classical_model.pkl"
        with model_artifact_path.open("wb") as fh:
            pickle.dump(final_model, fh)

        scaler = final_model.named_steps["scaler"]
        scaler_info: dict[str, Any] = {
            "type": "standard_feature",
            "mean": [round(float(v), 6) for v in scaler.mean_],
            "scale": [round(float(v), 6) for v in scaler.scale_],
        }
        input_shape = [1, len(feat_cols)]
    elif track == "deep_learning":
        if is_regression:
            raise ValueError(
                "Track B EEGNet currently targets binary/multiclass classification; choose ridge, svr_rbf, or random_forest_reg for continuous targets."
            )
        use_cuda = bool(prefer_cuda and torch.cuda.is_available())
        device = torch.device("cuda" if use_cuda else "cpu")
        device_str = str(device)
        patience = min(5, max(2, max_epochs // 3))

        for f_idx, fold in enumerate(folds):
            emit(f_idx, f"EEGNet · Fold {f_idx + 1}/{total_folds} ({device_str})")
            tr_idx = fold["train_indices"]
            te_idx = fold["test_indices"]
            fold_model, mean, std, curves, val_detail = _train_torch_fold(
                x_tensor[tr_idx],
                y[tr_idx],
                len(classes),
                seed,
                max_epochs,
                device,
                train_subjects=part_series[tr_idx],
                patience=patience,
            )
            all_epoch_curves.append(curves)
            fold_val_details.append({"fold": f_idx + 1, **val_detail})
            with torch.no_grad():
                xt = torch.from_numpy(((x_tensor[te_idx] - mean) / std).astype(np.float32)).to(device)
                probs = torch.softmax(fold_model(xt), dim=-1).cpu().numpy()
            oof_true.extend(y[te_idx].tolist())
            oof_probs.append(probs)
            oof_participants.extend([str(v) for v in part_series[te_idx]])
            oof_recordings.extend([str(v) for v in rec_series[te_idx]])
            oof_epochs.extend([int(v) for v in epoch_series[te_idx]])
            pred_labels = np.array([classes[i] for i in np.argmax(probs, axis=1)], dtype=np.int64)
            fold_f1 = float(f1_score(y[te_idx], pred_labels, average="macro", zero_division=0))
            fold_history.append(
                {
                    "fold": f_idx + 1,
                    "val_f1": round(fold_f1, 4),
                    "train_loss": curves[-1]["train_loss"] if curves else 0.0,
                    "val_loss": val_detail["best_val_loss"],
                }
            )

        emit(total_folds, "EEGNet · Fitting final reference checkpoint")
        final_dl, mean_all, std_all, _curves, _detail = _train_torch_fold(
            x_tensor, y, len(classes), seed, max_epochs, device, train_subjects=part_series, patience=patience
        )
        final_dl_cpu = final_dl.cpu().eval()
        ref_sample = ((x_tensor[: min(4, len(x_tensor))] - mean_all) / std_all).astype(np.float32)
        t_inf0 = time.perf_counter()
        with torch.no_grad():
            ref_logits = final_dl_cpu(torch.from_numpy(ref_sample)).numpy().astype(np.float32)
            ref_outputs = ref_logits  # verify raw logit parity directly
        inference_latency_ms = round(((time.perf_counter() - t_inf0) * 1000.0) / max(1, len(ref_sample)), 3)

        model_artifact_path = out_dir / "eegnet_weights.pt"
        torch.save(final_dl_cpu.state_dict(), model_artifact_path)
        scaler_info = {"type": "global_tensor_zscore", "mean": mean_all, "std": std_all}
        input_shape = [1, int(x_tensor.shape[1]), int(x_tensor.shape[2])]
    else:
        raise ValueError(f"Unknown training track '{track}'.")

    if is_regression:
        y_true_arr = np.asarray(oof_true, dtype=np.float64)
        y_pred_arr = np.asarray(oof_preds_reg, dtype=np.float64)
        loso_metrics = _compute_regression_metrics(y_true_arr, y_pred_arr)
        dummy_preds_reg: list[float] = []
        for fold in folds:
            tr_idx = fold["train_indices"]
            te_idx = fold["test_indices"]
            dummy = DummyRegressor(strategy="mean")
            dummy.fit(np.zeros((len(tr_idx), 1)), y[tr_idx])
            dummy_preds_reg.extend(dummy.predict(np.zeros((len(te_idx), 1))).tolist())
        dummy_metrics = _compute_regression_metrics(y_true_arr, np.asarray(dummy_preds_reg, dtype=np.float64))
        dummy_metrics["strategy"] = "dummy_mean"
        loso_metrics.update(
            {
                "task_type": task_type,
                "target": manifest.get("target", "continuous_target"),
                "n_folds": len(folds),
                "confusion_matrix": [],
                "class_labels": [],
                "per_class": {},
                "baseline_metrics": dummy_metrics,
                "participant_metrics": _compute_participant_regression_metrics(
                    oof_participants, y_true_arr, y_pred_arr
                ),
            }
        )
        oof_rows = [
            {
                "recording_id": rec_id,
                "participant_id": pid,
                "epoch_index": ep_idx,
                "status": "PREDICTED",
                "y_true": float(yt),
                "predicted_value": round(float(yp), 5),
                "predicted_label": f"{float(yp):.4f}",
            }
            for rec_id, pid, ep_idx, yt, yp in zip(
                oof_recordings, oof_participants, oof_epochs, oof_true, oof_preds_reg, strict=True
            )
        ]
    else:
        y_true_arr = np.asarray(oof_true, dtype=np.int64)
        y_probs_arr = np.vstack(oof_probs)
        loso_metrics = _compute_classification_metrics(y_true_arr, y_probs_arr, classes, label_map)
        dummy_probs_list: list[np.ndarray] = []
        for fold in folds:
            tr_idx = fold["train_indices"]
            te_idx = fold["test_indices"]
            dummy_clf = DummyClassifier(strategy="most_frequent")
            dummy_clf.fit(np.zeros((len(tr_idx), 1)), y[tr_idx])
            d_raw = dummy_clf.predict_proba(np.zeros((len(te_idx), 1)))
            aligned = np.zeros((len(te_idx), len(classes)), dtype=np.float64)
            for col_i, cls_val in enumerate(dummy_clf.classes_):
                if int(cls_val) in classes:
                    aligned[:, classes.index(int(cls_val))] = d_raw[:, col_i]
            dummy_probs_list.append(aligned)
        dummy_cls_metrics = _compute_classification_metrics(y_true_arr, np.vstack(dummy_probs_list), classes, label_map)
        loso_metrics.update(
            {
                "task_type": task_type,
                "target": manifest.get("target", "participant_classification"),
                "n_folds": len(folds),
                "baseline_metrics": {
                    "strategy": "dummy_most_frequent",
                    "accuracy": dummy_cls_metrics["accuracy"],
                    "balanced_accuracy": dummy_cls_metrics["balanced_accuracy"],
                    "macro_f1": dummy_cls_metrics["macro_f1"],
                },
                "participant_metrics": _compute_participant_classification_metrics(
                    oof_participants, y_true_arr, y_probs_arr, classes, label_map
                ),
            }
        )
        oof_rows = []
        for rec_id, pid, ep_idx, yt, prob_vec in zip(
            oof_recordings, oof_participants, oof_epochs, oof_true, y_probs_arr, strict=True
        ):
            p_cls = classes[int(np.argmax(prob_vec))]
            oof_rows.append(
                {
                    "recording_id": rec_id,
                    "participant_id": pid,
                    "epoch_index": ep_idx,
                    "status": "PREDICTED",
                    "y_true": int(yt),
                    "y_pred": int(p_cls),
                    "predicted_label": label_map.get(str(p_cls), str(p_cls)),
                    "probabilities": {
                        label_map.get(str(c), str(c)): round(float(p), 5)
                        for c, p in zip(classes, prob_vec, strict=True)
                    },
                }
            )

    if all_epoch_curves:
        max_len = max(len(curve) for curve in all_epoch_curves)
        agg_curve: list[dict[str, float]] = []
        for idx in range(max_len):
            pts = [curve[idx] for curve in all_epoch_curves if idx < len(curve)]
            agg_curve.append(
                {
                    "epoch": idx + 1,
                    "train_loss": round(float(np.mean([p["train_loss"] for p in pts])), 5),
                    "val_loss": round(float(np.mean([p["val_loss"] for p in pts])), 5),
                    "val_metric": round(float(np.mean([p["val_metric"] for p in pts])), 4),
                }
            )
        loso_metrics["training_history"] = agg_curve
        loso_metrics["fold_validation_details"] = fold_val_details

    n_unique_participants = len(set(oof_participants))
    n_eval_predictions = len(oof_true)
    class_dist = (
        {label_map.get(str(c), str(c)): int(np.sum(y == c)) for c in classes}
        if not is_regression
        else {}
    )
    loso_metrics["evaluation_scope"] = {
        "n_participants": n_unique_participants,
        "n_epochs": int(len(df)),
        "n_predictions": n_eval_predictions,
        "aggregation_method": "pooled_held_out_epochs",
        "participant_aggregation": "mean_prediction_per_participant" if is_regression else "mean_probability_per_participant",
        "class_distribution": class_dist,
        "feasibility_only": n_unique_participants <= 10,
        "feasibility_note": (
            f"Feasibility-only sample (N={n_unique_participants} participants, {n_eval_predictions} held-out epochs): results have wide variance and are not generalizable."
            if n_unique_participants <= 10
            else f"Participant-disjoint held-out evaluation across N={n_unique_participants} participants ({n_eval_predictions} held-out epochs)."
        ),
    }
    loso_metrics["fold_imputation_leakage_free"] = track == "classical_ml"
    loso_metrics["history"] = fold_history
    loso_metrics["inference_latency_ms"] = inference_latency_ms
    loso_metrics["split_strategy"] = manifest["split_strategy"]
    loso_metrics["dataset_sha256"] = manifest["dataset_sha256"]

    oof_path = out_dir / "oof_predictions.json"
    oof_path.write_text(json.dumps(oof_rows, indent=2), encoding="utf-8")
    np.save(out_dir / "ref_sample.npy", ref_sample)
    np.save(out_dir / "ref_outputs.npy", ref_outputs)

    train_meta = {
        "training_dir": str(out_dir),
        "track": track,
        "algorithm": algorithm,
        "task_type": task_type,
        "seed": seed,
        "device": device_str,
        "classes": classes,
        "label_map": label_map,
        "target": manifest.get("target", "participant_classification"),
        "preprocessing": manifest.get("preprocessing", []),
        "channel_order": manifest["channel_order"],
        "sfreq_hz": manifest["sfreq_hz"],
        "epoch_samples": int(x_tensor.shape[2]),
        "input_shape": input_shape,
        "feature_columns": feat_cols,
        "scaler": scaler_info,
        "loso_metrics": loso_metrics,
        "model_artifact_path": str(model_artifact_path),
        "ref_sample_path": str(out_dir / "ref_sample.npy"),
        "oof_predictions_path": str(oof_path),
    }
    (out_dir / "training_meta.json").write_text(json.dumps(train_meta, indent=2), encoding="utf-8")
    emit(total_folds + 1, "Reference model and held-out fold metrics saved")
    return train_meta
