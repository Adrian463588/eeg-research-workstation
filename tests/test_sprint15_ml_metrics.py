"""Sprint 15 WP4 tests: leakage-free fold pipelines, full classification/regression metrics, EEGNet early stopping & ONNX parity."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from eeg_worker.dataset import build_dataset_snapshot
from eeg_worker.features import extract_features_to_parquet
from eeg_worker.infer import run_onnx_inference
from eeg_worker.onnx_export import export_model_and_verify_parity
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.trainer import fit_fold_classical_pipeline, train_model


def _make_cohort(
    tmp_path: Path,
    *,
    task_type: str = "binary",
    n_subjects: int = 6,
    add_outlier_sub0: bool = False,
) -> dict[str, object]:
    from conftest import make_synthetic_raw

    tmp_path.mkdir(parents=True, exist_ok=True)
    records = []
    for idx in range(n_subjects):
        sub_id = f"sub-{idx + 1:03d}"
        if task_type == "binary":
            label: int | float = idx % 2
            stress = bool(label == 1)
        elif task_type == "multiclass":
            label = idx % 3
            stress = label > 0
        else:
            label = round(10.0 + idx * 4.5, 2)
            stress = idx >= n_subjects // 2

        raw = make_synthetic_raw(duration_s=8.0, seed=400 + idx, stress_mode=stress)
        if add_outlier_sub0 and idx == 0:
            # Massive amplitude shift strictly on held-out sub-001
            raw._data = raw._data * 10.0
        raw_path = tmp_path / f"{sub_id}_raw.fif"
        raw.save(raw_path, overwrite=True, verbose=False)
        prep = preprocess_recording(
            canonical_raw_path=raw_path,
            output_dir=tmp_path / f"prep_{sub_id}",
            recording_id=f"rec-{sub_id}",
            config={"epoch_duration_s": 2.0, "epoch_overlap": 0.5},
        )
        pq_path = tmp_path / f"{sub_id}.parquet"
        extract_features_to_parquet(
            epochs_npz_or_fif=Path(prep["epochs_fif_path"]),
            output_parquet_path=pq_path,
            recording_id=f"rec-{sub_id}",
            participant_id=sub_id,
            label=None if task_type == "regression" else int(label),
            protocol_stage="task",
        )
        records.append(
            {
                "participant_id": sub_id,
                "session_id": "ses-01",
                "recording_id": f"rec-{sub_id}",
                "label": label,
                "parquet_path": str(pq_path),
                "epochs_npy_path": prep["epochs_npy_path"],
            }
        )
    return build_dataset_snapshot(
        records=records,
        output_dir=tmp_path / f"ds_{task_type}",
        split_strategy="loso",
        group_before_windowing=True,
        task_type=task_type,
        target_name=f"target_{task_type}",
    )


def test_fold_pipeline_imputes_and_scales_without_test_fold_leakage() -> None:
    rng = np.random.default_rng(7)
    x_train = rng.normal(loc=10.0, scale=2.0, size=(12, 3)).astype(np.float32)
    x_train[0, 1] = np.nan
    x_train[3, 1] = np.nan
    y_train = np.array([0, 1] * 6, dtype=np.int64)

    # Corrupt test fold with huge values that must never touch train imputer or scaler
    x_test = np.array([[1e6, np.nan, -1e6], [1e6, 5e5, -1e6]], dtype=np.float32)

    pipe = fit_fold_classical_pipeline(
        x_train,
        y_train,
        algorithm="logreg",
        task_type="binary",
        seed=42,
    )
    assert "imputer" in pipe.named_steps
    assert "scaler" in pipe.named_steps
    assert abs(float(pipe.named_steps["imputer"].statistics_[1]) - float(np.nanmedian(x_train[:, 1]))) < 1e-4
    assert abs(float(pipe.named_steps["scaler"].mean_[0]) - float(np.mean(x_train[:, 0]))) < 1e-4
    assert np.isfinite(pipe.predict_proba(x_test)).all()


@pytest.mark.cpu_only
def test_classification_full_metrics_multiclass_confusion_matrix_and_participant_aggregation(
    tmp_path: Path,
) -> None:
    snap_bin = _make_cohort(tmp_path / "bin", task_type="binary", n_subjects=6)
    res_bin = train_model(
        dataset_manifest_path=Path(str(snap_bin["manifest_path"])),
        output_dir=tmp_path / "bin_logreg",
        track="classical_ml",
        algorithm="logreg",
        seed=42,
    )
    metrics_bin = res_bin["loso_metrics"]
    for key in (
        "accuracy",
        "balanced_accuracy",
        "precision_macro",
        "recall_macro",
        "macro_f1",
        "roc_auc",
        "brier_score",
        "ece",
        "confusion_matrix",
        "class_labels",
        "per_class",
        "participant_metrics",
        "fold_imputation_leakage_free",
    ):
        assert key in metrics_bin
    assert metrics_bin["fold_imputation_leakage_free"] is True
    assert metrics_bin["participant_metrics"]["n_participants"] == 6
    assert "balanced_accuracy" in metrics_bin["participant_metrics"]
    assert Path(res_bin["oof_predictions_path"]).exists()

    snap_mc = _make_cohort(tmp_path / "mc", task_type="multiclass", n_subjects=6)
    res_mc = train_model(
        dataset_manifest_path=Path(str(snap_mc["manifest_path"])),
        output_dir=tmp_path / "mc_rf",
        track="classical_ml",
        algorithm="random_forest",
        seed=42,
    )
    metrics_mc = res_mc["loso_metrics"]
    assert metrics_mc["task_type"] == "multiclass"
    assert len(metrics_mc["confusion_matrix"]) == 3
    assert all(len(row) == 3 for row in metrics_mc["confusion_matrix"])
    assert len(metrics_mc["class_labels"]) == 3
    assert len(metrics_mc["per_class"]) == 3


@pytest.mark.cpu_only
def test_regression_training_metrics_and_onnx_parity(tmp_path: Path) -> None:
    snap_reg = _make_cohort(tmp_path / "reg", task_type="regression", n_subjects=6)
    res_reg = train_model(
        dataset_manifest_path=Path(str(snap_reg["manifest_path"])),
        output_dir=tmp_path / "reg_ridge",
        track="classical_ml",
        algorithm="ridge",
        seed=42,
    )
    m = res_reg["loso_metrics"]
    assert m["task_type"] == "regression"
    for key in ("mae", "rmse", "r2", "pearson_r", "participant_metrics"):
        assert key in m
    assert m["mae"] >= 0.0
    assert m["rmse"] >= 0.0
    assert m["participant_metrics"]["n_participants"] == 6
    assert "mae" in m["participant_metrics"]

    onnx_res = export_model_and_verify_parity(tmp_path / "reg_ridge", parity_tolerance=1e-5)
    assert onnx_res["parity_passed"] is True
    assert onnx_res["max_abs_diff"] <= 1e-5

    ref_sample = np.load(tmp_path / "reg_ridge" / "ref_sample.npy").astype(np.float32)
    bundle_manifest = json.loads(Path(onnx_res["pipeline_manifest_path"]).read_text(encoding="utf-8"))
    pred = run_onnx_inference(
        bundle_dir=Path(onnx_res["bundle_dir"]),
        epoch_data=ref_sample[:1],
        channel_names=bundle_manifest["channel_order"],
        training_reference=True,
    )
    assert pred["status"] == "PREDICTED"
    assert "predicted_value" in pred and np.isfinite(float(pred["predicted_value"]))


@pytest.mark.cpu_only
def test_eegnet_internal_validation_early_stopping_and_curves(tmp_path: Path) -> None:
    snap = _make_cohort(tmp_path / "dl", task_type="binary", n_subjects=6)
    res_dl = train_model(
        dataset_manifest_path=Path(str(snap["manifest_path"])),
        output_dir=tmp_path / "dl_eegnet",
        track="deep_learning",
        algorithm="eegnet",
        seed=42,
        max_epochs=6,
    )
    m = res_dl["loso_metrics"]
    assert "training_history" in m and len(m["training_history"]) >= 1
    first_ep = m["training_history"][0]
    for field in ("epoch", "train_loss", "val_loss", "val_metric"):
        assert field in first_ep
    assert "fold_validation_details" in m
    assert len(m["fold_validation_details"]) == 6
    for fd in m["fold_validation_details"]:
        assert set(fd["train_subjects"]).isdisjoint(set(fd["val_subjects"]))
        assert fd["early_stopped_epoch"] >= 1

    onnx_res = export_model_and_verify_parity(tmp_path / "dl_eegnet", parity_tolerance=1e-5)
    assert onnx_res["parity_passed"] is True
