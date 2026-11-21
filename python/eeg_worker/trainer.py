"""Dual-track CPU/optional-CUDA model trainer: Classical ML & Clean-Room EEGNet."""

from __future__ import annotations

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
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, confusion_matrix, f1_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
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


def _compute_loso_metrics(y_true: np.ndarray, y_probs: np.ndarray, labels: list[int]) -> dict[str, Any]:
    y_pred = np.argmax(y_probs, axis=1)
    cm = confusion_matrix(y_true, y_pred, labels=labels)
    macro_f1 = float(f1_score(y_true, y_pred, average="macro", zero_division=0))
    bal_acc = float(balanced_accuracy_score(y_true, y_pred))

    per_class: dict[str, dict[str, float]] = {}
    total = float(np.sum(cm))
    for i, lbl in enumerate(labels):
        tp = float(cm[i, i])
        fn = float(np.sum(cm[i, :]) - tp)
        fp = float(np.sum(cm[:, i]) - tp)
        tn = float(total - tp - fn - fp)
        sens = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        spec = tn / (tn + fp) if (tn + fp) > 0 else 0.0
        per_class[str(lbl)] = {"sensitivity": round(sens, 4), "specificity": round(spec, 4)}

    return {
        "macro_f1": round(macro_f1, 4),
        "balanced_accuracy": round(bal_acc, 4),
        "ece": _compute_ece(y_true, y_probs),
        "confusion_matrix": cm.tolist(),
        "per_class": per_class,
    }


def _make_classical_estimator(algorithm: str, seed: int) -> Pipeline:
    estimators = {
        "svm_rbf": SVC(kernel="rbf", probability=True, class_weight="balanced", random_state=seed),
        "random_forest": RandomForestClassifier(n_estimators=100, class_weight="balanced", random_state=seed),
        "lda": LinearDiscriminantAnalysis(),
        "logreg": LogisticRegression(max_iter=500, class_weight="balanced", random_state=seed),
    }
    if algorithm not in estimators:
        raise ValueError(f"Unsupported classical ML algorithm '{algorithm}'.")
    return Pipeline([("scaler", StandardScaler()), ("clf", estimators[algorithm])])


def _train_torch_fold(
    x_train: np.ndarray,
    y_train: np.ndarray,
    n_classes: int,
    seed: int,
    max_epochs: int,
    device: torch.device,
) -> tuple[CleanEEGNet, float, float, list[float]]:
    torch.manual_seed(seed)
    mean = float(np.mean(x_train))
    std = float(np.std(x_train)) or 1.0
    x_norm = ((x_train - mean) / std).astype(np.float32)

    model = CleanEEGNet(n_channels=x_train.shape[1], n_samples=x_train.shape[2], n_classes=n_classes).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=1e-4)
    criterion = nn.CrossEntropyLoss()

    ds = TensorDataset(torch.from_numpy(x_norm), torch.from_numpy(y_train.astype(np.int64)))
    loader = DataLoader(ds, batch_size=min(32, len(ds)), shuffle=True)

    epoch_losses: list[float] = []
    model.train()
    for _epoch in range(max_epochs):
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
        epoch_losses.append(round(total_loss / max(1, batches), 5))
    model.eval()
    return model, mean, std, epoch_losses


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
    x_feat = np.nan_to_num(df[feat_cols].to_numpy(dtype=np.float32), nan=0.0)
    x_tensor = np.load(tensor_path, mmap_mode="r")
    if x_tensor.ndim != 3 or x_tensor.shape[0] != len(df) or list(x_tensor.shape) != manifest["tensor_shape"]:
        raise LeakageGuardError("Dataset tensor shape does not match verified feature rows.")
    y = df["label"].to_numpy(dtype=np.int64)
    classes = sorted(set(y.tolist()))

    oof_true: list[int] = []
    oof_probs: list[np.ndarray] = []
    fold_history: list[dict[str, Any]] = []
    folds = list(manifest["folds"])
    for index, fold in enumerate(folds, 1):
        validate_training_classes(y, fold["train_indices"], index)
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
            pipe = _make_classical_estimator(algorithm, seed)
            pipe.fit(x_feat[tr_idx], y[tr_idx])
            probs = pipe.predict_proba(x_feat[te_idx])
            oof_true.extend(y[te_idx].tolist())
            oof_probs.append(probs)
            fold_f1 = float(f1_score(y[te_idx], np.argmax(probs, axis=1), average="macro", zero_division=0))
            fold_history.append({"fold": f_idx + 1, "val_f1": round(fold_f1, 4)})

        emit(total_folds, f"{algorithm} · Fitting final reference model")
        final_model = _make_classical_estimator(algorithm, seed)
        final_model.fit(x_feat, y)
        ref_sample = x_feat[: min(4, len(x_feat))].astype(np.float32)
        t_inf0 = time.perf_counter()
        ref_probs = final_model.predict_proba(ref_sample).astype(np.float32)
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
        use_cuda = bool(prefer_cuda and torch.cuda.is_available())
        device = torch.device("cuda" if use_cuda else "cpu")
        device_str = str(device)

        for f_idx, fold in enumerate(folds):
            emit(f_idx, f"EEGNet · Fold {f_idx + 1}/{total_folds} ({device_str})")
            tr_idx = fold["train_indices"]
            te_idx = fold["test_indices"]
            fold_model, mean, std, losses = _train_torch_fold(
                x_tensor[tr_idx], y[tr_idx], len(classes), seed, max_epochs, device
            )
            with torch.no_grad():
                xt = torch.from_numpy(((x_tensor[te_idx] - mean) / std).astype(np.float32)).to(device)
                probs = torch.softmax(fold_model(xt), dim=-1).cpu().numpy()
            oof_true.extend(y[te_idx].tolist())
            oof_probs.append(probs)
            fold_f1 = float(f1_score(y[te_idx], np.argmax(probs, axis=1), average="macro", zero_division=0))
            fold_history.append(
                {"fold": f_idx + 1, "val_f1": round(fold_f1, 4), "train_loss": losses[-1] if losses else 0.0}
            )

        emit(total_folds, "EEGNet · Fitting final reference checkpoint")
        final_dl, mean_all, std_all, _losses = _train_torch_fold(x_tensor, y, len(classes), seed, max_epochs, device)
        final_dl_cpu = final_dl.cpu().eval()
        ref_sample = ((x_tensor[: min(4, len(x_tensor))] - mean_all) / std_all).astype(np.float32)
        t_inf0 = time.perf_counter()
        with torch.no_grad():
            ref_logits = final_dl_cpu(torch.from_numpy(ref_sample)).numpy().astype(np.float32)
            ref_probs = ref_logits  # verify raw logit parity directly
        inference_latency_ms = round(((time.perf_counter() - t_inf0) * 1000.0) / max(1, len(ref_sample)), 3)

        model_artifact_path = out_dir / "eegnet_weights.pt"
        torch.save(final_dl_cpu.state_dict(), model_artifact_path)
        scaler_info = {"type": "global_tensor_zscore", "mean": mean_all, "std": std_all}
        input_shape = [1, int(x_tensor.shape[1]), int(x_tensor.shape[2])]
    else:
        raise ValueError(f"Unknown training track '{track}'.")

    loso_metrics = _compute_loso_metrics(np.array(oof_true), np.vstack(oof_probs), classes)
    loso_metrics["history"] = fold_history
    loso_metrics["inference_latency_ms"] = inference_latency_ms
    loso_metrics["split_strategy"] = manifest["split_strategy"]
    loso_metrics["dataset_sha256"] = manifest["dataset_sha256"]
    np.save(out_dir / "ref_sample.npy", ref_sample)
    np.save(out_dir / "ref_outputs.npy", ref_probs)

    train_meta = {
        "training_dir": str(out_dir),
        "track": track,
        "algorithm": algorithm,
        "seed": seed,
        "device": device_str,
        "classes": classes,
        "label_map": manifest.get("label_map", {str(c): f"class_{c}" for c in classes}),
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
    }
    (out_dir / "training_meta.json").write_text(json.dumps(train_meta, indent=2), encoding="utf-8")
    emit(total_folds + 1, "Reference model and held-out fold metrics saved")
    return train_meta
