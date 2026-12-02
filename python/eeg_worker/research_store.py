"""Local, append-only review state linked to a published Sprint 06 batch."""

from __future__ import annotations

import json
import math
import sqlite3
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4
from zipfile import ZipFile

import pandas as pd
from openpyxl import load_workbook

from .batch_sources import checked_member, local_path, signature_of
from .importer import compute_sha256

NOT_RECORDED = "[NOT RECORDED — REVIEW REQUIRED]"
KEYS = ("participant_id", "session_id", "recording_id")
_REQUIRED = (*KEYS, "condition", "source")
_OPTIONAL = ("start_s", "end_s", "timing_basis", "timezone", "score", "score_unit", "score_scale", "scale_direction")
_RESEARCH_INPUTS = ("features.parquet", "epochs_index.parquet", "psd.json", "preprocessing_manifest.json", "qc_raw.json", "qc_clean.json")
_SCHEMA = """
CREATE TABLE IF NOT EXISTS review_log (
  id INTEGER PRIMARY KEY, event TEXT NOT NULL, subject TEXT NOT NULL,
  reviewer TEXT NOT NULL, recorded_at TEXT NOT NULL, payload TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS review_no_update BEFORE UPDATE ON review_log
  BEGIN SELECT RAISE(ABORT, 'Research reviews are append-only'); END;
CREATE TRIGGER IF NOT EXISTS review_no_delete BEFORE DELETE ON review_log
  BEGIN SELECT RAISE(ABORT, 'Research reviews are append-only'); END;
"""


def resolve_below(root: Path, member: str) -> Path:
    path = root.joinpath(*checked_member(member).split("/"))
    resolved = path.resolve(strict=True)
    if not resolved.is_relative_to(root) or resolved != path:
        raise ValueError("A referenced artifact escapes its verified folder or is a link.")
    return resolved


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, data: dict | list) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False), encoding="utf-8")


def _review_text(value, label: str, size=300) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > size or any(ord(c) < 32 for c in value):
        raise ValueError(f"Enter a valid {label} of 1–{size} characters.")
    return value.strip()


def _load_batch(root: Path) -> tuple[dict, dict, Path]:
    manifest = read_json(resolve_below(root, "batch_manifest.json"))
    cohort = manifest.get("cohort")
    if manifest.get("state") not in {"COMPLETED", "COMPLETED_WITH_ERRORS"} or not cohort:
        raise ValueError("Select a completed Sprint 06 batch with a published cohort.")
    dataset_path = resolve_below(root, f"{cohort}/dataset_manifest.json")
    dataset = read_json(dataset_path)
    records = dataset.get("recordings", [])
    ids = [r["recording_id"] for r in records]
    status_by_id = {r["recording_id"]: r for r in manifest["records"] if r["status"] == "SUCCEEDED"}
    if (not records or dataset["batch_id"] != manifest["batch_id"] or len(records) != manifest["succeeded"]
            or len(set(ids)) != len(ids) or set(ids) != set(status_by_id)
            or len({r["source_hash"] for r in records}) != len(records)):
        raise ValueError("Batch acquisition identities or completion counts disagree.")
    if any(any(record.get(key) != status_by_id[record["recording_id"]].get(key)
               for key in (*KEYS, "study_group", "visit")) for record in records):
        raise ValueError("Batch participant or session identity differs from cohort provenance.")
    return manifest, dataset, dataset_path


class ResearchWorkspace:
    @classmethod
    def create(cls, batch, destination):
        source = local_path(Path(batch)).resolve(strict=True)
        parent = local_path(Path(destination)).resolve()
        if parent.is_relative_to(source):
            raise ValueError("Choose a research destination outside the original batch folder.")
        manifest, dataset, dataset_path = _load_batch(source)
        hashes = {"batch": compute_sha256(source / "batch_manifest.json"), "dataset": compute_sha256(dataset_path)}
        cohort_features = dataset.get("artifacts", {}).get("cohort_features.parquet")
        if cohort_features and compute_sha256(resolve_below(dataset_path.parent, "cohort_features.parquet")) != cohort_features:
            raise ValueError("Published cohort feature checksum does not match.")
        for record in dataset["recordings"]:
            for key in _RESEARCH_INPUTS:
                cls.verified(source, record, key)
        parent.mkdir(parents=True, exist_ok=True)
        run_id = "research-" + uuid4().hex[:12]
        name = parent / run_id
        with TemporaryDirectory(prefix=".research-", dir=parent) as temp:
            stage = Path(temp) / "publish"
            stage.mkdir()
            write_json(stage / "workspace.json", {"schema": 1, "id": run_id, "batch_path": str(source),
                                                  "source_hashes": hashes, "batch_id": manifest["batch_id"]})
            with sqlite3.connect(stage / "research.sqlite") as db:
                db.executescript(_SCHEMA)
            db.close()
            stage.rename(name)
        return cls(name)

    def __init__(self, workspace):
        self.root = local_path(Path(workspace)).resolve(strict=True)
        self.config = read_json(resolve_below(self.root, "workspace.json"))
        if self.config.get("schema") != 1 or self.config.get("id") != self.root.name:
            raise ValueError("Select an intact Sprint 07 research workspace.")
        self.batch_dir = local_path(Path(self.config["batch_path"])).resolve(strict=True)
        self.db_file = resolve_below(self.root, "research.sqlite")
        if compute_sha256(resolve_below(self.batch_dir, "batch_manifest.json")) != self.config["source_hashes"]["batch"]:
            raise ValueError("Batch manifest changed. Create a new research workspace for that batch revision.")
        self.batch, self.dataset, dataset_path = _load_batch(self.batch_dir)
        if compute_sha256(dataset_path) != self.config["source_hashes"]["dataset"]:
            raise ValueError("Dataset manifest changed. Create a new workspace.")
        self.records = {r["recording_id"]: r for r in self.dataset["recordings"]}

    @staticmethod
    def verified(source, record, name):
        expected = record["artifacts"].get(name)
        if not expected:
            raise ValueError(f"The verified batch has no {name} artifact for this recording.")
        path = resolve_below(source, f"{record['folder']}/{name}")
        if compute_sha256(path) != expected:
            raise ValueError(f"Batch artifact checksum changed for {name}.")
        return path

    def artifact(self, rec_id, name):
        return self.verified(self.batch_dir, self.records[rec_id], name)

    def log(self, event=None):
        with sqlite3.connect(self.db_file) as db:
            db.row_factory = sqlite3.Row
            rows = db.execute("SELECT * FROM review_log WHERE ? IS NULL OR event = ? ORDER BY id", (event, event)).fetchall()
        db.close()
        return [{**dict(row), "payload": json.loads(row["payload"])} for row in rows]

    def append(self, event, subject, actor, payload, expected_previous=None):
        actor = _review_text(actor, "reviewer", 80)
        stamp = datetime.now(UTC).isoformat()
        with sqlite3.connect(self.db_file) as db:
            if expected_previous is not None:
                db.execute("BEGIN IMMEDIATE")
                previous = db.execute("SELECT COALESCE(MAX(id),0) FROM review_log WHERE event=?", (event,)).fetchone()[0]
                if previous != expected_previous:
                    raise ValueError("The workspace timeline changed. Preview the mapping again.")
            cursor = db.execute("INSERT INTO review_log(event, subject, reviewer, recorded_at, payload) VALUES (?,?,?,?,?)",
                                (event, subject, actor, stamp, json.dumps(payload, ensure_ascii=False, allow_nan=False)))
        db.close()
        return {"id": cursor.lastrowid, "recorded_at": stamp}

    def overview(self, log=None):
        from .timeline import active_timelines, approved_rows

        log = self.log() if log is None else log
        decisions = {e["subject"]: e["payload"]["decision"] for e in log if e["event"] == "qc"}
        approved = approved_rows(log)
        timelines = active_timelines(log)
        rows = []
        for record in self.records.values():
            rec = record["recording_id"]
            manifest = read_json(self.artifact(rec, "preprocessing_manifest.json"))
            qc = manifest["qc_summary"]
            windows = sorted(manifest["time_intervals_s"])
            end, seconds = 0.0, 0.0
            for left, right in windows:
                seconds += max(0, right - max(left, end))
                end = max(end, right)
            rows.append({**{key: record[key] for key in KEYS}, "channels": record["feature_channels"],
                         "study_group": record.get("study_group"), "visit": record.get("visit"),
                         "approved_intervals": len(timelines[rec]["payload"]["intervals"]) if rec in timelines else 0,
                         "sfreq_hz": record["sfreq_hz"], "duration_s": record["duration_s"], "retained_s": round(seconds, 6),
                         "retained_epochs": record["retained_epochs"], "rejected_epochs": record["rejected_epochs"],
                         "bad_channels": qc["bad_channels"], "qc_passed": qc["qc_passed"],
                         "ica_excluded": len(manifest.get("ica_excluded_components", [])),
                         "alternate_count": len(record.get("alternate_exports", [])),
                         "review": decisions.get(rec, "needs_review"), "timeline_review": timelines[rec]["id"] if rec in timelines else None})
        def _count(subset):
            return len({r["participant_id"] for r in subset})
        sources = self.batch["records"]
        counts = {"discovered": _count(sources), "validated": _count(rows), "preprocessed": _count(rows),
                  "qc_passed": _count(r for r in rows if r["qc_passed"]),
                  "included": _count(r for r in rows if r["qc_passed"] and r["review"] == "include")}
        paths = [e["subject"] for e in log if e["event"] == "published"]
        needed = {"erp": "MISSING_VERIFIED_EVENTS", "topomap": "MISSING_VERIFIED_MONTAGE",
                  "supervised_ml": "BLOCKED_LABELS_REQUIRED",
                  "bids": "VALIDATOR_NOT_RUN", "mixed_models": "DESIGN_NOT_SUPPORTED"}
        return {"workspace": str(self.root), "id": self.config["id"], "batch_id": self.config["batch_id"], "counts": counts,
                "recordings": rows, "conditions": sorted({r["condition"] for r in approved if r["condition"]}),
                "mapped_recordings": len({r["recording_id"] for r in approved}),
                "failed_or_skipped": [r["recording_id"] for r in sources if r["status"] != "SUCCEEDED"],
                "features": sorted({f for r in self.records.values() for f in r["feature_columns"]}),
                "channels": sorted({c for r in rows for c in r["channels"]}), "runs": paths, "availability": needed}

    def qc(self, request):
        rec = request["recording_id"]
        if rec not in self.records:
            raise ValueError("Choose a verified recording.")
        if "decision" in request:
            decision = request["decision"]
            if decision not in {"include", "exclude", "needs_review"}:
                raise ValueError("Choose a QC decision.")
            self.append("qc", rec, request["actor"], {"decision": decision, "reason": _review_text(request["reason"], "reason")})
        manifest = read_json(self.artifact(rec, "preprocessing_manifest.json"))
        result = {"recording_id": rec, "channels": self.records[rec]["source_channels"], "reference": manifest["reference_applied"],
                  "thresholds": {key: value for key, value in manifest["config"].items()
                                 if key in {"clip_uv", "flatline_uv", "use_qc", "strict_qc", "reject_uv"}},
                  "passband": manifest["effective_passband_hz"], "ica": manifest.get("ica_skipped_reason") or manifest["ica_excluded_components"],
                  "raw": read_json(self.artifact(rec, "qc_raw.json")), "clean": read_json(self.artifact(rec, "qc_clean.json")),
                  "epoch_counts": {"candidate": manifest["n_total_epochs"], "retained": manifest["n_retained_epochs"]},
                  "epoch_reasons": pd.read_parquet(self.artifact(rec, "epochs_index.parquet"))["reason"].value_counts().to_dict(),
                  "history": [e for e in self.log("qc") if e["subject"] == rec]}
        for label, name in (("waveform", "qc_waveform.json"), ("psd_before", "psd_raw.json"), ("psd_after", "psd.json")):
            if name in self.records[rec]["artifacts"]:
                result[label] = read_json(self.artifact(rec, name))
        return result

    def review_many(self, request):
        ids = request["recording_ids"]
        reviewable = {r["recording_id"] for r in self.overview()["recordings"]
                      if r["qc_passed"] and r["review"] == "needs_review"}
        if not ids or not set(ids).issubset(reviewable):
            raise ValueError("Bulk inclusion requires distinct, unreviewed QC-passing recordings.")
        if len(set(ids)) != len(ids):
            raise ValueError("Remove duplicate recordings from the review selection.")
        actor = _review_text(request["actor"], "reviewer", 80)
        stamp = datetime.now(UTC).isoformat()
        payload = json.dumps({"decision": "include", "reason": _review_text(request["reason"], "reason")})
        with sqlite3.connect(self.db_file) as db:
            db.execute("BEGIN IMMEDIATE")
            reviewed = {row[0] for row in db.execute(
                "SELECT subject FROM review_log WHERE event='qc' AND id IN "
                "(SELECT MAX(id) FROM review_log WHERE event='qc' GROUP BY subject) "
                "AND json_extract(payload, '$.decision') != 'needs_review'")}
            if reviewed.intersection(ids):
                raise ValueError("Some recordings were reviewed since this selection was loaded.")
            db.executemany("INSERT INTO review_log(event, subject, reviewer, recorded_at, payload) VALUES (?,?,?,?,?)",
                           [("qc", rec, actor, stamp, payload) for rec in ids])
        db.close()
        return self.overview()

    def metadata(self, request):
        file = local_path(Path(request["file"])).resolve(strict=True)
        if file.stat().st_size > 5 * 1024**2:
            raise ValueError("Choose a metadata table no larger than 5 MiB.")
        sha = compute_sha256(file)
        fields, table = _read_table(file)
        columns = request.get("columns", {})
        mapping = {c: columns.get(c, c) for c in (*_REQUIRED, *_OPTIONAL)}
        missing = [c for c in _REQUIRED if mapping[c] not in fields]
        if len({mapping[c] for c in _REQUIRED}) != len(_REQUIRED):
            raise ValueError("One metadata column cannot represent two required fields.")
        known = {tuple(r[key] for key in KEYS): r for r in self.records.values()}
        matched, errors = _join_rows(known, table, mapping) if not missing else ([], [])
        if compute_sha256(file) != sha:
            raise ValueError("Metadata changed while the file was being read.")
        token = signature_of([self.config["source_hashes"], sha, mapping])
        unmatched = sorted(set(self.records) - {r["recording_id"] for r in matched})
        preview = {"columns": fields, "missing_columns": missing, "matched": len(matched), "rows": matched[:50],
                   "errors": errors[:60], "error_count": len(errors), "unmatched_recordings": unmatched,
                   "token": token, "source_sha256": sha}
        if "token" in request:
            if token != request["token"] or missing or errors or not matched:
                raise ValueError("Review the current mapping and resolve its errors before approval.")
            self.append("metadata", sha, request["actor"], {"rows": matched, "columns": mapping, "unmatched": unmatched})
            preview["approved"] = True
        return preview

    def clinical_score(self, request):
        rec = request["recording_id"]
        if rec not in self.records:
            raise ValueError("Choose a verified recording for this score.")
        fields = ("score", "score_unit", "score_scale", "scale_direction", "source")
        if not any(key in request for key in fields):
            previous = [event for event in self.log("clinical_score") if event["subject"] == rec]
            return {"entry": previous[-1]["payload"] if previous else None}
        record = self.records[rec]
        key = tuple(record[field] for field in KEYS)
        manual = {field: _review_text(str(request.get(field, "")), field.replace("_", " "), 100) for field in fields}
        mapping = {field: field for field in (*KEYS, "condition", "start_s", "end_s", "timing_basis", "timezone", *fields)}
        rows, issues = _join_rows({key: record}, [{**dict(zip(KEYS, key, strict=True)), **manual}], mapping)
        if issues:
            raise ValueError(issues[0]["reason"])
        entry = {field: rows[0][field] for field in (*KEYS, *fields)}
        self.append("clinical_score", rec, request["actor"], entry)
        return {"entry": entry}


def _read_table(file):
    suffix = file.suffix.lower()
    if suffix == ".xlsx":
        with ZipFile(file) as archive:
            if len(archive.infolist()) > 500 or sum(i.file_size for i in archive.infolist()) > 25 * 1024**2:
                raise ValueError("Expanded XLSX table exceeds the allowed size.")
        workbook = load_workbook(file, read_only=True, data_only=False, keep_links=False)
        try:
            items = workbook.active.iter_rows()
            fields = [str(c.value or "").strip() for c in next(items, [])]
            table = []
            for row in items:
                if any(c.data_type in {"f", "e"} for c in row):
                    raise ValueError("Replace spreadsheet formulas and error cells with reviewed values.")
                table.append(dict(zip(fields, ("" if c.value is None else str(c.value) for c in row), strict=True)))
                if len(table) > 5000:
                    raise ValueError("Metadata tables are limited to 5,000 rows.")
        finally:
            workbook.close()
    elif suffix in {".csv", ".tsv"}:
        import csv

        with file.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.DictReader(stream, delimiter="\t" if suffix == ".tsv" else ",")
            fields = reader.fieldnames or []
            table = list(reader)
            if len(table) > 5000 or any(None in row or None in row.values() for row in table):
                raise ValueError("Metadata has inconsistent columns or more than 5,000 rows.")
    else:
        raise ValueError("Use CSV, TSV or XLSX metadata.")
    if not fields or "" in fields or len(set(fields)) != len(fields):
        raise ValueError("Metadata column headers must be distinct and nonempty.")
    return fields, table


def _join_rows(known, table, mapping):
    matched, errors = [], []
    ranges = defaultdict(list)
    for i, raw in enumerate(table, 2):
        row = {key: raw.get(col, "").strip() for key, col in mapping.items()}
        if not any(row.values()):
            continue
        key = tuple(row[c] for c in KEYS)
        record = known.get(key)
        try:
            if not record:
                raise ValueError("Participant/session/recording key is unmatched.")
            if row["condition"].lower() == "unlabeled":
                row["condition"] = ""
            if not row["condition"] and not row["score"]:
                raise ValueError("Condition or collected score is missing.")
            _review_text(row["source"], "retrospective metadata provenance")
            if row["condition"]:
                _review_text(row["condition"], "condition", 80)
            ranged = bool(row["start_s"] or row["end_s"])
            start, end = None, None
            if ranged:
                if row["timing_basis"] != "recording_relative_seconds" or not row["timezone"]:
                    raise ValueError("Time ranges require recording-relative seconds and documented timezone/basis.")
                start, end = float(row["start_s"]), float(row["end_s"])
                if not 0 <= start < end <= record["duration_s"]:
                    raise ValueError("Time range is outside the verified recording duration.")
            left, right = (start, end) if ranged else (0, record["duration_s"])
            if any(left < b and a < right for a, b in ranges[key]):
                raise ValueError("Duplicate or overlapping recording conditions.")
            score = float(row["score"]) if row["score"] else None
            if score is not None and (not math.isfinite(score) or not all(row[c] for c in ("score_unit", "score_scale", "scale_direction"))):
                raise ValueError("A finite collected score requires units, scale and direction.")
        except ValueError as exc:
            errors.append({"row": i, "reason": str(exc)})
            continue
        ranges[key].append((left, right))
        matched.append({**row, "start_s": start, "end_s": end, "score": score})
    return matched, errors
