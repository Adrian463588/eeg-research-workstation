"""Apply a compatible self-contained CPU ONNX package to local reviewed epochs."""

import csv
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import numpy as np
import onnxruntime as ort
import pandas as pd

from .batch_sources import local_path
from .importer import compute_sha256
from .infer import _softmax
from .research_store import read_json, resolve_below, write_json


def _artifact(folder, recording, key):
    name = recording[key]
    path = resolve_below(folder, name)
    if compute_sha256(path) != recording["sha256"].get(name):
        raise ValueError("External dataset artifact checksum differs.")
    return path


def _inputs(folder, recording, model):
    epochs = np.load(_artifact(folder, recording, "epochs_tensor_path"), mmap_mode="r", allow_pickle=False)
    if (recording.get("preprocessing") != model["training_preprocessing"][0]
            or recording["channel_order"] != model["channel_order"] or recording["sfreq_hz"] != model["sfreq_hz"]
            or recording["units"] != "uV" or epochs.ndim != 3
            or epochs.shape[1:] != (len(model["channel_order"]), model["epoch_samples"])
            or list(epochs.shape) != recording["tensor_shape"]):
        raise ValueError("Sampling, channel order, epoch size or preprocessing differs from the model.")
    if model["track"] == "deep_learning":
        return epochs, epochs
    table = pd.read_parquet(_artifact(folder, recording, "features_table_path"))
    names = recording["feature_columns"]
    wide = table.pivot(index="epoch_index", columns="channel", values=names).sort_index()
    wide.columns = [f"{channel}__{feature}" for feature, channel in wide.columns]
    required = model["feature_columns"]
    if list(wide.index) != list(range(len(epochs))) or not set(required).issubset(wide.columns):
        raise ValueError("External feature schema does not match the model.")
    return epochs, wide[required].fillna(0).to_numpy(dtype=np.float32)


def predict_external(workspace, request, progress=None):
    model_dir = local_path(Path(request["model_folder"])).resolve(strict=True)
    data_dir = local_path(Path(request["dataset_folder"])).resolve(strict=True)
    destination = local_path(Path(request["destination"])).resolve()
    if any(destination.is_relative_to(path) for path in (model_dir, data_dir, workspace.root, workspace.batch_dir)):
        raise ValueError("Select a separate local output folder.")
    manifest_path = resolve_below(model_dir, "pipeline_manifest.json")
    model = read_json(manifest_path)
    if (model.get("track") not in {"classical_ml", "deep_learning"} or not 0 <= model.get("parity_max_diff", 1) <= 1e-5
            or not model.get("model_sha256") or len(model.get("training_preprocessing", [])) != 1):
        raise ValueError("Export a parity-verified model with a single measured preprocessing configuration.")
    dataset_path = resolve_below(data_dir, "dataset_manifest.json")
    dataset = read_json(dataset_path)
    if dataset.get("schema_version") != 2 or not dataset.get("recordings"):
        raise ValueError("Export a current QC-reviewed unlabeled dataset from the evaluation experiment.")
    binary = resolve_below(model_dir, "model.onnx")
    if not 0 < binary.stat().st_size <= 64 * 1024**2:
        raise ValueError("Model is oversized or its SHA-256 does not match the package.")
    # Loading from bytes provides no filesystem base for weights referenced outside the model.
    with binary.open("rb") as stream:
        content = stream.read(64 * 1024**2 + 1)
    if len(content) > 64 * 1024**2 or hashlib.sha256(content).hexdigest() != model["model_sha256"]:
        raise ValueError("Model is oversized or its SHA-256 does not match the package.")
    session = ort.InferenceSession(content, providers=["CPUExecutionProvider"])
    deep = model["track"] == "deep_learning"
    destination.mkdir(parents=True, exist_ok=True)
    final = destination / f"external-predictions-{uuid4().hex[:12]}"
    counts = {"predicted": 0, "abstained": 0}
    with TemporaryDirectory(prefix=".prediction-", dir=destination) as scratch:
        stage = Path(scratch) / "publish"
        stage.mkdir()
        output = stage / "predictions.csv"
        with output.open("w", newline="", encoding="utf-8") as stream:
            writer = csv.writer(stream)
            writer.writerow(["recording", "epoch_index", "status", "label_json", "probabilities_json", "reason"])
            for ordinal, recording in enumerate(dataset["recordings"], 1):
                if progress:
                    progress({"stage": "predict", "completed": ordinal - 1, "total": len(dataset["recordings"]),
                              "message": f"Checking and predicting recording {ordinal}/{len(dataset['recordings'])}"})
                try:
                    epochs, inputs = _inputs(data_dir, recording, model)
                except ValueError as error:
                    writer.writerow([ordinal, "", "ABSTAIN", "", "", str(error)])
                    counts["abstained"] += 1
                    continue
                for start in range(0, len(epochs), 32):
                    batch = np.asarray(epochs[start:start + 32], dtype=np.float32)
                    values = np.asarray(inputs[start:start + len(batch)], dtype=np.float32)
                    qc = model["qc_thresholds"]
                    valid = (np.isfinite(batch).all(axis=(1, 2)) & (np.max(np.abs(batch), axis=(1, 2)) <= qc["max_abs_uv"])
                             & (np.std(batch, axis=-1).max(axis=-1) >= qc["min_std_uv"])
                             & np.isfinite(values.reshape(len(batch), -1)).all(axis=1))
                    usable = values[valid]
                    if deep and len(usable):
                        scaler = model["scaler"]
                        usable = ((usable - float(scaler["mean"])) / float(scaler["std"])).astype(np.float32)
                    logits = session.run(None, {session.get_inputs()[0].name: usable}) if len(usable) else None
                    probabilities = iter((_softmax(logits[0]) if deep else logits[1]) if logits else [])
                    for i, passed in enumerate(valid, start):
                        probs = next(probabilities) if passed else []
                        if not passed or not len(probs) or not np.isfinite(probs).all():
                            writer.writerow([ordinal, i, "ABSTAIN", "", "", "Input or model output failed finite-signal QC."])
                            counts["abstained"] += 1
                            continue
                        labels = model["label_map"]
                        writer.writerow([ordinal, i, "PREDICTED", json.dumps(labels[str(int(np.argmax(probs)))]),
                                         json.dumps({labels[str(j)]: float(p) for j, p in enumerate(probs)}), ""])
                        counts["predicted"] += 1
        write_json(stage / "manifest.json", {
            **counts, "status": "PREDICTIONS_ONLY", "evaluation_status": "NOT_ESTIMABLE — VERIFIED EXTERNAL LABELS REQUIRED",
            "model_sha256": model["model_sha256"], "model_manifest_sha256": compute_sha256(manifest_path),
            "dataset_manifest_sha256": compute_sha256(dataset_path), "predictions_sha256": compute_sha256(output),
            "recording_order": [recording["recording_id"] for recording in dataset["recordings"]],
        })
        stage.rename(final)
    return {"path": str(final), **counts, "status": "PREDICTIONS_ONLY"}
