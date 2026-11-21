"""FR-06, FR-07, INV-05..INV-08: Offline CPU ML/EEGNet training, ONNX export/parity & ABSTAIN."""

from __future__ import annotations

import json
import os
from pathlib import Path
from types import SimpleNamespace

import mne
import numpy as np
import pytest
from conftest import make_synthetic_raw
from eeg_worker.dataset import build_dataset_snapshot
from eeg_worker.external_validation import predict_external
from eeg_worker.features import extract_features_to_parquet
from eeg_worker.importer import compute_sha256
from eeg_worker.infer import run_onnx_inference
from eeg_worker.onnx_export import ParityCheckError, export_model_and_verify_parity
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.trainer import train_model


def _build_6_subject_dataset(tmp_path: Path) -> dict[str, object]:
    records = []
    for idx in range(6):
        sub_id = f"sub-{idx + 1:03d}"
        stress = idx % 2 == 1
        raw = make_synthetic_raw(duration_s=10.0, seed=300 + idx, stress_mode=stress)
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
            label=1 if stress else 0,
            protocol_stage="stress_task" if stress else "baseline",
        )
        records.append(
            {
                "participant_id": sub_id,
                "session_id": f"ses-{sub_id}",
                "recording_id": f"rec-{sub_id}",
                "label": 1 if stress else 0,
                "parquet_path": str(pq_path),
                "epochs_npy_path": prep["epochs_npy_path"],
            }
        )
    return build_dataset_snapshot(
        records=records,
        output_dir=tmp_path / "dataset_snapshot",
        split_strategy="loso",
        group_before_windowing=True,
    )


def _check_external_prediction(tmp_path, saved):
    model_dir = Path(saved["bundle_dir"])
    model = json.loads((model_dir / "pipeline_manifest.json").read_text())
    external = tmp_path / ("external-" + model["algorithm"])
    external.mkdir()
    epochs = np.random.default_rng(991).normal(0, 12, (2, len(model["channel_order"]), model["epoch_samples"])).astype(np.float32)
    epochs[1] = 0
    np.save(external / "epochs.npy", epochs)
    record = {"recording_id": "R001", "epochs_tensor_path": "epochs.npy", "tensor_shape": list(epochs.shape),
              "preprocessing": model["training_preprocessing"][0], "channel_order": model["channel_order"],
              "sfreq_hz": model["sfreq_hz"], "units": "uV", "sha256": {"epochs.npy": compute_sha256(external / "epochs.npy")}}
    if model["track"] == "classical_ml":
        info = mne.create_info(model["channel_order"], model["sfreq_hz"], "eeg")
        fif = external / "sample-epo.fif"
        mne.EpochsArray(epochs * 1e-6, info, verbose=False).save(fif, verbose=False)
        path = external / "features.parquet"
        features = extract_features_to_parquet(fif, path, "R001", "P001")
        record.update(features_table_path=path.name, feature_columns=features["feature_columns"])
        record["sha256"][path.name] = compute_sha256(path)
    manifest = external / "dataset_manifest.json"
    manifest.write_text(json.dumps({"schema_version": 2, "recordings": [record]}))
    work = SimpleNamespace(root=tmp_path / "work", batch_dir=tmp_path / "batch")
    request = {"model_folder": str(model_dir), "dataset_folder": str(external), "destination": str(tmp_path / "predictions")}
    result = predict_external(work, request)
    assert result["predicted"] == 1 and result["abstained"] == 1
    assert result["status"] == "PREDICTIONS_ONLY"
    report = json.loads((Path(result["path"]) / "manifest.json").read_text(encoding="utf-8"))
    assert report["evaluation_status"].startswith("NOT_ESTIMABLE")
    record["channel_order"] = list(reversed(record["channel_order"]))
    manifest.write_text(json.dumps({"schema_version": 2, "recordings": [record]}))
    result = predict_external(work, request)
    assert result["predicted"] == 0 and result["abstained"] == 1


@pytest.mark.cpu_only
def test_classical_ml_and_eegnet_cpu_onnx_parity_and_abstain(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CUDA_VISIBLE_DEVICES", "")
    os.environ["CUDA_VISIBLE_DEVICES"] = ""
    snapshot = _build_6_subject_dataset(tmp_path)

    # Track A: Classical ML (SVM-RBF / LDA)
    ml_run = train_model(
        dataset_manifest_path=Path(str(snapshot["manifest_path"])),
        output_dir=tmp_path / "models" / "svm",
        track="classical_ml",
        algorithm="svm_rbf",
        seed=42,
    )
    assert ml_run["loso_metrics"]["macro_f1"] >= 0.0
    assert ml_run["loso_metrics"]["balanced_accuracy"] >= 0.0
    assert len(ml_run["loso_metrics"]["confusion_matrix"]) == 2

    ml_onnx = export_model_and_verify_parity(
        training_dir=tmp_path / "models" / "svm",
        parity_tolerance=1e-5,
    )
    assert ml_onnx["parity_passed"] is True
    assert ml_onnx["max_abs_diff"] <= 1e-5
    forest_dir = tmp_path / "models" / "forest"
    manifest_path = Path(snapshot["manifest_path"])
    if manifest_path.drive:
        manifest_path = Path("\\\\?\\" + str(manifest_path))
    train_model(manifest_path, forest_dir, algorithm="random_forest")
    forest_onnx = export_model_and_verify_parity(forest_dir, parity_tolerance=1e-5)
    assert forest_onnx["parity_passed"] is True
    assert forest_onnx["max_abs_diff"] <= 1e-5
    _check_external_prediction(tmp_path, forest_onnx)

    # Track B: Deep Learning EEGNet CPU [batch, ch, samples]
    dl_run = train_model(
        dataset_manifest_path=Path(str(snapshot["manifest_path"])),
        output_dir=tmp_path / "models" / "eegnet",
        track="deep_learning",
        algorithm="eegnet",
        seed=42,
        max_epochs=3,
    )
    assert dl_run["device"] == "cpu"
    dl_onnx = export_model_and_verify_parity(
        training_dir=tmp_path / "models" / "eegnet",
        parity_tolerance=1e-5,
    )
    assert dl_onnx["parity_passed"] is True
    assert dl_onnx["max_abs_diff"] <= 1e-5
    _check_external_prediction(tmp_path, dl_onnx)

    manifest = json.loads(Path(dl_onnx["pipeline_manifest_path"]).read_text(encoding="utf-8"))
    for key in [
        "channel_order",
        "sfreq_hz",
        "epoch_samples",
        "filters",
        "reref_method",
        "scaler",
        "label_map",
        "qc_thresholds",
        "abstain_rule",
        "pipeline_version",
    ]:
        assert key in manifest

    # Normal inference + Research disclaimer
    sample_epoch = np.random.default_rng(9).normal(0.0, 15.0, size=(1, 8, 512)).astype(np.float32)
    pred_ok = run_onnx_inference(
        bundle_dir=tmp_path / "models" / "eegnet" / "onnx_bundle",
        epoch_data=sample_epoch,
        channel_names=manifest["channel_order"],
    )
    assert pred_ok["status"] == "PREDICTED"
    assert "NOT FOR CLINICAL OR MEDICAL DIAGNOSIS" in pred_ok["disclaimer"]

    # ABSTAIN on corrupted flatline epoch
    flat_epoch = np.zeros((1, 8, 512), dtype=np.float32)
    abstain_flat = run_onnx_inference(
        bundle_dir=tmp_path / "models" / "eegnet" / "onnx_bundle",
        epoch_data=flat_epoch,
        channel_names=manifest["channel_order"],
    )
    assert abstain_flat["status"] == "ABSTAIN"
    assert "flatline" in abstain_flat["abstain_reason"].lower()

    # ABSTAIN on channel-order mismatch
    wrong_channels = list(reversed(manifest["channel_order"]))
    abstain_ch = run_onnx_inference(
        bundle_dir=tmp_path / "models" / "eegnet" / "onnx_bundle",
        epoch_data=sample_epoch,
        channel_names=wrong_channels,
    )
    assert abstain_ch["status"] == "ABSTAIN"
    assert "channel" in abstain_ch["abstain_reason"].lower()


def test_parity_failure_blocks_export(tmp_path: Path) -> None:
    snapshot = _build_6_subject_dataset(tmp_path)
    train_model(
        dataset_manifest_path=Path(str(snapshot["manifest_path"])),
        output_dir=tmp_path / "models" / "lda",
        track="classical_ml",
        algorithm="lda",
        seed=42,
    )
    with pytest.raises(ParityCheckError):
        export_model_and_verify_parity(
            training_dir=tmp_path / "models" / "lda",
            parity_tolerance=-1.0,
        )
