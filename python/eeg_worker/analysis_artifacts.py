"""Versioned, atomically persisted Automatic Analysis JSON artifacts for cleaning, QEEG, and EDA."""

from __future__ import annotations

import hashlib
import json
import math
import os
import tempfile
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

SCHEMA_VERSION = "1.0"
DEFAULT_LIMITATIONS = [
    "Research interpretation, not a clinical diagnosis.",
    "Sensor-space EEG metrics do not localize cortical sources or establish clinical pathology.",
]


def _is_finite(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def _sanitize_json(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {str(k): _sanitize_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_sanitize_json(v) for v in obj]
    if isinstance(obj, float):
        return round(obj, 6) if math.isfinite(obj) else None
    return obj


def _canonical_sha256(payload: Any) -> str:
    raw = json.dumps(_sanitize_json(payload), sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> str:
    path.parent.mkdir(parents=True, exist_ok=True)
    clean = _sanitize_json(payload)
    encoded = (json.dumps(clean, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")
    digest = hashlib.sha256(encoded).hexdigest()
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(encoded)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise
    return digest


def validate_analysis_artifact(artifact: dict[str, Any]) -> dict[str, Any]:
    """Validate versioned analysis JSON before durable commit (rejects NaN/Inf, duplicate IDs, missing units)."""
    if not isinstance(artifact, dict):
        raise TypeError("Analysis artifact must be a JSON object.")
    if artifact.get("schema_version") != SCHEMA_VERSION:
        raise ValueError(f"Unsupported analysis schema_version: {artifact.get('schema_version')!r}")
    if not str(artifact.get("analysis_id") or "").strip():
        raise ValueError("Analysis artifact missing analysis_id.")
    if not str(artifact.get("revision") or "").strip():
        raise ValueError("Analysis artifact missing revision hash.")
    scope = artifact.get("scope")
    if not isinstance(scope, dict) or scope.get("kind") not in {"recording", "cohort"}:
        raise ValueError("Analysis artifact requires scope.kind in {'recording', 'cohort'}.")

    seen_ids: set[str] = set()
    for entry in artifact.get("evidence") or []:
        eid = str(entry.get("id") or "").strip()
        if not eid:
            raise ValueError("Evidence item missing id.")
        if eid in seen_ids:
            raise ValueError(f"Duplicate evidence id '{eid}'.")
        seen_ids.add(eid)
        val = entry.get("value")
        if val is not None and isinstance(val, float) and not math.isfinite(val):
            raise ValueError(f"Non-finite evidence value for '{eid}'.")
        if not str(entry.get("unit") or "").strip():
            raise ValueError(f"Evidence item '{eid}' missing unit.")

    # Ensure strictly JSON-finite serialization (no NaN / Infinity anywhere)
    json.dumps(artifact, allow_nan=False)
    return artifact


def _analysis_dir(root_dir: Path, analysis_id: str) -> Path:
    safe_id = "".join(ch if ch.isalnum() or ch in {"-", "_"} else "_" for ch in analysis_id.strip()) or "analysis"
    return Path(root_dir) / "analyses" / safe_id


def _update_manifest(
    bundle_dir: Path,
    *,
    analysis_id: str,
    kind: str,
    source_hash: str | None,
    artifact_file: str,
    artifact_sha256: str,
    revision: str,
    extra: dict[str, Any] | None = None,
) -> Path:
    manifest_path = bundle_dir / "manifest.json"
    existing: dict[str, Any] = {}
    if manifest_path.is_file():
        try:
            existing = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            existing = {}

    artifacts = dict(existing.get("artifacts") or {})
    artifacts[artifact_file] = {"sha256": artifact_sha256, "kind": kind, "revision": revision}
    revisions = list(existing.get("revisions") or [])
    if revision not in revisions:
        revisions.append(revision)

    manifest = {
        "schema_version": SCHEMA_VERSION,
        "analysis_id": analysis_id,
        "latest_revision": revision,
        "revisions": revisions[-20:],
        "source_hash": source_hash or existing.get("source_hash"),
        "updated_at": datetime.now(UTC).isoformat(),
        "artifacts": artifacts,
        "limitations": DEFAULT_LIMITATIONS,
        **(extra or {}),
    }
    _atomic_write_json(manifest_path, manifest)
    return manifest_path


def _build_deterministic_summary(artifact: dict[str, Any]) -> dict[str, Any]:
    scope = artifact.get("scope") or {}
    proc = artifact.get("processing") or {}
    qc = artifact.get("qc") or {}
    evidence = artifact.get("evidence") or []
    bands = artifact.get("bands") or []

    key_metrics = [
        {
            "id": e["id"],
            "metric": e["metric"],
            "value": e["value"],
            "unit": e["unit"],
            "channel_or_region": e.get("channel_or_region"),
        }
        for e in evidence
        if _is_finite(e.get("value"))
    ][:8]

    en_lines: list[str] = []
    id_lines: list[str] = []
    if bands:
        avail = [b for b in bands if b.get("status") != "unavailable"]
        if avail:
            top = max(avail, key=lambda b: float(b.get("mean_uv2") or -1.0))
            if _is_finite(top.get("mean_uv2")):
                en_lines.append(
                    f"Highest measured mean band power is {top['name']} ({top['fmin_hz']}–{top['fmax_hz']} Hz) at {round(float(top['mean_uv2']), 2)} µV²."
                )
                id_lines.append(
                    f"Daya rata-rata terbesar terukur pada pita {top['name']} ({top['fmin_hz']}–{top['fmax_hz']} Hz) sebesar {round(float(top['mean_uv2']), 2)} µV²."
                )
    if _is_finite(qc.get("retained_epochs")):
        en_lines.append(f"Quality control retained {int(qc['retained_epochs'])} epochs ({qc.get('status', 'unknown')}).")
        id_lines.append(f"Kontrol kualitas mempertahankan {int(qc['retained_epochs'])} epoch ({qc.get('status', 'unknown')}).")
    if not en_lines:
        en_lines.append(f"Deterministic {scope.get('kind', 'recording')} summary saved at {proc.get('sampling_hz') or '?'} Hz.")
        id_lines.append(f"Ringkasan deterministik {scope.get('kind', 'recording')} tersimpan pada {proc.get('sampling_hz') or '?'} Hz.")

    return {
        "schema_version": SCHEMA_VERSION,
        "analysis_id": artifact["analysis_id"],
        "revision": artifact["revision"],
        "generated_without_llm": True,
        "summary_en": " ".join(en_lines),
        "summary_id": " ".join(id_lines),
        "key_metrics": key_metrics,
        "comparisons": artifact.get("comparisons") or [],
        "limitations": artifact.get("limitations") or DEFAULT_LIMITATIONS,
    }


def write_cleaning_analysis(
    root_dir: Path,
    *,
    analysis_id: str,
    recording_id: str,
    manifest: dict[str, Any],
    result: dict[str, Any],
    source_hash: str | None = None,
) -> Path:
    """Persist automatic cleaning_summary.json + deterministic_summary.json after preprocessing."""
    qc = manifest.get("qc_summary") or result.get("qc_summary") or {}
    evidence: list[dict[str, Any]] = [
        {
            "id": "EV-CLEAN-RETAINED-EPOCHS",
            "metric": "retained_epochs",
            "value": int(result.get("n_retained_epochs") or 0),
            "unit": "epochs",
            "aggregation": "count",
            "channel_or_region": "all",
            "time_scope": "full_recording",
            "method": "mne_epoch_qc",
            "qc_status": "pass" if qc.get("qc_passed") else "review",
            "source_artifact": "preprocessing_manifest.json",
            "row_pointer": "n_retained_epochs",
        },
        {
            "id": "EV-CLEAN-RETENTION-PCT",
            "metric": "epoch_retention_percent",
            "value": round(float(result.get("retention_pct") or 0.0), 2),
            "unit": "%",
            "aggregation": "percentage",
            "channel_or_region": "all",
            "time_scope": "full_recording",
            "method": "mne_epoch_qc",
            "qc_status": "pass" if qc.get("qc_passed") else "review",
            "source_artifact": "preprocessing_manifest.json",
            "row_pointer": "retention_pct",
        },
    ]
    if _is_finite(result.get("notch_attenuation_db")):
        evidence.append(
            {
                "id": "EV-CLEAN-NOTCH-DB",
                "metric": "notch_attenuation_db",
                "value": round(float(result["notch_attenuation_db"]), 3),
                "unit": "dB",
                "aggregation": "mean",
                "channel_or_region": "all_good",
                "time_scope": "first_30s",
                "method": "welch_notch_ratio",
                "qc_status": "pass",
                "source_artifact": "preprocessing_manifest.json",
                "row_pointer": "notch_attenuation_db",
            }
        )

    body: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "analysis_id": analysis_id,
        "source_hash": source_hash or result.get("npy_sha256"),
        "scope": {
            "kind": "recording",
            "recording_id": recording_id,
            "participant_id": manifest.get("participant_id"),
            "session_id": manifest.get("session_id"),
            "condition": None,
            "start_s": 0.0,
            "end_s": None,
        },
        "processing": {
            "sampling_hz": manifest.get("sfreq_hz"),
            "reference": manifest.get("reference_applied"),
            "montage_id": None,
            "passband_hz": manifest.get("effective_passband_hz"),
            "psd_method": None,
            "config_hash": _canonical_sha256(manifest.get("config") or {}),
            "notch_hz": manifest.get("notch_applied_hz"),
            "ica_applied": bool(manifest.get("ica_applied")),
        },
        "qc": {
            "status": "pass" if qc.get("qc_passed") else "review",
            "retained_epochs": int(result.get("n_retained_epochs") or 0),
            "total_epochs": int(result.get("n_total_epochs") or 0),
            "excluded_channels": list(qc.get("bad_channels") or []),
        },
        "bands": [],
        "channel_power": [],
        "regional_summaries": [],
        "comparisons": [],
        "statistical_tests": [],
        "map_scale": None,
        "evidence": evidence,
        "limitations": list(DEFAULT_LIMITATIONS),
        "artifact_refs": [
            {"name": "preprocessing_manifest.json", "path": str(result.get("manifest_path") or ""), "sha256": None},
            {"name": "epochs.npy", "path": str(result.get("epochs_npy_path") or ""), "sha256": result.get("npy_sha256")},
        ],
    }
    body["revision"] = _canonical_sha256(body)
    validate_analysis_artifact(body)

    bundle_dir = _analysis_dir(root_dir, analysis_id)
    out_path = bundle_dir / "cleaning_summary.json"
    sha = _atomic_write_json(out_path, body)
    _atomic_write_json(bundle_dir / "deterministic_summary.json", _build_deterministic_summary(body))
    _update_manifest(
        bundle_dir,
        analysis_id=analysis_id,
        kind="cleaning",
        source_hash=body["source_hash"],
        artifact_file="cleaning_summary.json",
        artifact_sha256=sha,
        revision=body["revision"],
    )
    return out_path


def write_qeeg_analysis(
    root_dir: Path,
    *,
    analysis_id: str,
    evidence_manifest: dict[str, Any],
    rows: list[dict[str, Any]],
    source_folder: Path,
) -> Path:
    """Persist automatic qeeg_analysis.json + deterministic_summary.json after QEEG publishing."""
    inputs = evidence_manifest.get("inputs") or [{}]
    first = inputs[0] if inputs else {}
    ident = first.get("identity") or {}
    spectral = first.get("spectral") or {}
    montage = first.get("montage") or {}
    proc = first.get("processing") or {}
    settings = evidence_manifest.get("settings") or {}
    bands_cfg = settings.get("bands") or {}
    panels = evidence_manifest.get("panels") or []

    band_entries: list[dict[str, Any]] = []
    evidence: list[dict[str, Any]] = []
    band_means: dict[str, float] = {}
    band_rel_means: dict[str, float] = {}
    for band_name, bounds in bands_cfg.items():
        b_rows = [r for r in rows if str(r.get("band")) == band_name and str(r.get("role") or "") != "After − Before"]
        abs_vals = [float(r["absolute_uv2"]) for r in b_rows if _is_finite(r.get("absolute_uv2"))]
        rel_vals = [float(r["relative_percent"]) for r in b_rows if _is_finite(r.get("relative_percent"))]
        mean_abs = round(sum(abs_vals) / len(abs_vals), 4) if abs_vals else None
        mean_rel = round(sum(rel_vals) / len(rel_vals), 3) if rel_vals else None
        status = "available" if mean_abs is not None else "unavailable"
        band_entries.append(
            {
                "name": band_name,
                "fmin_hz": float(bounds[0]),
                "fmax_hz": float(bounds[1]),
                "relative_denominator_hz": spectral.get("effective_reference_hz"),
                "mean_uv2": mean_abs,
                "mean_relative_percent": mean_rel,
                "status": status,
            }
        )
        b_key = "".join(ch for ch in band_name.upper() if ch.isalnum())
        if mean_abs is not None:
            band_means[band_name] = mean_abs
            evidence.append(
                {
                    "id": f"EV-QEEG-{b_key}-ABS",
                    "metric": f"{band_name.lower()}_abs_uv2",
                    "value": mean_abs,
                    "unit": "µV²",
                    "aggregation": "mean_across_mapped_channels",
                    "channel_or_region": "mapped_scalp",
                    "time_scope": str(first.get("time_range_s") or "full_retained"),
                    "method": str(spectral.get("method") or "MNE Welch"),
                    "qc_status": "pass",
                    "source_artifact": "band_power.csv",
                    "row_pointer": f"band={band_name}",
                }
            )
        if mean_rel is not None:
            band_rel_means[band_name] = mean_rel
            evidence.append(
                {
                    "id": f"EV-QEEG-{b_key}-REL",
                    "metric": f"{band_name.lower()}_rel_pct",
                    "value": mean_rel,
                    "unit": "%",
                    "aggregation": "mean_across_mapped_channels",
                    "channel_or_region": "mapped_scalp",
                    "time_scope": str(first.get("time_range_s") or "full_retained"),
                    "method": str(spectral.get("method") or "MNE Welch"),
                    "qc_status": "pass",
                    "source_artifact": "band_power.csv",
                    "row_pointer": f"band={band_name}",
                }
            )

    comparisons: list[dict[str, Any]] = []
    if len(band_means) >= 2:
        ordered = sorted(band_means.items(), key=lambda kv: kv[1], reverse=True)
        top_b, top_v = ordered[0]
        sec_b, sec_v = ordered[1]
        comparisons.append(
            {
                "kind": "band_dominance",
                "target": top_b,
                "comparator": sec_b,
                "direction": "higher" if top_v > sec_v else "equal",
                "difference": round(top_v - sec_v, 4),
                "unit": "µV²",
                "observation_ids": [
                    f"EV-QEEG-{''.join(c for c in top_b.upper() if c.isalnum())}-ABS",
                    f"EV-QEEG-{''.join(c for c in sec_b.upper() if c.isalnum())}-ABS",
                ],
            }
        )

    first_panel = panels[0] if panels else None
    map_scale = (
        {
            "normalization": first_panel.get("normalization", "Normalize"),
            "vmin": first_panel.get("limits", [None, None])[0],
            "vmax": first_panel.get("limits", [None, None])[1],
            "colormap": first_panel.get("colormap", "viridis"),
            "color_scale_mode": first_panel.get("color_scale", settings.get("color_scale", "independent")),
            "extrapolation": (evidence_manifest.get("interpolation") or {}).get("extrapolate", "head"),
            "coordinate_source": montage.get("source"),
            "constant_field": bool(first_panel.get("constant_field", False)),
        }
        if first_panel
        else None
    )

    time_range = first.get("time_range_s") or [None, None]
    body: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "analysis_id": analysis_id,
        "source_hash": first.get("source_sha256"),
        "scope": {
            "kind": "recording",
            "recording_id": ident.get("recording_id"),
            "participant_id": ident.get("participant_id"),
            "session_id": ident.get("session_id"),
            "condition": ident.get("condition"),
            "start_s": time_range[0],
            "end_s": time_range[1],
        },
        "processing": {
            "sampling_hz": spectral.get("rate_hz"),
            "reference": spectral.get("applied_reference"),
            "montage_id": montage.get("source"),
            "montage_reviewer": montage.get("reviewer"),
            "passband_hz": proc.get("effective_passband_hz"),
            "psd_method": spectral.get("method"),
            "config_hash": evidence_manifest.get("fingerprint"),
        },
        "qc": {
            "status": "review" if evidence_manifest.get("issue") else "pass",
            "retained_epochs": proc.get("n_retained_epochs"),
            "excluded_channels": sorted((first.get("excluded_channels") or {}).keys()),
        },
        "bands": band_entries,
        "channel_power": [
            {
                "channel": r.get("channel"),
                "band": r.get("band"),
                "role": r.get("role"),
                "absolute_uv2": round(float(r["absolute_uv2"]), 4) if _is_finite(r.get("absolute_uv2")) else None,
                "relative_percent": round(float(r["relative_percent"]), 3) if _is_finite(r.get("relative_percent")) else None,
                "log_power_db": round(float(r["log_power_db"]), 4) if _is_finite(r.get("log_power_db")) else None,
                "status": r.get("status", "ok"),
            }
            for r in rows[:256]
        ],
        "regional_summaries": [],
        "comparisons": comparisons,
        "statistical_tests": [],
        "map_scale": map_scale,
        "evidence": evidence,
        "limitations": [
            *DEFAULT_LIMITATIONS,
            str(evidence_manifest.get("normative") or "Normative Z-scores require an external validated reference database."),
        ],
        "artifact_refs": [
            {"name": name, "path": str(source_folder / name), "sha256": sha}
            for name, sha in (evidence_manifest.get("artifacts") or {}).items()
        ],
    }
    body["revision"] = _canonical_sha256(body)
    validate_analysis_artifact(body)

    bundle_dir = _analysis_dir(root_dir, analysis_id)
    out_path = bundle_dir / "qeeg_analysis.json"
    sha = _atomic_write_json(out_path, body)
    _atomic_write_json(bundle_dir / "deterministic_summary.json", _build_deterministic_summary(body))
    _update_manifest(
        bundle_dir,
        analysis_id=analysis_id,
        kind="qeeg",
        source_hash=body["source_hash"],
        artifact_file="qeeg_analysis.json",
        artifact_sha256=sha,
        revision=body["revision"],
    )
    return out_path


def write_batch_qeeg_cohort_analysis(
    root_dir: Path,
    *,
    analysis_id: str,
    run_dir: Path,
    outcome_items: list[dict[str, Any]],
) -> Path:
    """Persist cohort qeeg_analysis.json aggregating strictly comparable eligible participants."""
    included_records: list[dict[str, Any]] = []
    excluded_records: list[dict[str, Any]] = []
    band_values: dict[str, list[float]] = {}
    passbands: set[str] = set()

    for item in outcome_items:
        idx = item.get("item")
        status = str(item.get("status") or "")
        item_dir = run_dir / f"item-{idx}"
        analysis_file = item_dir / "analyses" / f"{run_dir.name}-item-{idx}" / "qeeg_analysis.json"
        if status != "MAPPED" or not analysis_file.is_file():
            excluded_records.append({"item": idx, "label": item.get("label"), "status": status, "issue": item.get("issue")})
            continue
        item_data = json.loads(analysis_file.read_text(encoding="utf-8"))
        pb = str((item_data.get("processing") or {}).get("passband_hz") or "unknown")
        passbands.add(pb)
        included_records.append(
            {
                "item": idx,
                "participant_id": (item_data.get("scope") or {}).get("participant_id"),
                "recording_id": (item_data.get("scope") or {}).get("recording_id"),
                "passband_hz": (item_data.get("processing") or {}).get("passband_hz"),
                "revision": item_data.get("revision"),
            }
        )
        for b in item_data.get("bands") or []:
            if _is_finite(b.get("mean_uv2")):
                band_values.setdefault(str(b["name"]), []).append(float(b["mean_uv2"]))

    comparable = len(passbands) <= 1 and len(included_records) > 0
    cohort_bands: list[dict[str, Any]] = []
    evidence: list[dict[str, Any]] = [
        {
            "id": "EV-COHORT-INCLUDED",
            "metric": "included_participants",
            "value": len(included_records),
            "unit": "participants",
            "aggregation": "count",
            "channel_or_region": "cohort",
            "time_scope": "batch",
            "method": "batch_qeeg",
            "qc_status": "pass" if comparable else "review",
            "source_artifact": "outcome.json",
            "row_pointer": "included",
        },
        {
            "id": "EV-COHORT-EXCLUDED",
            "metric": "excluded_participants",
            "value": len(excluded_records),
            "unit": "participants",
            "aggregation": "count",
            "channel_or_region": "cohort",
            "time_scope": "batch",
            "method": "batch_qeeg",
            "qc_status": "review" if excluded_records else "pass",
            "source_artifact": "outcome.json",
            "row_pointer": "excluded",
        },
    ]
    if comparable:
        for b_name, vals in band_values.items():
            mean_val = round(sum(vals) / len(vals), 4)
            cohort_bands.append({"name": b_name, "fmin_hz": None, "fmax_hz": None, "mean_uv2": mean_val, "n_participants": len(vals), "status": "available"})
            b_key = "".join(c for c in b_name.upper() if c.isalnum())
            evidence.append(
                {
                    "id": f"EV-COHORT-{b_key}-MEAN",
                    "metric": f"cohort_{b_name.lower()}_mean_uv2",
                    "value": mean_val,
                    "unit": "µV²",
                    "aggregation": "grand_mean_participants",
                    "channel_or_region": "cohort_mapped",
                    "time_scope": "batch",
                    "method": "batch_qeeg_comparable",
                    "qc_status": "pass",
                    "source_artifact": "outcome.json",
                    "row_pointer": f"band={b_name}",
                }
            )

    limitations = list(DEFAULT_LIMITATIONS)
    if not comparable and included_records:
        limitations.append("Cohort grand averages omitted because participants have differing filter passbands.")
    if excluded_records:
        limitations.append(f"{len(excluded_records)} recording(s) failed or required review and were excluded from cohort averages.")

    body: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "analysis_id": analysis_id,
        "source_hash": _canonical_sha256(included_records),
        "scope": {"kind": "cohort", "participant_id": None, "session_id": None, "condition": None, "start_s": None, "end_s": None},
        "processing": {"sampling_hz": None, "reference": None, "montage_id": None, "passband_hz": sorted(passbands), "psd_method": "MNE Welch", "config_hash": None},
        "qc": {"status": "pass" if comparable and not excluded_records else "review", "retained_epochs": None, "excluded_channels": []},
        "bands": cohort_bands,
        "channel_power": [],
        "regional_summaries": [],
        "comparisons": [],
        "statistical_tests": [],
        "map_scale": None,
        "included_recordings": included_records,
        "excluded_recordings": excluded_records,
        "comparable_cohort": comparable,
        "evidence": evidence,
        "limitations": limitations,
        "artifact_refs": [{"name": "outcome.json", "path": str(run_dir / "outcome.json"), "sha256": None}],
    }
    body["revision"] = _canonical_sha256(body)
    validate_analysis_artifact(body)

    bundle_dir = _analysis_dir(root_dir, analysis_id)
    out_path = bundle_dir / "qeeg_analysis.json"
    sha = _atomic_write_json(out_path, body)
    _atomic_write_json(bundle_dir / "deterministic_summary.json", _build_deterministic_summary(body))
    _update_manifest(
        bundle_dir,
        analysis_id=analysis_id,
        kind="batch_qeeg",
        source_hash=body["source_hash"],
        artifact_file="qeeg_analysis.json",
        artifact_sha256=sha,
        revision=body["revision"],
    )
    return out_path


def write_eda_analysis(
    root_dir: Path,
    *,
    analysis_id: str,
    recording_id: str,
    eda: dict[str, Any],
    correlation: dict[str, Any] | None = None,
    statistical_test: dict[str, Any] | None = None,
    source_hash: str | None = None,
) -> Path:
    """Persist automatic eda_analysis.json + deterministic_summary.json after EDA/Correlation/Stats."""
    evidence: list[dict[str, Any]] = [
        {
            "id": "EV-EDA-CHANNELS",
            "metric": "analyzed_channels",
            "value": int(eda.get("n_channels") or 0),
            "unit": "channels",
            "aggregation": "count",
            "channel_or_region": "all",
            "time_scope": f"{eda.get('window_start_s', 0)}-{eda.get('window_end_s', 0)}s",
            "method": "descriptive_eda",
            "qc_status": "pass",
            "source_artifact": "eda_analysis.json",
            "row_pointer": "n_channels",
        }
    ]
    if correlation and _is_finite(correlation.get("n_pairs")):
        evidence.append(
            {
                "id": "EV-CORR-PAIRS",
                "metric": "channel_pairs",
                "value": int(correlation["n_pairs"]),
                "unit": "pairs",
                "aggregation": "count",
                "channel_or_region": "sensor_pairs",
                "time_scope": f"{correlation.get('window_start_s', 0)}-{correlation.get('window_end_s', 0)}s",
                "method": str(correlation.get("method") or "pearson"),
                "qc_status": "pass",
                "source_artifact": "eda_analysis.json",
                "row_pointer": "correlation.n_pairs",
            }
        )
    stat_list: list[dict[str, Any]] = []
    if statistical_test:
        stat_list.append(statistical_test)
        if _is_finite(statistical_test.get("p_adjusted")):
            evidence.append(
                {
                    "id": "EV-STAT-P-ADJ",
                    "metric": "p_adjusted",
                    "value": round(float(statistical_test["p_adjusted"]), 6),
                    "unit": "p",
                    "aggregation": "participant_level",
                    "channel_or_region": "cohort",
                    "time_scope": "study",
                    "method": str(statistical_test.get("test_name") or statistical_test.get("design") or "test"),
                    "qc_status": "pass",
                    "source_artifact": "eda_analysis.json",
                    "row_pointer": "statistical_tests[0].p_adjusted",
                }
            )

    body: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "analysis_id": analysis_id,
        "source_hash": source_hash,
        "scope": {
            "kind": "recording",
            "recording_id": recording_id,
            "participant_id": None,
            "session_id": None,
            "condition": None,
            "start_s": eda.get("window_start_s"),
            "end_s": eda.get("window_end_s"),
        },
        "processing": {
            "sampling_hz": eda.get("sfreq_hz"),
            "reference": None,
            "montage_id": None,
            "passband_hz": None,
            "psd_method": None,
            "config_hash": None,
        },
        "qc": {
            "status": "pass",
            "retained_epochs": None,
            "excluded_channels": list((correlation or {}).get("excluded_or_bad_channels") or []),
        },
        "bands": [],
        "channel_power": [],
        "regional_summaries": [],
        "comparisons": [],
        "statistical_tests": stat_list,
        "map_scale": None,
        "evidence": evidence,
        "limitations": [
            *DEFAULT_LIMITATIONS,
            "Sensor-space correlation reflects amplitude/rank co-variation, not causal neural connectivity.",
        ],
        "artifact_refs": [],
    }
    body["revision"] = _canonical_sha256(body)
    validate_analysis_artifact(body)

    bundle_dir = _analysis_dir(root_dir, analysis_id)
    out_path = bundle_dir / "eda_analysis.json"
    sha = _atomic_write_json(out_path, body)
    _atomic_write_json(bundle_dir / "deterministic_summary.json", _build_deterministic_summary(body))
    _update_manifest(
        bundle_dir,
        analysis_id=analysis_id,
        kind="eda",
        source_hash=source_hash,
        artifact_file="eda_analysis.json",
        artifact_sha256=sha,
        revision=body["revision"],
    )
    return out_path
