"""ONNX export (dynamo=True / skl2onnx) and INV-05/INV-06 numerical parity verification."""

from __future__ import annotations

import json
import pickle
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import onnx
import onnxruntime as ort
import torch
from skl2onnx import convert_sklearn
from skl2onnx.common.data_types import FloatTensorType

from .constants import PIPELINE_VERSION, RESEARCH_DISCLAIMER
from .importer import compute_sha256
from .trainer import CleanEEGNet


class ParityCheckError(RuntimeError):
    """Raised when exported ONNX outputs diverge beyond tolerance from Python reference."""


def export_model_and_verify_parity(
    training_dir: Path,
    parity_tolerance: float = 1e-5,
) -> dict[str, Any]:
    """Export trained model to model.onnx + pipeline_manifest.json and verify CPU ORT parity."""
    tr_dir = Path(training_dir)
    meta = json.loads((tr_dir / "training_meta.json").read_text(encoding="utf-8"))
    ref_sample = np.load(tr_dir / "ref_sample.npy").astype(np.float32)
    ref_outputs = np.load(tr_dir / "ref_outputs.npy").astype(np.float32)

    bundle_dir = tr_dir / "onnx_bundle"
    bundle_dir.mkdir(parents=True, exist_ok=True)
    onnx_path = bundle_dir / "model.onnx"

    if meta["track"] == "classical_ml":
        with Path(meta["model_artifact_path"]).open("rb") as fh:
            pipe = pickle.load(fh)
        n_features = int(ref_sample.shape[1])
        is_regression = meta.get("task_type") == "regression"
        if is_regression:
            onnx_model = convert_sklearn(
                pipe,
                initial_types=[("float_input", FloatTensorType([None, n_features]))],
                target_opset=18,
            )
            ort_output_index = 0
        else:
            clf = pipe.named_steps["clf"]
            onnx_model = convert_sklearn(
                pipe,
                initial_types=[("float_input", FloatTensorType([None, n_features]))],
                options={type(clf): {"zipmap": False}},
                target_opset=18,
            )
            ort_output_index = 1  # probabilities tensor
        onnx_path.write_bytes(onnx_model.SerializeToString())
    else:
        n_ch = len(meta["channel_order"])
        n_samples = int(meta["epoch_samples"])
        n_classes = len(meta["classes"])
        model = CleanEEGNet(n_channels=n_ch, n_samples=n_samples, n_classes=n_classes)
        state = torch.load(meta["model_artifact_path"], map_location="cpu", weights_only=True)
        model.load_state_dict(state)
        model.eval()

        torch.onnx.export(
            model,
            (torch.from_numpy(ref_sample[:1]),),
            str(onnx_path),
            opset_version=18,
            dynamo=True,
            external_data=False,
            input_names=["eeg_epoch"],
            output_names=["logits"],
            dynamic_shapes={"x": {0: torch.export.Dim("batch", min=1, max=256)}},
        )
        ort_output_index = 0

    onnx_proto = onnx.load(str(onnx_path))
    onnx.checker.check_model(onnx_proto)

    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    ort_outs = session.run(None, {input_name: ref_sample})
    ort_values = np.asarray(ort_outs[ort_output_index], dtype=np.float32).reshape(ref_outputs.shape)
    max_abs_diff = float(np.max(np.abs(ref_outputs - ort_values)))

    if parity_tolerance < 0.0 or max_abs_diff > parity_tolerance:
        if onnx_path.exists():
            onnx_path.unlink()
        raise ParityCheckError(
            f"ONNX parity gate FAILED: max_abs_diff={max_abs_diff:.3e} > tolerance={parity_tolerance:.3e}"
        )

    preprocessing = meta.get("preprocessing", [])
    shared = preprocessing[0] if len(preprocessing) == 1 else {}
    passband = shared.get("effective_passband_hz")
    manifest = {
        "model_id": f"{meta['algorithm']}-seed{meta['seed']}",
        "pipeline_version": PIPELINE_VERSION,
        "created_at": datetime.now(UTC).isoformat(),
        "track": meta["track"],
        "algorithm": meta["algorithm"],
        "task_type": meta.get("task_type", "binary"),
        "input_shape": meta["input_shape"],
        "channel_order": meta["channel_order"],
        "sfreq_hz": meta["sfreq_hz"],
        "epoch_samples": meta["epoch_samples"],
        "model_sha256": compute_sha256(onnx_path),
        "feature_columns": meta["feature_columns"],
        "training_dataset_sha256": meta["loso_metrics"]["dataset_sha256"],
        "filters": {"l_freq": passband[0], "h_freq": passband[1], "notch_hz": shared.get("notch_applied_hz")}
        if passband else None,
        "reref_method": shared.get("reference_applied"),
        "training_preprocessing": preprocessing,
        "scaler": meta["scaler"],
        "label_map": meta["label_map"],
        "target": meta.get("target", "participant_classification"),
        "qc_thresholds": {"min_std_uv": 0.1, "max_abs_uv": 500.0, "max_nan_count": 0},
        "abstain_rule": {
            "reject_on_channel_mismatch": True,
            "reject_on_qc_fail": True,
            "min_confidence": 0.0,
        },
        "parity_max_diff": max_abs_diff,
        "disclaimer": RESEARCH_DISCLAIMER,
    }
    manifest_path = bundle_dir / "pipeline_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    return {
        "bundle_dir": str(bundle_dir),
        "onnx_path": str(onnx_path),
        "pipeline_manifest_path": str(manifest_path),
        "parity_passed": True,
        "max_abs_diff": max_abs_diff,
        "tolerance": parity_tolerance,
    }
