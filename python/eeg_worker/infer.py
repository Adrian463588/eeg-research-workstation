"""Offline CPU ONNX Runtime inference with QC/channel mismatch ABSTAIN guardrails."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime as ort

from .constants import RESEARCH_DISCLAIMER


def _abstain(reason: str) -> dict[str, Any]:
    return {
        "status": "ABSTAIN",
        "predicted_label": None,
        "abstain_reason": reason,
        "probabilities": {},
        "disclaimer": RESEARCH_DISCLAIMER,
    }


def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=-1, keepdims=True)
    exp_x = np.exp(shifted)
    return exp_x / np.sum(exp_x, axis=-1, keepdims=True)


def run_onnx_inference(
    bundle_dir: Path,
    epoch_data: np.ndarray,
    channel_names: list[str],
    *,
    training_reference: bool = False,
) -> dict[str, Any]:
    """Execute verified ONNX CPU inference or abstain cleanly on QC/channel violations."""
    bdir = Path(bundle_dir)
    manifest = json.loads((bdir / "pipeline_manifest.json").read_text(encoding="utf-8"))
    onnx_path = bdir / "model.onnx"

    if list(channel_names) != list(manifest["channel_order"]):
        return _abstain(
            f"Channel order mismatch: received {channel_names}, expected {manifest['channel_order']}."
        )

    arr = np.asarray(epoch_data, dtype=np.float32)
    if np.isnan(arr).any() or np.isinf(arr).any():
        return _abstain("Signal QC failed: NaN or Inf values detected in input tensor.")

    deep_learning = manifest["track"] == "deep_learning"
    scaler = manifest["scaler"]
    mean = float(scaler["mean"]) if deep_learning else 0.0
    std = (float(scaler["std"]) or 1.0) if deep_learning else 1.0
    qc = manifest["qc_thresholds"]
    if arr.ndim == 3:
        if arr.shape[1] != len(manifest["channel_order"]):
            return _abstain("Channel dimension mismatch against manifest.")
        signal_uv = arr * std + mean if deep_learning and training_reference else arr
        ch_stds = np.std(signal_uv[0], axis=-1)
        if np.all(ch_stds < float(qc["min_std_uv"])):
            return _abstain("Signal QC failed: flatline signal below minimum variance threshold.")
        if float(np.max(np.abs(signal_uv))) > float(qc["max_abs_uv"]):
            return _abstain("Signal QC failed: amplitude exceeds clipping threshold.")

    if deep_learning and not training_reference:
        model_input = ((arr - mean) / std).astype(np.float32)
    else:
        model_input = arr.astype(np.float32)

    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    outputs = session.run(None, {input_name: model_input})

    if manifest.get("task_type") == "regression":
        pred_val = float(np.asarray(outputs[0], dtype=np.float32).reshape(-1)[0])
        if not np.isfinite(pred_val):
            return _abstain("Signal QC failed: non-finite ONNX regression prediction.")
        return {
            "status": "PREDICTED",
            "predicted_value": round(pred_val, 5),
            "predicted_label": f"{pred_val:.4f}",
            "abstain_reason": "",
            "probabilities": {},
            "disclaimer": RESEARCH_DISCLAIMER,
        }

    if deep_learning:
        probs = _softmax(np.asarray(outputs[0], dtype=np.float32))[0]
    else:
        probs = np.asarray(outputs[1], dtype=np.float32)[0]

    label_map: dict[str, str] = manifest["label_map"]
    pred_idx = int(np.argmax(probs))
    prob_dict = {label_map.get(str(i), str(i)): round(float(p), 5) for i, p in enumerate(probs)}

    return {
        "status": "PREDICTED",
        "predicted_label": label_map.get(str(pred_idx), str(pred_idx)),
        "abstain_reason": "",
        "probabilities": prob_dict,
        "disclaimer": RESEARCH_DISCLAIMER,
    }
