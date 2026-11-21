"""Make a participant-disjoint binary-phase dataset from reviewed QC samples."""

from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pandas as pd

from .batch_sources import local_path
from .dataset import build_dataset_snapshot, verify_subject_disjoint_folds
from .importer import compute_sha256
from .research_store import read_json, write_json
from .timeline import active_timelines
from .timeline_signal import _selection


def phase_snapshot(workspace, request, progress=None):
    labels = request.get("phases", [])
    if not isinstance(labels, list) or len(labels) != 2 or len(set(labels)) != 2:
        raise ValueError("Select two distinct approved phases as the explicit prediction target.")
    log = workspace.log()
    overview = workspace.overview(log)
    if not set(labels).issubset(overview["conditions"]):
        raise ValueError("Use two phases from verified timelines.")
    reviewed = active_timelines(log)
    included = [row for row in overview["recordings"] if row["qc_passed"] and row["review"] == "include"
                and row["recording_id"] in reviewed]
    if len({row["participant_id"] for row in included}) < 2:
        raise ValueError("BLOCKED — Include at least two distinct participants with approved timelines.")
    output = local_path(Path(request["output"])).resolve()
    with TemporaryDirectory(prefix="eeg-phase-") as scratch:
        records, provenance = [], []
        for ordinal, row in enumerate(included):
            if progress:
                progress({"stage": "phase_dataset", "completed": ordinal, "total": len(included),
                          "message": f"Reviewing retained phase epochs {ordinal + 1}/{len(included)}"})
            rec_id = row["recording_id"]
            _, raw, observed, entry, kept, _ = _selection(workspace, {"recording_id": rec_id, "scope": "whole"}, log)
            raw.close()
            features = pd.read_parquet(workspace.artifact(rec_id, "features.parquet"))
            windows = features[["epoch_index", "window_start_s", "window_end_s"]].drop_duplicates().sort_values("epoch_index")
            rate = observed["sfreq"]
            first = np.rint(windows["window_start_s"].to_numpy() * rate).astype(np.int64)
            last = np.rint(windows["window_end_s"].to_numpy() * rate).astype(np.int64)
            assignments = {}
            for interval in entry["payload"]["intervals"]:
                if interval["condition"] not in labels:
                    continue
                for span in kept:
                    left = max(interval["start_sample"], span["start_sample"])
                    right = min(interval["end_sample"], span["end_sample"])
                    for index in windows.loc[(first >= left) & (last <= right), "epoch_index"]:
                        label = labels.index(interval["condition"])
                        mapping = (label, interval["source_row"])
                        if index in assignments and assignments[index] != mapping:
                            raise ValueError("An epoch intersects conflicting reviewed phase labels.")
                        assignments[index] = mapping
            if not assignments:
                continue
            indices = sorted(assignments)
            remap = {value: i for i, value in enumerate(indices)}
            subset = features.loc[features["epoch_index"].isin(remap)].copy()
            subset["epoch_index"] = subset["epoch_index"].map(remap)
            epochs = np.load(workspace.artifact(rec_id, "epochs_tensor.npy"), mmap_mode="r")
            selected = epochs[indices]
            folder = Path(scratch) / rec_id
            folder.mkdir()
            parquet, tensor = folder / "features.parquet", folder / "epochs_tensor.npy"
            subset.to_parquet(parquet, index=False)
            np.save(tensor, selected)
            prep = read_json(workspace.artifact(rec_id, "preprocessing_manifest.json"))
            write_json(folder / "preprocessing_manifest.json", {**prep, "epochs_shape": list(selected.shape)})
            provenance.extend({"recording_id": rec_id, "epoch_index": new_index, "source_epoch_index": source_index,
                               "source_row": assignments[source_index][1], "condition": labels[assignments[source_index][0]],
                               "recording_sha256": workspace.records[rec_id]["source_hash"],
                               "timeline_review_id": entry["id"], "workbook_sha256": entry["payload"]["workbook_sha256"]}
                              for new_index, source_index in enumerate(indices))
            records.append({"recording_id": rec_id, "participant_id": row["participant_id"],
                            "session_id": row["participant_id"] + "/" + row["session_id"],
                            "parquet_path": parquet, "epochs_npy_path": tensor, "epoch_labels": [assignments[i][0] for i in indices]})
        snapshot = build_dataset_snapshot(records, output, phase_labels=labels)
    audit = verify_subject_disjoint_folds(snapshot["manifest_path"])
    if not audit["leakage_free"]:
        raise ValueError("Verified phase dataset does not pass participant-disjoint split auditing.")
    ledger = output / "phase_provenance.parquet"
    pd.DataFrame(provenance).to_parquet(ledger, index=False)
    manifest = Path(snapshot["manifest_path"])
    write_json(manifest, {**read_json(manifest), "phase_provenance_sha256": compute_sha256(ledger)})
    return {**snapshot, "audit": audit, "split_strategy": "loso", "synthetic": False, "target": "verified_experimental_phase"}
