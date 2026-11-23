"""Single-worker batch execution, atomic recording publication and durable resume."""

from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
from contextlib import ExitStack, closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
from uuid import uuid4

import numpy as np
import pandas as pd

from .batch_analysis import (
    aggregate_batch,
    describe_features,
    recording_correlation,
    report_html,
)
from .batch_sources import BatchSources, checked_member, local_path, signature_of
from .constants import PIPELINE_VERSION
from .features import extract_features_to_parquet
from .importer import (
    ImportValidationError,
    _load_native_raw,
    compute_sha256,
    import_recording,
    require_supported_recording,
)
from .preprocess import preprocess_recording
from .viewer import compute_welch_psd


def _json_write(path: Path, data) -> None:
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(temp, path)


@contextmanager
def _exclusive(path: Path):
    with path.open("a+b") as stream:
        stream.seek(0)
        try:
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise ValueError("This batch is already running in another worker.") from exc
        yield


def _labels(path: str, selections: list[dict]) -> tuple[dict, dict]:
    if not path:
        return {}, {}
    file = local_path(Path(path))
    if file.stat().st_size > 5 * 1024**2 or file.suffix.lower() not in {".xlsx", ".csv"}:
        raise ValueError("Choose a verified CSV/XLSX label mapping (up to 5 MiB).")
    frame = (pd.read_excel(file, dtype=str) if file.suffix.lower() == ".xlsx" else pd.read_csv(file, dtype=str))
    required = ["participant_id", "recording_id", "condition"]
    if not set(required).issubset(frame.columns):
        raise ValueError("Verified mapping requires participant_id, recording_id and condition columns.")
    expected = {row["id"]: row["participant"] for row in selections if row["selected"]}
    labels = {}
    alignment = {}
    seen = set()
    for row in frame.fillna("").to_dict("records"):
        participant, recording, condition = (row[key].strip() for key in required)
        aligned = row.get("alignment_group", "").strip()
        offset = row.get("alignment_offset_s", "").strip()
        if not (condition or aligned or offset):
            continue
        if recording not in expected or expected[recording] != participant or recording in seen:
            raise ValueError("Label mapping has an unknown, repeated or mismatched participant/recording.")
        seen.add(recording)
        if condition:
            labels[recording] = condition
        if aligned or offset:
            if not aligned or not offset or not np.isfinite(float(offset)):
                raise ValueError("Verified alignment requires both a group and a finite offset in seconds.")
            alignment[recording] = {"group": aligned, "offset_s": float(offset)}
    return labels, alignment


def _reviewed(request, scan) -> list[dict]:
    choices = request["selections"]
    groups = {row["id"]: row for row in scan["groups"]}
    if len(choices) != len(groups) or {row["id"] for row in choices} != set(groups):
        raise ValueError("Review the source choice and participant for each acquisition.")
    sessions = {}
    result = []
    casing, cohort_groups, visits = {}, {}, set()
    for row in sorted(choices, key=lambda item: item["id"]):
        group = groups[row["id"]]
        participant = row["participant"]
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,31}", participant):
            raise ValueError("Use a short participant pseudonym with letters, numbers, underscores or hyphens.")
        checked_member(participant)
        if casing.setdefault(participant.casefold(), participant) != participant:
            raise ValueError("Participant pseudonyms differ only by case.")
        selected = row.get("selected")
        if row.get("excluded"):
            selected = None
        elif selected not in {entry["ref"] for entry in group["alternatives"]}:
            raise ValueError("Choose an alternative source, or explicitly exclude the acquisition.")
        study_group = str(row.get("study_group") or "").strip()
        visit = str(row.get("visit") or "").strip()
        study = {}
        if selected and (study_group or visit):
            if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,31}", study_group) or visit not in {"pre", "post"}:
                raise ValueError("Use a lower-case study group code and explicitly select a pre or post visit.")
            checked_member(study_group)
            if cohort_groups.setdefault(participant, study_group) != study_group or (participant, visit) in visits:
                raise ValueError("A reviewed participant must have one study group and at most one recording per visit.")
            visits.add((participant, visit))
            study = {"study_group": study_group, "visit": visit}
        sessions[participant] = sessions.get(participant, 0) + 1
        result.append({**group, "participant": participant, "selected": selected, **study,
                       "session": f"ses-{visit}" if study else f"ses-{sessions[participant]:02d}"})
    return result


def _partial_review_config(request: dict) -> tuple[bool, str]:
    review = request.get("partial_review")
    if not isinstance(review, dict) or not review.get("approved"):
        return False, ""
    reviewer = str(review.get("reviewer") or "").strip()
    if not 1 <= len(reviewer) <= 100:
        raise ValueError("Provide a researcher reviewer name (1–100 characters) to approve partial EDF/BDF processing.")
    return True, reviewer


def _compare_exports(sources, row, selected, temporary, *, allow_partial: bool = False, partial_reviewer: str = ""):
    alternatives = []
    for entry in row["alternatives"]:
        if entry["ref"] == row["selected"]:
            continue
        report = {"source": entry["path"], "status": "UNVERIFIED_ALTERNATE"}
        try:
            other = sources.materialize(entry["ref"], temporary)
            require_supported_recording(other, allow_partial=allow_partial, partial_reviewer=partial_reviewer)
            left = _load_native_raw(selected, selected.suffix.lower(), preload=False)
            right = _load_native_raw(other, other.suffix.lower(), preload=False)
            same_layout = (left.info["sfreq"] == right.info["sfreq"] and left.n_times == right.n_times
                           and left.ch_names == right.ch_names and left.get_channel_types() == right.get_channel_types())
            report.update(status="COMPATIBLE_HEADERS" if same_layout else "DIFFERENT_HEADERS", sha256=compute_sha256(other))
            if same_layout:
                point = min(400, left.n_times)
                difference = np.max(np.abs(left.get_data(stop=point) - right.get_data(stop=point)))
                report.update(sampled_max_difference_uv=float(difference * 1e6), samples_compared=point)
        except ImportValidationError as exc:
            report.update(status="UNREADABLE_ALTERNATE", detail=str(exc), source_integrity=exc.integrity)
        except (ValueError, OSError, RuntimeError) as exc:
            report.update(status="UNREADABLE_ALTERNATE", detail=str(exc))
        alternatives.append(report)
    return alternatives


def _process(source, row, selected, source_hash, stage, workspace, config, batch_id, progress, *, allow_partial: bool = False, partial_reviewer: str = ""):
    rec_id = row["id"]
    run_id = f"{batch_id}-{rec_id}"
    imported = import_recording(
        selected,
        workspace,
        row["participant"],
        recording_id=rec_id,
        protocol_name="Unlabeled",
        allow_partial=allow_partial,
        partial_reviewer=partial_reviewer,
        expected_sha256=source_hash,
    )
    if imported["sha256"] != source_hash:
        raise ValueError("Source content changed after review.")
    prep = preprocess_recording(Path(imported["canonical_raw_path"]), stage, rec_id,
                                 config=config, save_cleaned=True, progress_cb=progress)
    if not prep["qc_summary"]["qc_passed"]:
        raise ValueError("Raw signal did not pass the batch QC gate.")
    manifest = prep["manifest"]
    index = pd.DataFrame(manifest["epoch_decisions"])
    index["epoch_index"] = index["epoch_index"].astype("Int64")
    index.to_parquet(stage / "epochs_index.parquet", index=False)
    eps = Path(prep["epochs_fif_path"])
    progress({"stage": "features", "message": "Extracting retained-epoch features"})
    features = extract_features_to_parquet(eps, stage / "features.parquet", rec_id, row["participant"], processing_run_id=run_id)
    frame = pd.read_parquet(stage / "features.parquet")
    valid = index.loc[index["qc_status"] == "retained", ["epoch_index", "window_start_s", "window_end_s", "qc_status"]]
    frame = frame.merge(valid, on="epoch_index", validate="many_to_one")
    if len(frame) != features["n_rows"]:
        raise ValueError("Epoch timings do not match the feature table.")
    frame = frame.assign(session_id=row["session"], source_hash=source_hash, processing_run_id=run_id)
    # Preserve the scientific metadata written by the shared extractor when adding lineage columns.
    import pyarrow as pa
    import pyarrow.parquet as pq

    path = stage / "features.parquet"
    metadata = pq.read_schema(path).metadata
    table = pa.Table.from_pandas(frame, preserve_index=False)
    pq.write_table(table.replace_schema_metadata({**table.schema.metadata, b"eeg_provenance": metadata[b"eeg_provenance"]}), path)
    frame.to_csv(stage / "features.csv", index=False)
    channels = features["schema_metadata"]["channel_names"]
    desc = describe_features(frame, ["channel"], features["feature_columns"])
    desc.to_csv(stage / "descriptive_statistics.csv", index=False)
    recording_correlation(stage / "cleaned_raw.fif", channels, manifest["time_intervals_s"]).to_csv(
        stage / "channel_correlations.csv", index=False)
    _json_write(stage / "psd.json", compute_welch_psd(eps))
    _json_write(stage / "psd_raw.json", compute_welch_psd(Path(imported["canonical_raw_path"])))
    from .timeline_alignment import observe_markers

    _json_write(stage / "recorded_markers.json", observe_markers(_load_native_raw(selected, selected.suffix.lower(), preload=False)))
    _json_write(stage / "qc_waveform.json", {"before": prep["before_window"], "after": prep["after_window"]})
    _json_write(stage / "qc_raw.json", manifest["qc_summary"])
    _json_write(stage / "qc_clean.json", manifest["cleaned_qc"])
    (stage / "preprocessing_result.json").unlink()
    partial_review_src = Path(imported["canonical_raw_path"]).parent / "partial_import_review.json"
    incomplete_source = False
    if partial_review_src.is_file():
        shutil.copy2(partial_review_src, stage / "partial_import_review.json")
        incomplete_source = True
    if compute_sha256(selected) != source_hash:
        raise ValueError("Source checksum changed before publishing.")
    info = {"status": "SUCCEEDED", "recording_id": rec_id, "participant_id": row["participant"],
            "session_id": row["session"], "processing_run_id": run_id, "source_hash": source_hash,
            **{key: row[key] for key in ("study_group", "visit") if key in row},
            "source": row["selected"], "source_folder_note": row["folder"],
            "alternate_exports": _compare_exports(source, row, selected, workspace, allow_partial=allow_partial, partial_reviewer=partial_reviewer), "sfreq_hz": manifest["sfreq_hz"],
            "duration_s": imported["duration_s"], "source_channels": imported["channels"],
            "warnings": imported["warnings"], "source_integrity": imported["source_integrity"],
            "incomplete_source": incomplete_source,
            "retained_epochs": manifest["n_retained_epochs"],
            "rejected_epochs": manifest["n_total_epochs"] - manifest["n_retained_epochs"],
            "feature_rows": len(frame), "feature_channels": channels, "feature_columns": features["feature_columns"]}
    (stage / "report.html").write_text(report_html("Recording descriptives", desc,
                                                    "Retained overlapping epochs. SD is descriptive."), encoding="utf-8")
    info["artifacts"] = {path.name: compute_sha256(path) for path in sorted(stage.iterdir()) if path.is_file()}
    _json_write(stage / "recording_manifest.json", info)
    return info


def _checkpoint(path, source_hash, run_id):
    value = json.loads((path / "recording_manifest.json").read_text(encoding="utf-8"))
    if value["source_hash"] != source_hash or value["processing_run_id"] != run_id or not value["artifacts"]:
        raise ValueError("Saved recording lineage changed. Start a new batch to reprocess.")
    for name, digest in value["artifacts"].items():
        if checked_member(name) != Path(name).name or compute_sha256(path / name) != digest:
            raise ValueError("Saved recording artifact checksum changed. Start a new batch to reprocess.")
    return value


def _verified_cohort(path: Path | None, successful: list[dict]) -> dict | None:
    if path is None:
        return None
    try:
        data = json.loads((path / "dataset_manifest.json").read_text(encoding="utf-8"))
        artifacts = data["artifacts"]
        if data["recordings"] == successful and artifacts and all(
            checked_member(name) == Path(name).name and compute_sha256(path / name) == sha
            for name, sha in artifacts.items()
        ):
            return {key: data[key] for key in ("participants", "channels", "statistics", "cross_participant_waveform", "supervised_ml")}
    except (OSError, ValueError, KeyError):
        return None
    return None


def run_batch(request: dict, progress_cb=None) -> dict:
    started = perf_counter()
    resume = request.get("resume")
    if resume:
        root = local_path(Path(resume)).resolve(strict=True)
        saved = json.loads((root / "batch_manifest.json").read_text(encoding="utf-8"))
        if saved["pipeline_version"] != PIPELINE_VERSION:
            raise ValueError("The worker pipeline changed. Start a new batch to reprocess.")
        request = saved["request"]
    else:
        parent = local_path(Path(request["output"])).resolve()
        tag = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid4().hex[:8]
        root = parent / f"batch-{tag}"
    with ExitStack() as stack:
        sources = BatchSources(request["sources"], stack)
        review = sources.review()
        if request["signature"] != review["signature"]:
            raise ValueError("The input inventory changed. Scan and approve it again.")
        if any(root.is_relative_to(source.resolve()) for source in sources.paths):
            raise ValueError("Choose an output folder outside the source folder.")
        selections = _reviewed(request, review)
        labels, alignment = _labels(request.get("labels_path", ""), selections)
        preset = request.get("preset", "research")
        if preset not in {"research", "strict"}:
            raise ValueError("Unknown batch preprocessing preset.")
        duration = float(request.get("epoch_duration_s", 2))
        overlap = float(request.get("epoch_overlap", .5))
        if not 1 <= duration <= 30 or not 0 <= overlap <= .75:
            raise ValueError("Choose epochs of 1–30 seconds with 0–75% overlap.")
        config = {"clip_uv": 250 if preset == "strict" else 500, "flatline_uv": .5 if preset == "strict" else .1,
                  "epoch_duration_s": duration, "epoch_overlap": overlap}
        stats = request.get("statistics", {})
        allow_partial, partial_reviewer = _partial_review_config(request)
        config_items = [config, labels, stats, alignment] if alignment else [config, labels, stats]
        if allow_partial:
            config_items.append({"partial_review": {"approved": True, "reviewer": partial_reviewer}})
        config_hash = signature_of(config_items)
        if resume and config_hash != saved["config_sha256"]:
            raise ValueError("The preset or verified mapping changed. Start a new batch with the new configuration.")
        root.mkdir(parents=True, exist_ok=bool(resume))
        if not resume:
            estimate = sum(sources.members[row["selected"]][2] for row in selections if row["selected"]) * 8
            if shutil.disk_usage(root).free < estimate + 128 * 1024**2:
                raise ValueError("Insufficient disk space for retained epochs and feature output.")
        stack.enter_context(_exclusive(root / ".lock"))
        manifest = {"batch_id": root.name, "request": request, "state": "RUNNING", "pipeline_version": PIPELINE_VERSION,
                    "config_sha256": config_hash, "preset": preset}
        _json_write(root / "batch_manifest.json", manifest)
        _json_write(root / "pipeline_config.json", config)
        pd.DataFrame(sources.inventory).to_csv(root / "input_inventory.csv", index=False)
        _json_write(root / "source_selection_review.json", selections)
        db = stack.enter_context(closing(sqlite3.connect(root / "batch.sqlite3")))
        db.execute("CREATE TABLE IF NOT EXISTS recordings (id TEXT PRIMARY KEY, status TEXT NOT NULL, detail TEXT NOT NULL)")

        def status(rec_id, value, detail=""):
            with db:
                db.execute("INSERT OR REPLACE INTO recordings VALUES (?, ?, ?)", (rec_id, value, detail))

        def emit(ordinal, stage, message):
            if progress_cb:
                progress_cb({"event": "progress", "stage": stage, "completed": ordinal, "total": len(selections),
                             "message": message, "path": str(root)})

        outcomes, successful, hashes = [], [], set()
        reused = 0
        for ordinal, row in enumerate(selections):
            rec = row["id"]
            info = {"recording_id": rec, "participant_id": row["participant"], "session_id": row["session"],
                    **{key: row[key] for key in ("study_group", "visit") if key in row}}
            selected_ref = row["selected"]
            if not selected_ref:
                outcome = {**info, "status": "SKIPPED", "detail": "Excluded during source review."}
            else:
                status(rec, "RUNNING")
                emit(ordinal, "validate", f"{rec} · Validating selected source")
                output = root / "participants" / row["participant"] / row["session"]
                try:
                    with TemporaryDirectory(prefix=".work-", dir=root) as work:
                        workspace = Path(work)
                        selected = sources.materialize(selected_ref, workspace)
                        digest = compute_sha256(selected)
                        if digest in hashes:
                            raise ValueError("Identical source already selected in this batch. Review duplicate acquisition.")
                        if output.is_dir():
                            require_supported_recording(selected, allow_partial=allow_partial, partial_reviewer=partial_reviewer, expected_sha256=digest)
                            result = _checkpoint(output, digest, f"{root.name}-{rec}")
                            if any(result.get(key) != info.get(key) for key in ("study_group", "visit")):
                                raise ValueError("Study identity differs from the saved recording checkpoint.")
                            reused += 1
                        else:
                            stage = workspace / "publish"
                            result = _process(sources, row, selected, digest, stage, workspace, config, root.name,
                                              lambda event, pos=ordinal, key=rec: emit(pos, event["stage"], f"{key} · {event['message']}"),
                                              allow_partial=allow_partial, partial_reviewer=partial_reviewer)
                            output.parent.mkdir(parents=True, exist_ok=True)
                            stage.rename(output)
                        hashes.add(digest)
                        successful.append({**result, "folder": output.relative_to(root).as_posix()})
                    outcome = {**info, "status": "SUCCEEDED", "retained_epochs": result["retained_epochs"],
                               "rejected_epochs": result["rejected_epochs"], "feature_rows": result["feature_rows"],
                               "integrity_status": result.get("source_integrity", {}).get("status", "VALID"),
                               "incomplete_source": bool(result.get("incomplete_source", False))}
                except ImportValidationError as exc:
                    outcome = {**info, "status": "FAILED", "detail": str(exc),
                               "error_code": exc.code, "source_integrity": exc.integrity,
                               "integrity_status": (exc.integrity or {}).get("status"),
                               "incomplete_source": False}
                except Exception as exc:  # noqa: BLE001 - isolate a recording failure from the other acquisitions
                    outcome = {**info, "status": "FAILED", "detail": str(exc), "incomplete_source": False}
            status(rec, outcome["status"], outcome.get("detail", ""))
            outcomes.append(outcome)
            emit(ordinal + 1, "recorded", f"{rec} · {outcome['status']}")

        totals = pd.DataFrame(outcomes, columns=["participant_id", "session_id", "recording_id", "status",
                                                 "retained_epochs", "rejected_epochs", "feature_rows",
                                                 "integrity_status", "incomplete_source", "detail"])
        totals.to_csv(root / "batch_summary.csv.tmp", index=False)
        os.replace(root / "batch_summary.csv.tmp", root / "batch_summary.csv")
        cohort_name = saved.get("cohort") if resume else None
        cohort = root / cohort_name if cohort_name and checked_member(cohort_name) == Path(cohort_name).name else None
        summary = _verified_cohort(cohort, successful) if successful and reused == len(successful) else None
        if successful and summary is None:
            emit(len(selections), "aggregate", "Aggregating verified participant artifacts")
            name = "cohort" if not (root / "cohort").exists() else f"cohort-{uuid4().hex[:8]}"
            cohort = root / name
            with TemporaryDirectory(prefix=".aggregate-", dir=root) as work:
                stage = Path(work) / "publish"
                stage.mkdir()
                summary = aggregate_batch(stage, root, successful, stats, labels, alignment)
                totals.to_csv(stage / "participant_index.csv", index=False)
                totals[totals["status"] != "SUCCEEDED"].to_csv(stage / "qc_exclusions.csv", index=False)
                pd.DataFrame([{"participant_id": row["participant_id"], "recording_id": row["recording_id"],
                               "condition": labels.get(row["recording_id"], ""), "alignment_group": "", "alignment_offset_s": ""}
                              for row in successful]).to_csv(stage / "labels_template.csv", index=False)
                _json_write(stage / "dataset_manifest.json", {**summary, "batch_id": root.name,
                            "group_split_key": "participant_id", "tensor_units": "µV", "recordings": successful,
                            "artifacts": {item.name: compute_sha256(item) for item in sorted(stage.iterdir())}})
                stage.rename(cohort)
        if not successful:
            cohort = None
        errors = sum(rec["status"] == "FAILED" for rec in outcomes)
        incomplete_count = sum(bool(rec.get("incomplete_source")) for rec in successful)
        header_mismatch_count = sum(
            bool((rec.get("source_integrity") or {}).get("header_count_mismatch"))
            for rec in successful
        )
        approved_partial_count = incomplete_count - header_mismatch_count
        state = ("COMPLETED_WITH_ERRORS" if errors else "COMPLETED") if successful else "FAILED"
        report_note = "Cohort EDA uses participant means. Cross-participant waveform alignment and research labels require separate evidence."
        if header_mismatch_count:
            report_note += f" {header_mismatch_count} recording(s) imported with whole-record EDF/BDF header count mismatches (0 trailing bytes; verified complete records preserved)."
        if approved_partial_count:
            report_note += f" {approved_partial_count} recording(s) imported as researcher-approved partial prefixes (mid-record tail absent from EDF/BDF source)."
        (root / "batch_report.html.tmp").write_text(report_html("EEG batch results", totals, report_note), encoding="utf-8")
        os.replace(root / "batch_report.html.tmp", root / "batch_report.html")
        result = {"path": str(root), "state": state, "succeeded": len(successful), "failed": errors,
                  "skipped": len(selections) - len(successful) - errors, "reused": reused, "elapsed_s": round(perf_counter() - started, 2),
                  "partial_recordings_count": approved_partial_count, "header_mismatch_count": header_mismatch_count,
                  "incomplete_sources": incomplete_count,
                  **({"partial_review": {"approved": True, "reviewer": partial_reviewer}} if allow_partial else {}),
                  "cohort": cohort.name if cohort else None, "report": str(root / "batch_report.html"),
                  "records": outcomes, **(summary or {})}
        _json_write(root / "batch_manifest.json", {**manifest, **result})
        return result
