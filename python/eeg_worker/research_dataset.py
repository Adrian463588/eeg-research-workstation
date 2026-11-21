"""Local, QC-reviewed feature and epoch delivery without supervised labels."""

import shutil
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import numpy as np
import pandas as pd

from .batch_sources import local_path
from .dataset import LABELS_REQUIRED, preprocessing_signature
from .importer import compute_sha256
from .research_store import read_json, write_json


def export_unlabeled(workspace, destination, progress=None):
    journal = workspace.log()
    overview = workspace.overview(journal)
    records = sorted((row for row in overview["recordings"] if row["qc_passed"] and row["review"] == "include"),
                     key=lambda row: (row["participant_id"], row["session_id"], row["recording_id"]))
    if not records:
        raise ValueError("Include at least one QC-passing recording in QC Review before exporting.")
    output = local_path(Path(destination)).resolve()
    if output.is_relative_to(workspace.root) or output.is_relative_to(workspace.batch_dir):
        raise ValueError("Select an export folder outside the original batch and research workspace.")
    output.mkdir(parents=True, exist_ok=True)
    name = "unlabeled-" + uuid4().hex[:12]
    participants, sessions, entries = {}, {}, []
    with TemporaryDirectory(prefix=".dataset-", dir=output) as tmp:
        stage = Path(tmp) / name
        stage.mkdir()
        for row in records:
            rec_id = row["recording_id"]
            record = workspace.records[rec_id]
            participant = participants.setdefault(row["participant_id"], f"P{len(participants) + 1:03}")
            session = sessions.setdefault((row["participant_id"], row["session_id"]), f"S{len(sessions) + 1:03}")
            recording = f"R{len(entries) + 1:03}"
            if progress:
                progress({"stage": "dataset", "completed": len(entries), "total": len(records),
                          "message": f"Verifying and exporting recording {len(entries) + 1}/{len(records)}"})
            prep = read_json(workspace.artifact(rec_id, "preprocessing_manifest.json"))
            source_tensor = workspace.artifact(rec_id, "epochs_tensor.npy")
            feature_names = record["feature_columns"]
            keys = ["epoch_index", "channel", "window_start_s", "window_end_s"]
            frame = pd.read_parquet(workspace.artifact(rec_id, "features.parquet"), columns=[*keys, *feature_names])
            tensor = np.load(source_tensor, mmap_mode="r")
            shape = list(tensor.shape)
            del tensor
            if (shape != prep["epochs_shape"] or prep["units"] != "uV" or prep["source_recording_id"] != rec_id
                    or not pd.api.types.is_integer_dtype(frame["epoch_index"]) or frame[keys].isna().any().any()
                    or frame.duplicated(["epoch_index", "channel"]).any()
                    or set(frame["epoch_index"]) != set(range(shape[0])) or len(frame) != record["feature_rows"]
                    or set(frame["channel"]) != set(record["feature_channels"])
                    or len(frame) != shape[0] * len(record["feature_channels"])):
                raise ValueError("Feature rows do not match the verified epoch tensor.")
            target_dir = stage / recording
            target_dir.mkdir()
            tensor_rel = f"{recording}/epochs_tensor.npy"
            features_rel = f"{recording}/features.parquet"
            shutil.copyfile(source_tensor, stage / tensor_rel)
            tensor_sha = compute_sha256(stage / tensor_rel)
            if tensor_sha != record["artifacts"]["epochs_tensor.npy"]:
                raise ValueError("Epoch tensor changed while it was being exported.")
            frame = frame.assign(participant_id=participant, session_id=session, recording_id=recording)
            frame.sort_values(["epoch_index", "channel"]).to_parquet(stage / features_rel, index=False)
            entries.append({
                "participant_id": participant, "session_id": session, "recording_id": recording,
                "source_sha256": record["source_hash"], "tensor_shape": shape,
                "channel_order": prep["channel_names"], "sfreq_hz": prep["sfreq_hz"], "units": prep["units"],
                "feature_columns": feature_names, "feature_rows": len(frame), "rejected_epochs": row["rejected_epochs"],
                "preprocessing_manifest_sha256": record["artifacts"]["preprocessing_manifest.json"],
                "source_features_sha256": record["artifacts"]["features.parquet"],
                "preprocessing": preprocessing_signature(prep),
                "features_table_path": features_rel, "epochs_tensor_path": tensor_rel,
                "sha256": {tensor_rel: tensor_sha, features_rel: compute_sha256(stage / features_rel)},
            })
        manifest_path = stage / "dataset_manifest.json"
        write_json(manifest_path, {
            "schema_version": 2, "supervision_status": LABELS_REQUIRED,
            "batch_manifest_sha256": workspace.config["source_hashes"]["batch"],
            "review_log_max_id": max(entry["id"] for entry in journal),
            "privacy": "local_only_pseudonymized_signal_data",
            "n_participants": len(participants), "recordings": entries,
        })
        digest = compute_sha256(manifest_path)
        target = output / name
        stage.rename(target)
    if progress:
        progress({"stage": "dataset", "completed": len(entries), "total": len(records), "message": "Dataset exported"})
    return {"path": str(target), "manifest_sha256": digest,
            "recordings": len(entries), "supervision_status": LABELS_REQUIRED}
