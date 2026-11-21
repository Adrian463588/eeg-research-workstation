"""Publish a reproducible study folder from approved timeline and QC snapshots."""

from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from .batch_analysis import describe_features
from .batch_sources import checked_member, local_path, signature_of
from .importer import compute_sha256
from .research_store import read_json, resolve_below, write_json
from .timeline import active_timelines
from .timeline_signal import _selection

_IDENTITY = ["participant_id", "study_group", "visit", "session_id", "recording_id"]
_FEATURE_KEYS = ["source_row", "sequence", "repetition", "condition", "channel", "epoch_index",
                 "window_start_s", "window_end_s"]


def _write_samples(folder, raw, channels, spans, first, rate, csv_enabled):
    # Prefix channel columns so labels can also be exported as safe spreadsheet headers.
    names = ["recording_sample", "recording_time_s", "segment_time_s", *[f"eeg_{name}_uv" for name in channels]]
    schema = pa.schema([(names[0], pa.int64()), *((name, pa.float64()) for name in names[1:])])
    with pq.ParquetWriter(folder / "cleaned.parquet", schema) as writer:
        csv_header = True
        for left, right in spans:
            for start in range(left, right, 8192):
                stop = min(start + 8192, right)
                index = np.arange(start, stop, dtype=np.int64)
                data = raw.get_data(picks=channels, start=start, stop=stop, units="uV")
                frame = pa.Table.from_arrays([index, index / rate, (index - first) / rate, *data], schema=schema)
                writer.write_table(frame)
                if csv_enabled:
                    frame.to_pandas().to_csv(folder / "cleaned.csv", index=False, mode="a", header=csv_header)
                    csv_header = False


def _write_csv(frame, path):
    # IDs and raw workbook remarks can be text from an untrusted spreadsheet.
    def safe(value):
        return "'" + value if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")) else value

    frame.map(safe).to_csv(path, index=False)


def _recording_folder(stage, identity, record):
    group, visit = identity["study_group"], identity["visit"]
    source_folder = (record.get("source_folder_note") or "").split("/")[0]
    label = f"group-{checked_member(group)}" if group else (
        f"source-{checked_member(source_folder)}" if source_folder and source_folder != "." else "unassigned")
    return stage / label / (f"visit-{checked_member(visit)}" if visit else "visit-unassigned") / identity["participant_id"] / identity["recording_id"]


def _continuous(workspace, stage, identity, log, csv_enabled):
    rec = identity["recording_id"]
    record, raw, observed, _, coverage, requested = _selection(workspace, {"scope": "whole", "recording_id": rec}, log)
    folder = _recording_folder(stage, identity, record)
    folder.mkdir(parents=True)
    spans = [(row["start_sample"], row["end_sample"]) for row in coverage]
    try:
        if spans:
            _write_samples(folder, raw, record["feature_channels"], spans, 0, observed["sfreq"], csv_enabled)
    finally:
        raw.close()
    retained = sum(right - left for left, right in spans)
    summary = {**identity, "status": "EXPORTED_QC_SAMPLES" if retained else "EXCLUDED_QC", "retained_samples": retained,
               "excluded_samples": requested - retained}
    write_json(folder / "recording_manifest.json", {
        **summary, "time_basis": "recording_relative_samples", "condition_state": "UNASSIGNED",
        "sampling_hz": observed["sfreq"], "channel_order": record["feature_channels"], "signal_unit": "uV",
        "retained_ranges_samples": spans, "source_sha256": record["source_hash"],
        "cleaned_sha256": record["artifacts"]["cleaned_raw.fif"], "qc": read_json(workspace.artifact(rec, "qc_clean.json")),
        "artifacts": {p.name: compute_sha256(p) for p in folder.iterdir()},
    })
    return summary


def _recording(workspace, stage, identity, entry, log, csv_enabled):
    rec = identity["recording_id"]
    record, raw, observed, _, coverage, _ = _selection(workspace, {"scope": "whole", "recording_id": rec}, log)
    folder = _recording_folder(stage, identity, record)
    folder.mkdir(parents=True)
    channels, rate = record["feature_channels"], observed["sfreq"]
    features = record["feature_columns"]
    frame = pd.read_parquet(workspace.artifact(rec, "features.parquet"),
                            columns=["channel", "epoch_index", "window_start_s", "window_end_s", *features])
    starts = np.rint(frame["window_start_s"].to_numpy() * rate).astype(np.int64)
    ends = np.rint(frame["window_end_s"].to_numpy() * rate).astype(np.int64)
    frame["window_start_sample"], frame["window_end_sample"] = starts, ends
    edited, index, repetitions = [], [], Counter()
    try:
        for sequence, interval in enumerate(entry["payload"]["intervals"], 1):
            first, last = interval["start_sample"], interval["end_sample"]
            condition = interval["condition"]
            repetitions[condition] += 1
            spans = [(max(first, row["start_sample"]), min(last, row["end_sample"])) for row in coverage
                     if row["start_sample"] < last and row["end_sample"] > first]
            n_clean = sum(right - left for left, right in spans)
            segment_dir = folder / "segments" / f"{sequence:03d}"
            segment_dir.mkdir(parents=True)
            # An overlapping epoch is eligible only if its entire sample span survived QC and lies in this phase.
            keep = np.zeros(len(frame), dtype=bool)
            for left, right in spans:
                keep |= (starts >= left) & (ends <= right)
            sample_features = frame.loc[keep].assign(**identity, condition=condition, source_row=interval["source_row"],
                                                    sequence=sequence, repetition=repetitions[condition])
            if n_clean:
                _write_samples(segment_dir, raw, channels, spans, first, rate, csv_enabled)
                sample_features.to_parquet(segment_dir / "features.parquet", index=False)
                if not sample_features.empty:
                    edited.append(sample_features)
            segment = {**identity, "source_row": interval["source_row"], "sequence": sequence,
                       "repetition": repetitions[condition], "original_remark": interval["original_label"],
                       "condition": condition, "start_sample": first, "end_sample": last,
                       "start_s": first / rate, "end_s": last / rate, "duration_s": (last - first) / rate,
                       "retained_samples": n_clean, "excluded_samples": last - first - n_clean,
                       "retained_epochs": int(sample_features["epoch_index"].nunique()),
                       "status": "EXCLUDED_QC" if not n_clean else "PARTIAL_QC" if n_clean != last - first else "EXPORTED",
                       "reason": "No sample passed QC in the interval." if not n_clean else
                                 "Only QC-retained sample runs were exported." if n_clean != last - first else None,
                       "directory": segment_dir.relative_to(stage).as_posix()}
            write_json(segment_dir / "segment_manifest.json", {
                **segment, "sfreq_hz": rate, "channel_order": channels, "signal_unit": "uV",
                "retained_ranges_samples": spans, "source_sha256": record["source_hash"],
                "cleaned_sha256": record["artifacts"]["cleaned_raw.fif"],
                "features_sha256": record["artifacts"]["features.parquet"],
                "workbook_sha256": entry["payload"]["workbook_sha256"], "timeline_review_id": entry["id"],
                "timing_source": interval.get("timing_source"), "marker_source": interval.get("marker_source"),
                "artifacts": {p.name: compute_sha256(p) for p in segment_dir.iterdir()},
            })
            index.append(segment)
    finally:
        raw.close()
    write_json(folder / "qc_report.json", {
        "review": "include", "timeline_review_id": entry["id"], "segments": len(index),
        "qc": read_json(workspace.artifact(rec, "qc_clean.json")),
        "source_folder": record.get("source_folder_note"),
    })
    all_features = pd.concat(edited, ignore_index=True) if edited else pd.DataFrame(columns=[*_IDENTITY, *_FEATURE_KEYS, *features])
    all_features.to_parquet(folder / "features.parquet", index=False)
    if not all_features.empty:
        _write_csv(describe_features(all_features, ["channel", "condition"], features), folder / "descriptive_statistics.csv")
    return index, all_features


def _cohort(stage, features):
    destination = stage / "cohort"
    destination.mkdir()
    features.to_parquet(destination / "cohort_features.parquet", index=False)
    key = ["participant_id", "study_group", "visit", "channel", "condition"]
    measures = [name for name in features.select_dtypes(include="number").columns
                if name not in _FEATURE_KEYS and name not in {"window_start_sample", "window_end_sample"}]
    summary = features.groupby(key, as_index=False, dropna=False)[measures].mean()
    summary.to_parquet(destination / "participant_condition_summary.parquet", index=False)
    index = ["participant_id", "study_group", "channel", "condition"]
    pre = summary[summary["study_group"].notna() & summary["visit"].eq("pre")]
    post = summary[summary["study_group"].notna() & summary["visit"].eq("post")]
    paired = (pre.drop(columns="visit").merge(post.drop(columns="visit"), on=index, suffixes=("_pre", "_post"),
                                              validate="one_to_one") if not summary.empty else pd.DataFrame(columns=index))
    paired.to_parquet(destination / "paired_pre_post_dataset.parquet", index=False)
    return int(paired["participant_id"].nunique())


def export_experiment(workspace, request, progress=None):
    log = workspace.log()
    timelines = active_timelines(log)
    rows = workspace.overview(log)["recordings"]
    scope = request.get("scope", "intervals")
    if scope not in {"intervals", "recordings"}:
        raise ValueError("Choose approved intervals or continuous QC-reviewed recordings.")
    eligible = [row for row in rows if row["review"] == "include" and row["qc_passed"]
                and (scope == "recordings" or row["recording_id"] in timelines)]
    if not eligible:
        raise ValueError("REVIEW_REQUIRED: include QC-passing recordings" +
                         (" with approved timelines." if scope == "intervals" else " in QC Review."))
    target = local_path(Path(request["destination"])).resolve()
    if target.is_relative_to(workspace.batch_dir) or target.is_relative_to(workspace.root):
        raise ValueError("Select a local destination outside the original batch and workspace.")
    csv_enabled = bool(request.get("csv"))
    events = [e["id"] for e in log if e["event"] in {"qc", "timeline"}]
    signature = signature_of([2, workspace.config["id"], workspace.config["source_hashes"], events, csv_enabled, scope])
    target.mkdir(parents=True, exist_ok=True)
    final = target / f"research-output-{signature[:16]}"

    def published():
        manifest = read_json(resolve_below(final, "research_manifest.json"))
        if manifest["signature"] != signature or any(
            compute_sha256(resolve_below(final, name)) != digest for name, digest in manifest["artifacts"].items()
        ):
            raise ValueError("Published experiment artifacts changed. Choose another output folder.")
        return {"path": str(final), **{key: manifest[key] for key in
                ("segment_count", "published_segments", "paired_participants", "published_recordings", "scope")}}

    if final.is_dir():
        return published()
    aliases = {value: f"P{i:03d}" for i, value in enumerate(sorted({row["participant_id"] for row in rows}), 1)}
    with TemporaryDirectory(prefix=".experiment-", dir=target) as tmp:
        stage = Path(tmp) / "publish"
        stage.mkdir()
        index, frames, inventory = [], [], []
        selected = {row["recording_id"] for row in eligible}
        for ordinal, row in enumerate(rows):
            if progress:
                progress({"stage": "segments", "completed": ordinal, "total": len(rows),
                          "message": f"Exporting reviewed recordings {ordinal + 1}/{len(rows)}"})
            rec = row["recording_id"]
            identity = {key: row.get(key) for key in _IDENTITY}
            identity["participant_id"] = aliases[identity["participant_id"]]
            if scope == "recordings":
                inventory.append(_continuous(workspace, stage, identity, log, csv_enabled) if rec in selected else
                                 {**identity, "status": "EXCLUDED_QC", "reason": "QC review or QC gate excluded recording"})
                continue
            entry = timelines.get(rec)
            excluded = entry["payload"].get("excluded_rows", []) if entry else []
            expected = len(entry["payload"]["intervals"]) + len(excluded) if entry else None
            index.extend({**identity, "source_row": span["source_row"], "original_remark": span["original_label"],
                          "status": "EXCLUDED_REVIEW", "reason": "Original remark explicitly excluded by timeline review."}
                         for span in excluded)
            if rec not in selected:
                reason = "QC review or QC gate excluded recording" if entry else "No approved recording timeline"
                inventory.append({**identity, "status": "REVIEW_REQUIRED" if not entry else "EXCLUDED_QC",
                                  "reason": reason, "expected_intervals": expected})
                if entry:
                    index.extend({**identity, "source_row": span["source_row"], "sequence": i,
                                  "repetition": span.get("repetition"), "original_remark": span["original_label"],
                                  "condition": span["condition"], "start_sample": span["start_sample"],
                                  "end_sample": span["end_sample"], "status": "EXCLUDED_QC", "reason": reason}
                                 for i, span in enumerate(entry["payload"]["intervals"], 1))
                continue
            segments, features = _recording(workspace, stage, identity, entry, log, csv_enabled)
            index.extend(segments)
            frames.append(features)
            inventory.append({**identity, "status": "PROCESSED", "expected_intervals": expected})
        _write_csv(pd.DataFrame(inventory), stage / "processing_summary.csv")
        paired = 0
        if scope == "intervals":
            _write_csv(pd.DataFrame(index).sort_values(["recording_id", "source_row"]), stage / "timeline_mapping.csv")
            paired = _cohort(stage, pd.concat(frames, ignore_index=True))
        write_json(stage / "research_manifest.json", {
            "schema": 2, "signature": signature, "verified_batch_id": workspace.config["batch_id"], "scope": scope,
            "review_ids": events, "segment_count": len(index),
            "published_segments": sum(entry["status"] in {"EXPORTED", "PARTIAL_QC"} for entry in index),
            "published_recordings": sum(row["status"] in {"EXPORTED_QC_SAMPLES", "PROCESSED"} for row in inventory),
            "paired_participants": paired, "privacy": "local_pseudonymized_research_derivatives",
            "supervision_status": "BLOCKED — EXPLICIT LABEL TARGET REQUIRED",
            "artifacts": {path.relative_to(stage).as_posix(): compute_sha256(path) for path in sorted(stage.rglob("*")) if path.is_file()},
        })
        try:
            stage.rename(final)
        except OSError:
            if not final.is_dir():
                raise
    return published()
