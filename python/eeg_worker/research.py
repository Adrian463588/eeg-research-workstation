"""Single worker entry point for local Research Workbench operations."""

from __future__ import annotations

import base64
import hashlib
import re
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import pandas as pd

from .batch_sources import local_path
from .importer import compute_sha256
from .research_analysis import _rows, analyze, catalog, trajectory
from .research_store import ResearchWorkspace, read_json, resolve_below, write_json

_RUN_ID = re.compile(r"analysis-[a-f0-9]{12}\Z")
_TABLES = {"participants", "descriptives", "correlations", "qc", "qc_reviews", "attrition", "inference", "metadata",
           "timeline_alignment", "condition_intervals", "within_recording_correlation", "within_recording_eda",
           "segment_index", "mean_tests", "anova_results"}


def _published(workspace, run_id):
    if not _RUN_ID.fullmatch(run_id):
        raise ValueError("Choose a published analysis run.")
    journal = [e for e in workspace.log("published") if e["subject"] == run_id]
    if not journal:
        raise ValueError("Analysis run has not been published.")
    path = resolve_below(workspace.root, f"runs/{run_id}/evidence")
    manifest = resolve_below(path, "evidence_manifest.json")
    if compute_sha256(manifest) != journal[-1]["payload"]["manifest_sha256"]:
        raise ValueError("Evidence manifest checksum changed.")
    return path, read_json(manifest), journal[-1]["payload"]["manifest_sha256"]


def _verified(path, manifest, name):
    file = resolve_below(path, name)
    if "/" in name or compute_sha256(file) != manifest["artifacts"].get(name):
        raise ValueError("Evidence artifact checksum changed.")
    return file


def _result(workspace, run_id):
    path, manifest, digest = _published(workspace, run_id)
    reviews = [e for e in workspace.log("report") if e["subject"] == run_id]
    summary = read_json(_verified(path, manifest, "narrative.json"))
    private = resolve_below(path.parent, "diagnostics.json")
    if compute_sha256(private) != manifest["private_diagnostics_sha256"]:
        raise ValueError("Diagnostics checksum changed.")
    return {"run_id": run_id, "manifest_sha256": digest, "figures": manifest["figures"],
            "tables": sorted(name for name in _TABLES if f"{name}.csv" in manifest["artifacts"]),
            "report_status": reviews[-1]["payload"]["decision"] if reviews else "DRAFT",
            "report_reviews": reviews, "inference": read_json(private), **summary}


def _run(workspace, request, progress):
    from .research_export import build_pack

    result = analyze(workspace, request, progress)
    size = len(result["included"])
    if progress:
        progress({"stage": "publication", "completed": size, "total": size + 2, "message": "Rendering figures and exporting evidence"})
    folder = workspace.root / "runs"
    folder.mkdir(exist_ok=True)
    folder = resolve_below(workspace.root, "runs")
    name = "analysis-" + uuid4().hex[:12]
    with TemporaryDirectory(prefix=".analysis-", dir=folder) as temp:
        stage = Path(temp) / "publish"
        stage.mkdir()
        manifest = build_pack(stage / "evidence", workspace, result)
        write_json(stage / "diagnostics.json", result["inference"])
        write_json(stage / "replay.json", {"action": "run", "workspace": str(workspace.root),
                   "review_log_max_id": manifest["review_log_max_id"], **result["plan"]})
        manifest["private_diagnostics_sha256"] = compute_sha256(stage / "diagnostics.json")
        manifest["private_replay_sha256"] = compute_sha256(stage / "replay.json")
        target = stage / "evidence" / "evidence_manifest.json"
        write_json(target, manifest)
        sha = compute_sha256(target)
        stage.rename(folder / name)
    workspace.append("published", name, "workbench", {"manifest_sha256": sha})
    if progress:
        progress({"stage": "published", "completed": size + 2, "total": size + 2, "message": "Evidence published"})
    return _result(workspace, name)


def _share(workspace, request, path, manifest, digest):
    destination = local_path(Path(request["destination"])).resolve()
    if destination.is_relative_to(workspace.batch_dir) or destination.is_relative_to(workspace.root):
        raise ValueError("Select an export folder outside the original batch and research workspace.")
    destination.mkdir(parents=True, exist_ok=True)
    result = _result(workspace, request["run_id"])
    name = f"{request['run_id']}-evidence-{uuid4().hex[:8]}"
    with TemporaryDirectory(prefix=".export-", dir=destination) as temp:
        stage = Path(temp) / name
        stage.mkdir()
        for filename, expected in manifest["artifacts"].items():
            target = stage / filename
            shutil.copyfile(_verified(path, manifest, filename), target)
            if compute_sha256(target) != expected:
                raise ValueError("Evidence changed while it was being exported.")
        shutil.copyfile(path / "evidence_manifest.json", stage / "evidence_manifest.json")
        if compute_sha256(stage / "evidence_manifest.json") != digest:
            raise ValueError("Manifest changed while it was being exported.")
        review = result["report_reviews"][-1] if result["report_reviews"] else None
        signoff = {"decision": result["report_status"], "manifest_sha256": digest}
        if review:
            signoff["reviewed_at"] = review["recorded_at"]
            signoff["reviewer_sha256"] = hashlib.sha256(review["reviewer"].encode()).hexdigest()
        write_json(stage / "report_review.json", signoff)
        target = destination / name
        stage.rename(target)
    return {"path": str(target), "manifest_sha256": digest, "artifacts": len(manifest["artifacts"])}


def execute(request, progress=None):
    action = request["action"]
    if action == "experiment_overview":
        from .experiment import overview

        return overview(request["sources"], progress)
    if action in {"timeline_discover", "timeline_workbook"}:
        from .timeline_workbook import discover, inspect_workbook

        if action == "timeline_discover" and progress:
            progress({"stage": "discover", "completed": 0, "total": 1, "message": "Inspecting local archive and workbook inventories"})
        return discover(request["sources"]) if action == "timeline_discover" else inspect_workbook(request)
    if action == "create":
        if progress:
            progress({"stage": "verify", "completed": 0, "total": 1, "message": "Verifying batch manifests and artifact checksums"})
        return ResearchWorkspace.create(request["batch"], request["destination"]).overview()
    workspace = ResearchWorkspace(request["workspace"])
    if action == "overview":
        return workspace.overview()
    if action == "metadata":
        return workspace.metadata(request)
    if action == "clinical_score":
        return workspace.clinical_score(request)
    if action == "qc":
        return workspace.qc(request)
    if action == "qc_many":
        return workspace.review_many(request)
    if action == "catalog":
        return {"features": catalog(workspace.overview()["features"])}
    if action == "trajectory":
        return trajectory(workspace, request)
    if action == "dataset_unlabeled":
        from .research_dataset import export_unlabeled

        return export_unlabeled(workspace, request["destination"], progress)
    if action == "experiment_export":
        from .experiment_export import export_experiment

        return export_experiment(workspace, request, progress)
    if action == "external_predict":
        from .external_validation import predict_external

        return predict_external(workspace, request, progress)
    if action == "experiment_training_dataset":
        from .experiment_training import phase_snapshot

        return phase_snapshot(workspace, request, progress)
    if action in {"timeline_markers", "timeline_review", "timeline_open", "timeline_candidates"}:
        from .timeline import (
            active_timelines,
            candidates,
            marker_catalog,
            review_alignment,
        )

        if action == "timeline_markers":
            observed = marker_catalog(workspace, request["recording_id"])
            return {**observed, "marker_count": len(observed["markers"]), "markers": observed["markers"][:500],
                    "breaks": observed["breaks"][:500]}
        if action == "timeline_candidates":
            return {"matches": candidates(workspace, request["key"])}
        if action == "timeline_open":
            entry = active_timelines(workspace.log()).get(request["recording_id"])
            if not entry:
                return {"review": None}
            allowed = ("source_row", "condition", "start_s", "end_s", "start_sample", "end_sample")
            return {"review": {"id": entry["id"], "payload": {"intervals": [
                {key: row[key] for key in allowed} for row in entry["payload"]["intervals"][:500]]}}}
        return review_alignment(workspace, request)
    if action in {"timeline_signal", "timeline_segments"}:
        from .timeline_signal import export_segments, inspect_signal

        return (inspect_signal if action == "timeline_signal" else export_segments)(workspace, request, progress=progress)
    if action == "run":
        return _run(workspace, request, progress)
    if action not in {"result", "figure", "table", "review_report", "share"}:
        raise ValueError("Unknown research operation.")
    run_id = request["run_id"]
    if action == "result":
        return _result(workspace, run_id)
    path, manifest, digest = _published(workspace, run_id)
    if action == "review_report":
        decision = request["decision"]
        if decision not in {"DRAFT", "REVIEW_REQUIRED", "APPROVED"} or request["manifest_sha256"] != digest:
            raise ValueError("Review the selected version before saving a sign-off decision.")
        from .research_store import _review_text
        workspace.append("report", run_id, request["actor"], {"decision": decision, "manifest_sha256": digest,
                         "reason": _review_text(request["reason"], "review reason")})
        return _result(workspace, run_id)
    if action == "share":
        return _share(workspace, request, path, manifest, digest)
    if action == "figure":
        item = next((f for f in manifest["figures"] if f["id"] == request["id"]), None)
        if not item:
            raise ValueError("Figure is unavailable for this analysis run.")
        file = _verified(path, manifest, item["png"])
        if file.stat().st_size > 2_000_000:
            raise ValueError("Preview exceeds the desktop limit. Export the full-resolution evidence pack.")
        return {"id": item["id"], "image": "data:image/png;base64," + base64.b64encode(file.read_bytes()).decode("ascii")}
    table = request["name"]
    if table not in _TABLES:
        raise ValueError("Choose a published evidence table.")
    file = _verified(path, manifest, f"{table}.csv")
    offset = max(0, int(request.get("offset", 0)))
    frame = pd.read_csv(file)
    return {"columns": list(frame.columns), "rows": _rows(frame.iloc[offset:offset + 50]), "total": len(frame), "offset": offset}
