"""Read-only verified EvidenceAdapter translating QEEG, Statistics/EDA, Features & ML artifacts into immutable EV-* packets."""

from __future__ import annotations

import hashlib
import json
import math
import re
from pathlib import Path
from typing import Any

_INJECTION_PATTERNS = re.compile(
    r"(ignore\s+previous|system\s*:|assistant\s*:|override\s+instructions|diagnose\s+|major\s+depressive|clinical\s+disorder)",
    re.IGNORECASE,
)


def _is_finite_num(val: Any) -> bool:
    return isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(float(val))


def _canonical_sha256(obj: Any) -> str:
    encoded = json.dumps(obj, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _sanitize_untrusted_notes(notes: list[str] | None) -> tuple[list[str], bool]:
    if not notes:
        return [], False
    clean_notes: list[str] = []
    filtered_any = False
    for raw in notes:
        text = str(raw or "").strip()
        if not text:
            continue
        if _INJECTION_PATTERNS.search(text):
            filtered_any = True
            continue
        clean_notes.append(text[:180])
    return clean_notes, filtered_any


def _extract_qeeg_refs(qeeg: dict[str, Any]) -> list[dict[str, Any]]:
    refs: list[dict[str, Any]] = []
    abs_map = qeeg.get("band_summary_uv2") or {}
    rel_map = qeeg.get("band_summary_rel_pct") or {}
    unavail = {str(b).lower() for b in (qeeg.get("unavailable_bands") or [])}

    for band in ("delta", "theta", "alpha", "beta", "gamma"):
        b_up = band.upper()
        if band in unavail or (band not in abs_map and band not in rel_map):
            refs.append(
                {
                    "id": f"EV-QEEG-{b_up}",
                    "section": "qeeg",
                    "metric": f"{band}_band_power",
                    "value": "unavailable",
                    "unit": "status",
                    "source_artifact": "qeeg_metrics.json",
                }
            )
            continue
        if _is_finite_num(abs_map.get(band)):
            refs.append(
                {
                    "id": f"EV-QEEG-{b_up}-ABS",
                    "section": "qeeg",
                    "metric": f"{band}_abs_uv2",
                    "value": round(float(abs_map[band]), 4),
                    "unit": "uV^2",
                    "source_artifact": "qeeg_metrics.json",
                }
            )
        if _is_finite_num(rel_map.get(band)):
            refs.append(
                {
                    "id": f"EV-QEEG-{b_up}-REL",
                    "section": "qeeg",
                    "metric": f"{band}_rel_pct",
                    "value": round(float(rel_map[band]), 3),
                    "unit": "%",
                    "source_artifact": "qeeg_metrics.json",
                }
            )

    if _is_finite_num(qeeg.get("n_channels_mapped")):
        refs.append(
            {
                "id": "EV-QEEG-CHANNELS",
                "section": "qeeg",
                "metric": "n_channels_mapped",
                "value": int(qeeg["n_channels_mapped"]),
                "unit": "channels",
                "source_artifact": "qeeg_metrics.json",
            }
        )
    passband = qeeg.get("passband_hz")
    if isinstance(passband, (list, tuple)) and len(passband) == 2 and all(_is_finite_num(x) for x in passband):
        refs.append(
            {
                "id": "EV-QEEG-PASSBAND-LOW",
                "section": "qeeg",
                "metric": "passband_low_hz",
                "value": round(float(passband[0]), 2),
                "unit": "Hz",
                "source_artifact": "qeeg_metrics.json",
            }
        )
        refs.append(
            {
                "id": "EV-QEEG-PASSBAND-HIGH",
                "section": "qeeg",
                "metric": "passband_high_hz",
                "value": round(float(passband[1]), 2),
                "unit": "Hz",
                "source_artifact": "qeeg_metrics.json",
            }
        )
    return refs


def _extract_stats_refs(stats: dict[str, Any]) -> list[dict[str, Any]]:
    has_numeric_stat = any(
        (_is_finite_num(stats.get(k)) and (k != "effective_n" or float(stats[k]) > 0))
        for k in ("effective_n", "statistic", "p_raw", "p_adjusted", "ci_low", "ci_high")
    )
    eff = stats.get("effect_size")
    has_effect = isinstance(eff, dict) and _is_finite_num(eff.get("value"))
    if not has_numeric_stat and not has_effect and not stats.get("pairs"):
        return []

    refs: list[dict[str, Any]] = []
    if stats.get("method"):
        refs.append(
            {
                "id": "EV-STAT-METHOD",
                "section": "statistics",
                "metric": "test_method",
                "value": str(stats["method"]),
                "unit": "text",
                "source_artifact": "statistics_run",
            }
        )
    if stats.get("feature_name"):
        refs.append(
            {
                "id": "EV-STAT-FEATURE",
                "section": "statistics",
                "metric": "feature_name",
                "value": str(stats["feature_name"]),
                "unit": "text",
                "source_artifact": "statistics_run",
            }
        )
    for key, ev_id, unit in (
        ("effective_n", "EV-STAT-N", "participants"),
        ("statistic", "EV-STAT-STATISTIC", "stat"),
        ("p_raw", "EV-STAT-P-RAW", "p"),
        ("p_adjusted", "EV-STAT-P-ADJ", "p"),
        ("ci_low", "EV-STAT-CI-LOW", "ci"),
        ("ci_high", "EV-STAT-CI-HIGH", "ci"),
    ):
        val = stats.get(key)
        if not _is_finite_num(val):
            continue
        refs.append(
            {
                "id": ev_id,
                "section": "statistics",
                "metric": key,
                "value": round(float(val), 5),
                "unit": unit,
                "source_artifact": "statistics_run",
            }
        )
    if has_effect:
        refs.append(
            {
                "id": "EV-STAT-EFFECT",
                "section": "statistics",
                "metric": f"effect_size_{eff.get('name', 'value')}",
                "value": round(float(eff["value"]), 4),
                "unit": str(eff.get("name") or "effect"),
                "source_artifact": "statistics_run",
            }
        )
    return refs


def _extract_feature_refs(feat: dict[str, Any] | None, eda: dict[str, Any] | None) -> list[dict[str, Any]]:
    refs: list[dict[str, Any]] = []
    if feat and _is_finite_num(feat.get("n_rows")):
        refs.append(
            {
                "id": "EV-FEAT-ROWS",
                "section": "features",
                "metric": "feature_rows",
                "value": int(feat["n_rows"]),
                "unit": "rows",
                "source_artifact": "features.parquet",
            }
        )
    if feat and isinstance(feat.get("summary_rows"), list):
        for row in feat["summary_rows"][:4]:
            col = str(row.get("column") or row.get("metric") or "").upper().replace("_", "-")
            if col and _is_finite_num(row.get("median")):
                refs.append(
                    {
                        "id": f"EV-FEAT-{col[:24]}",
                        "section": "features",
                        "metric": str(row.get("column") or row.get("metric")),
                        "value": round(float(row["median"]), 4),
                        "unit": str(row.get("unit") or ""),
                        "source_artifact": "features.parquet",
                    }
                )
    if eda and _is_finite_num(eda.get("n_channels")):
        refs.append(
            {
                "id": "EV-EDA-CHANNELS",
                "section": "features",
                "metric": "eda_channels",
                "value": int(eda["n_channels"]),
                "unit": "channels",
                "source_artifact": "eda_summary.json",
            }
        )
    return refs


def _extract_ml_refs(ml: dict[str, Any]) -> list[dict[str, Any]]:
    refs: list[dict[str, Any]] = []
    task_type = str(ml.get("task_type") or "binary")
    refs.append(
        {
            "id": "EV-ML-TASK",
            "section": "models",
            "metric": "task_type",
            "value": task_type,
            "unit": "text",
            "source_artifact": "model_loso_metrics",
        }
    )
    if ml.get("split_strategy"):
        refs.append(
            {
                "id": "EV-ML-STRATEGY",
                "section": "models",
                "metric": "split_strategy",
                "value": str(ml["split_strategy"]),
                "unit": "text",
                "source_artifact": "model_loso_metrics",
            }
        )
    metric_keys = (
        (("mae", "EV-ML-MAE"), ("rmse", "EV-ML-RMSE"), ("r2", "EV-ML-R2"), ("pearson_r", "EV-ML-PEARSON-R"))
        if task_type == "regression"
        else (
            ("accuracy", "EV-ML-ACCURACY"),
            ("balanced_accuracy", "EV-ML-BAL-ACC"),
            ("macro_f1", "EV-ML-MACRO-F1"),
            ("precision_macro", "EV-ML-PRECISION"),
            ("recall_macro", "EV-ML-RECALL"),
            ("roc_auc", "EV-ML-ROC-AUC"),
            ("brier_score", "EV-ML-BRIER"),
            ("ece", "EV-ML-ECE"),
        )
    )
    for k, ev_id in metric_keys:
        val = ml.get(k)
        refs.append(
            {
                "id": ev_id,
                "section": "models",
                "metric": k,
                "value": round(float(val), 4) if _is_finite_num(val) else "unavailable",
                "unit": "score",
                "source_artifact": "model_loso_metrics",
            }
        )
    pm = ml.get("participant_metrics")
    if isinstance(pm, dict):
        if _is_finite_num(pm.get("n_participants")):
            refs.append(
                {
                    "id": "EV-ML-N-PARTICIPANTS",
                    "section": "models",
                    "metric": "n_participants",
                    "value": int(pm["n_participants"]),
                    "unit": "participants",
                    "source_artifact": "model_loso_metrics",
                }
            )
        agg_k = "mae" if task_type == "regression" else "macro_f1"
        if _is_finite_num(pm.get(agg_k)):
            refs.append(
                {
                    "id": f"EV-ML-PART-{agg_k.upper().replace('_', '-')}",
                    "section": "models",
                    "metric": f"participant_{agg_k}",
                    "value": round(float(pm[agg_k]), 4),
                    "unit": "score",
                    "source_artifact": "model_loso_metrics",
                }
            )
    bm = ml.get("baseline_metrics")
    if isinstance(bm, dict):
        base_k = "mae" if task_type == "regression" else "macro_f1"
        if _is_finite_num(bm.get(base_k)):
            refs.append(
                {
                    "id": f"EV-ML-DUMMY-{base_k.upper().replace('_', '-')}",
                    "section": "models",
                    "metric": f"dummy_baseline_{base_k}",
                    "value": round(float(bm[base_k]), 4),
                    "unit": "score",
                    "source_artifact": "model_loso_metrics",
                }
            )
    es = ml.get("evaluation_scope")
    if isinstance(es, dict) and _is_finite_num(es.get("n_predictions")):
        refs.append(
            {
                "id": "EV-ML-N-PREDICTIONS",
                "section": "models",
                "metric": "n_held_out_predictions",
                "value": int(es["n_predictions"]),
                "unit": "epochs",
                "source_artifact": "model_loso_metrics",
            }
        )
    return refs


def build_evidence_packet(
    *,
    scope: dict[str, Any],
    qeeg_summary: dict[str, Any] | None = None,
    statistics_bundle: dict[str, Any] | None = None,
    eda_summary: dict[str, Any] | None = None,
    feature_summary: dict[str, Any] | None = None,
    ml_metrics: dict[str, Any] | None = None,
    artifact_paths: dict[str, str] | None = None,
    untrusted_notes: list[str] | None = None,
) -> dict[str, Any]:
    """Assemble deterministic read-only EV-* evidence packet from verified artifacts."""
    qeeg_data = dict(qeeg_summary) if qeeg_summary else None
    if qeeg_data is None and artifact_paths and artifact_paths.get("qeeg_json"):
        qp = Path(artifact_paths["qeeg_json"])
        if qp.is_file():
            qeeg_data = json.loads(qp.read_text(encoding="utf-8"))

    ml_data = dict(ml_metrics) if ml_metrics else None
    if ml_data is None and artifact_paths and artifact_paths.get("model_metrics_json"):
        ml_data = json.loads(artifact_paths["model_metrics_json"])

    refs: list[dict[str, Any]] = []
    unavailable_sections: list[str] = []

    if qeeg_data:
        refs.extend(_extract_qeeg_refs(qeeg_data))
    else:
        unavailable_sections.append("qeeg")

    if statistics_bundle:
        refs.extend(_extract_stats_refs(statistics_bundle))
    else:
        unavailable_sections.append("statistics")

    feat_refs = _extract_feature_refs(feature_summary, eda_summary)
    if feat_refs:
        refs.extend(feat_refs)
    else:
        unavailable_sections.append("features")

    if ml_data:
        refs.extend(_extract_ml_refs(ml_data))
    else:
        unavailable_sections.append("models")

    clean_notes, filtered_any = _sanitize_untrusted_notes(untrusted_notes)
    clean_scope = {
        "scope_key": str(scope.get("scope_key") or "workspace"),
        "workspace_path": str(scope.get("workspace_path") or ""),
        "recording_id": str(scope.get("recording_id") or ""),
        "participant_id": str(scope.get("participant_id") or ""),
        "session_id": str(scope.get("session_id") or ""),
        "analysis_kind": str(scope.get("analysis_kind") or "workspace"),
    }

    analysis_revision = _canonical_sha256({"scope": clean_scope, "refs": refs, "unavailable": unavailable_sections})
    packet: dict[str, Any] = {
        "schema_version": "1.0",
        "scope": clean_scope,
        "refs": refs,
        "unavailable_sections": unavailable_sections,
        "untrusted_notes": clean_notes,
        "untrusted_notes_filtered": filtered_any,
        "analysis_revision": analysis_revision,
        "non_diagnostic_notice": "RESEARCH ANALYSIS ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS",
    }
    packet["evidence_packet_sha256"] = _canonical_sha256(packet)
    return packet


def check_revision_freshness(saved_revision: str, current_packet: dict[str, Any]) -> dict[str, Any]:
    curr = str(current_packet.get("analysis_revision") or "")
    saved = str(saved_revision or "")
    return {"stale": bool(saved and curr and saved != curr), "saved_revision": saved, "current_revision": curr}


def _normalize_local_path(path: Path) -> Path:
    """Strip Windows local verbatim drive prefix (`\\\\?\\D:\\...`) while strictly rejecting network UNCs and traversal."""
    raw_str = str(path)
    if re.match(r"^\\\\\?\\[A-Za-z]:[/\\]", raw_str):
        raw_str = raw_str[4:]
        path = Path(raw_str)
    if raw_str.startswith(("\\\\", "//")) or ".." in path.parts:
        raise ValueError(f"Unsafe or network UNC path rejected: '{path}'.")
    return path


def _assert_safe_file_path(path: Path) -> Path:
    normalized = _normalize_local_path(path)
    resolved = normalized.resolve()
    if not resolved.is_file():
        raise FileNotFoundError(f"Recording artifact not found: '{resolved}'.")
    return resolved


def validate_evidence_snapshot(snapshot: dict[str, Any]) -> list[str]:
    """Validate an EEG evidence snapshot against schemas/EEG_EVIDENCE.schema.json constraints."""
    errors: list[str] = []
    for req in ("snapshot_id", "source_sha256", "stage", "protocol", "qc", "features"):
        if req not in snapshot:
            errors.append(f"Missing required field '{req}'.")

    if not isinstance(snapshot.get("snapshot_id"), str) or not snapshot["snapshot_id"].strip():
        errors.append("snapshot_id must be a non-empty string.")
    sha = str(snapshot.get("source_sha256") or "")
    if not re.fullmatch(r"[a-fA-F0-9]{64}", sha):
        errors.append("source_sha256 must be a 64-character hex SHA-256 string.")
    if snapshot.get("stage") not in {"raw", "cleaned", "preprocessed"}:
        errors.append("stage must be 'raw', 'cleaned', or 'preprocessed'.")

    proto = snapshot.get("protocol")
    if not isinstance(proto, dict):
        errors.append("protocol must be an object.")
    else:
        for req_p in ("sampling_hz", "reference", "channels", "condition"):
            if req_p not in proto:
                errors.append(f"protocol missing '{req_p}'.")
        if not _is_finite_num(proto.get("sampling_hz")) or float(proto["sampling_hz"]) <= 0:
            errors.append("protocol.sampling_hz must be > 0.")
        if not isinstance(proto.get("channels"), list) or len(proto["channels"]) < 1:
            errors.append("protocol.channels must contain at least one channel.")

    qc = snapshot.get("qc")
    if not isinstance(qc, dict):
        errors.append("qc must be an object.")
    else:
        if qc.get("status") not in {"pass", "limited", "fail", "unknown"}:
            errors.append("qc.status must be pass/limited/fail/unknown.")
        if not _is_finite_num(qc.get("usable_seconds")) or float(qc["usable_seconds"]) < 0:
            errors.append("qc.usable_seconds must be >= 0.")
        if not isinstance(qc.get("warnings"), list):
            errors.append("qc.warnings must be a list.")

    feats = snapshot.get("features")
    if not isinstance(feats, list):
        errors.append("features must be an array.")
    else:
        for idx, feat in enumerate(feats):
            if not isinstance(feat, dict):
                errors.append(f"features[{idx}] must be an object.")
                continue
            for rk in ("id", "name", "value", "unit", "artifact_ref", "method"):
                if rk not in feat:
                    errors.append(f"features[{idx}] missing '{rk}'.")
            if feat.get("value") is not None and not isinstance(feat.get("value"), (int, float, str)):
                errors.append(f"features[{idx}].value has unsupported type.")

    return errors


def _make_feature(
    fid: str,
    name: str,
    value: Any,
    unit: str,
    artifact_ref: str,
    method: dict[str, Any],
    *,
    channel: str | None = None,
    section: str = "signal",
) -> dict[str, Any]:
    clean_val = value
    if _is_finite_num(value):
        clean_val = round(float(value), 4) if isinstance(value, float) else value
    elif value is not None and not isinstance(value, str):
        clean_val = None
    return {
        "id": fid,
        "name": name,
        "value": clean_val,
        "unit": unit,
        "artifact_ref": artifact_ref,
        "method": method,
        "channel": channel,
        "section": section,
        "metric": name,
    }


def _assert_safe_dir_path(path: Path, must_exist: bool = True) -> Path:
    normalized = _normalize_local_path(path)
    resolved = normalized.resolve()
    if must_exist and not resolved.is_dir():
        raise FileNotFoundError(f"Directory not found: '{resolved}'.")
    return resolved


def _summarize_qeeg_item(item_dir: Path) -> dict[str, Any] | None:
    manifest_file = item_dir / "figure_manifest.json"
    if not manifest_file.is_file():
        return None
    try:
        manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
    except Exception:
        return None
    first_input = (manifest.get("inputs") or [{}])[0]
    ident = first_input.get("identity") or {}
    proc = first_input.get("processing") or {}
    mont = first_input.get("montage") or {}
    mapping = mont.get("mapping") or {}
    band_elig = manifest.get("band_eligibility") or first_input.get("band_eligibility") or {}

    band_uv2: dict[str, float] = {}
    band_rel: dict[str, float] = {}
    unavailable: list[dict[str, str]] = []
    for b_name, info in (band_elig.items() if isinstance(band_elig, dict) else ()):
        if isinstance(info, dict) and info.get("eligible") is False:
            unavailable.append({"band": str(b_name).lower(), "reason": str(info.get("code") or "OUTSIDE_EFFECTIVE_PASSBAND")})

    csv_file = item_dir / "band_power.csv"
    pq_file = item_dir / "band_power.parquet"
    df = None
    if csv_file.is_file() or pq_file.is_file():
        import pandas as pd

        try:
            df = pd.read_csv(csv_file) if csv_file.is_file() else pd.read_parquet(pq_file)
        except Exception:
            df = None

    if df is not None and not df.empty and "band" in df.columns:
        unavail_names = {u["band"] for u in unavailable}
        for band in ("delta", "theta", "alpha", "beta", "gamma"):
            sub = df[df["band"].astype(str).str.lower() == band]
            if sub.empty:
                continue
            if band in unavail_names:
                continue
            if "absolute_uv2" in sub.columns:
                vals = sub["absolute_uv2"].dropna()
                if not vals.empty:
                    band_uv2[band] = round(float(vals.mean()), 4)
            if "relative_percent" in sub.columns:
                rvals = sub["relative_percent"].dropna()
                if not rvals.empty:
                    band_rel[band] = round(float(rvals.mean()), 3)

    passband = proc.get("effective_passband_hz")
    return {
        "recording_id": str(ident.get("recording_id") or ""),
        "participant_id": str(ident.get("participant_id") or ""),
        "session_id": str(ident.get("session_id") or ""),
        "status": str(manifest.get("status") or "UNKNOWN"),
        "montage": str(mont.get("source") or "standard_1020") if mapping else None,
        "reference": str(proc.get("reference_applied") or "as_recorded"),
        "passband_hz": [float(passband[0]), float(passband[1])] if isinstance(passband, list) and len(passband) == 2 else None,
        "channels": [str(k) for k in mapping] if isinstance(mapping, dict) and mapping else [],
        "n_channels_mapped": len(mapping) if isinstance(mapping, dict) else 0,
        "band_summary_uv2": band_uv2,
        "band_summary_rel_pct": band_rel,
        "unavailable_bands": unavailable,
    }


def _resolve_qeeg_run_artifacts(
    qeeg_dir: Path,
    *,
    recording_id: str = "",
    batch_mode: bool = False,
) -> tuple[dict[str, Any] | None, dict[str, Any] | None, list[str]]:
    import statistics

    safe_dir = _assert_safe_dir_path(qeeg_dir)
    outcome_file = safe_dir / "outcome.json"
    outcome_items: list[dict[str, Any]] = []
    if outcome_file.is_file():
        try:
            outcome_items = list(json.loads(outcome_file.read_text(encoding="utf-8")).get("items") or [])
        except Exception:
            outcome_items = []

    item_dirs = sorted(
        (p for p in safe_dir.iterdir() if p.is_dir() and p.name.startswith("item-")),
        key=lambda p: p.name,
    )
    parsed_items = [row for row in (_summarize_qeeg_item(p) for p in item_dirs) if row is not None]
    if not batch_mode:
        if recording_id:
            for item in parsed_items:
                if item["recording_id"] == recording_id:
                    return item, None, []
        mapped = [it for it in parsed_items if it["status"] == "MAPPED"] or parsed_items
        return (mapped[0] if mapped else None), None, []

    # Multi-participant Batch QEEG cohort aggregation (isolate incompatible passband/reference runs cleanly)
    extra_limits: list[str] = []
    mapped_items = [it for it in parsed_items if it["status"] == "MAPPED" and it["band_summary_uv2"]]
    failed_items = [row for row in outcome_items if row.get("status") != "MAPPED"]
    if not mapped_items:
        return None, {
            "run_dir": str(safe_dir.name),
            "pooled_count": 0,
            "excluded_count": len(failed_items),
            "incompatible_items": [],
            "failed_items": [str(r.get("label") or r.get("item")) for r in failed_items],
            "band_stats": {},
        }, ["No MAPPED items available in Batch QEEG output."]

    # Pick dominant protocol (passband_hz, reference) and avoid silently pooling mismatched configs
    def _proto_sig(it: dict[str, Any]) -> tuple[str, str]:
        pb = it.get("passband_hz")
        pb_key = f"{pb[0]}-{pb[1]}" if pb else "unknown"
        return (pb_key, str(it.get("reference") or "unknown"))

    sig_counts: dict[tuple[str, str], int] = {}
    for it in mapped_items:
        sig = _proto_sig(it)
        sig_counts[sig] = sig_counts.get(sig, 0) + 1
    anchor_sig = max(sig_counts, key=lambda s: sig_counts[s])

    pooled: list[dict[str, Any]] = []
    incompatible: list[str] = []
    for it in mapped_items:
        if _proto_sig(it) == anchor_sig:
            pooled.append(it)
        else:
            incompatible.append(f"{it['participant_id'] or it['recording_id']} ({_proto_sig(it)[0]} Hz)")

    if incompatible:
        extra_limits.append(
            f"Excluded {len(incompatible)} recording(s) with incompatible passband/reference ({', '.join(incompatible[:5])}) from cohort pooling."
        )
    if failed_items:
        extra_limits.append(
            f"{len(failed_items)} batch item(s) failed/skipped and excluded from averages."
        )

    band_stats: dict[str, dict[str, Any]] = {}
    for band in ("delta", "theta", "alpha", "beta", "gamma"):
        vals = [float(it["band_summary_uv2"][band]) for it in pooled if band in it["band_summary_uv2"]]
        if vals:
            band_stats[band] = {
                "n": len(vals),
                "mean_uv2": round(statistics.mean(vals), 4),
                "sd_uv2": round(statistics.stdev(vals), 4) if len(vals) >= 2 else 0.0,
                "median_uv2": round(statistics.median(vals), 4),
            }

    batch_summary = {
        "run_dir": str(safe_dir.name),
        "anchor_passband": anchor_sig[0],
        "anchor_reference": anchor_sig[1],
        "pooled_count": len(pooled),
        "excluded_count": len(incompatible) + len(failed_items),
        "incompatible_items": incompatible,
        "failed_items": [str(r.get("label") or r.get("item")) for r in failed_items],
        "band_stats": band_stats,
        "participants": [
            {
                "participant_id": it["participant_id"],
                "session_id": it["session_id"],
                "band_summary_uv2": it["band_summary_uv2"],
            }
            for it in pooled[:24]
        ],
    }
    anchor_qeeg = pooled[0] if pooled else mapped_items[0]
    return anchor_qeeg, batch_summary, extra_limits


def _summarize_features_parquet(parquet_path: Path) -> dict[str, Any] | None:
    safe_pq = _assert_safe_file_path(parquet_path)
    import pandas as pd

    df = pd.read_parquet(safe_pq)
    if df.empty:
        return None
    skip_cols = {"recording_id", "participant_id", "session_id", "epoch_index", "condition", "label"}
    summary_rows: list[dict[str, Any]] = []
    for col in df.columns:
        if col in skip_cols:
            continue
        if not pd.api.types.is_numeric_dtype(df[col]):
            continue
        series = df[col].dropna()
        if series.empty:
            continue
        summary_rows.append(
            {
                "column": str(col),
                "metric": str(col),
                "median": float(series.median()),
                "unit": "uV^2" if "uv2" in col.lower() else ("%" if "rel" in col.lower() else "uV" if "rms" in col.lower() else ""),
            }
        )
        if len(summary_rows) >= 8:
            break
    return {"n_rows": int(len(df)), "summary_rows": summary_rows}


def _load_latest_analysis_manifests(
    ws_root: Path,
    *,
    recording_id: str = "",
) -> dict[str, Any]:
    """Read newest matching validated analyses/<analysis_id>/ artifacts as additive fallback evidence."""
    analyses_root = ws_root / "analyses"
    found: dict[str, Any] = {"qeeg": None, "eda": None, "cleaning": None, "revisions": {}}
    if not analyses_root.is_dir():
        return found

    candidates = sorted(
        (p for p in analyses_root.iterdir() if p.is_dir() and (p / "manifest.json").is_file()),
        key=lambda p: (p / "manifest.json").stat().st_mtime,
        reverse=True,
    )
    for folder in candidates[:24]:
        try:
            manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        artifacts = manifest.get("artifacts") or {}
        for fname, slot in (
            ("qeeg_analysis.json", "qeeg"),
            ("eda_analysis.json", "eda"),
            ("cleaning_summary.json", "cleaning"),
        ):
            if found[slot] is not None or fname not in artifacts:
                continue
            fpath = folder / fname
            if not fpath.is_file():
                continue
            try:
                doc = json.loads(fpath.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            scope_rec = str((doc.get("scope") or {}).get("recording_id") or "")
            if recording_id and scope_rec and scope_rec != recording_id:
                continue
            found[slot] = doc
            if doc.get("revision"):
                found["revisions"][slot] = str(doc["revision"])
    return found


def resolve_evidence_snapshot(
    *,
    workspace_root: Path,
    stage: str = "preprocessed",
    raw_path: Path | None = None,
    recording_id: str = "",
    participant_id: str = "",
    session_id: str = "",
    condition: str | None = None,
    window_seconds: tuple[float, float] | list[float] | None = None,
    parent_processing_ids: list[str] | None = None,
    qeeg_summary: dict[str, Any] | None = None,
    qeeg_run_dir: str | Path | None = None,
    batch_mode: bool = False,
    statistics_bundle: dict[str, Any] | None = None,
    eda_summary: dict[str, Any] | None = None,
    feature_summary: dict[str, Any] | None = None,
    features_parquet_path: str | Path | None = None,
    ml_metrics: dict[str, Any] | None = None,
    untrusted_notes: list[str] | None = None,
) -> dict[str, Any]:
    """Resolve real MNE/SciPy EEG evidence across raw/cleaned/preprocessed stages and save immutable JSON under data/evidence/."""
    from datetime import UTC, datetime

    import mne
    import numpy as np

    from .constants import CANONICAL_BANDS, PIPELINE_VERSION
    from .importer import compute_sha256
    from .preprocess import _scan_channel_qc
    from .spectral import (
        eeg_picks,
        measured_bands,
        spectrum_interval,
        spectrum_limits,
        welch_density,
    )

    if stage not in {"raw", "cleaned", "preprocessed"}:
        raise ValueError(f"Unsupported evidence snapshot stage '{stage}'.")

    ws_root = _assert_safe_dir_path(Path(workspace_root), must_exist=False)
    ev_dir = ws_root / "data" / "evidence"
    ev_dir.mkdir(parents=True, exist_ok=True)

    features: list[dict[str, Any]] = []
    warnings_list: list[str] = []
    limitations: list[str] = ["RESEARCH ONLY — NO CLINICAL OR MEDICAL DIAGNOSIS."]
    bands_out: list[dict[str, Any]] | None = None
    psd_settings: dict[str, Any] | None = None
    source_sha = "0" * 64
    channels: list[str] = ["EEG"]
    sampling_hz = 200.0
    reference = "unknown"
    montage: str | None = None
    coord_status = "missing"
    usable_seconds = 0.0
    bad_channels: list[str] = []
    rejected_epochs: int | None = None
    total_epochs: int | None = None
    win_tuple: list[float] | None = None
    qc_status = "unknown"

    if raw_path is not None:
        safe_path = _assert_safe_file_path(Path(raw_path))
        source_sha = compute_sha256(safe_path)
        raw_obj = mne.io.read_raw(safe_path, preload=True, verbose=False)
        total_dur = float(raw_obj.times[-1]) if raw_obj.n_times > 1 else 0.0
        if window_seconds is not None and len(window_seconds) == 2:
            t0 = max(0.0, float(window_seconds[0]))
            t1 = min(total_dur, float(window_seconds[1])) if total_dur > 0 else float(window_seconds[1])
            if t1 > t0:
                raw_obj = raw_obj.crop(tmin=t0, tmax=t1, include_tmax=False)
                win_tuple = [round(t0, 3), round(t1, 3)]
        sampling_hz = float(raw_obj.info["sfreq"])
        picks = eeg_picks(raw_obj.info)
        ch_names = [raw_obj.ch_names[i] for i in picks]
        channels = ch_names
        if any("-a1" in c.lower() or "-a2" in c.lower() for c in ch_names):
            reference = "linked_ear_or_mastoid"
        elif raw_obj.info.get("custom_ref_applied"):
            reference = "average_or_custom"
        else:
            reference = "as_recorded"
        montage = "standard_1020" if any(c.split("-")[0].lower() in {"fp1", "fp2", "f3", "f4", "c3", "c4", "o1", "o2"} for c in ch_names) else None
        coord_status = "partial" if montage else "missing"

        qc_scan = _scan_channel_qc(raw_obj)
        bad_channels = list(qc_scan["bad_channels"])
        data_uv = raw_obj.get_data(picks=picks) * 1e6
        mean_rms_uv = float(np.sqrt(np.mean(data_uv**2))) if data_uv.size else 0.0
        mean_ptp_uv = float(np.mean(np.ptp(data_uv, axis=-1))) if data_uv.size else 0.0
        usable_seconds = round(float(raw_obj.n_times / sampling_hz), 3) if sampling_hz > 0 else 0.0
        qc_status = "limited" if stage == "raw" else ("pass" if qc_scan["qc_passed"] else "fail")

        if stage == "raw":
            warnings_list.append(
                "Raw uncleaned signal: potential eye-blink, EMG, or mains artifacts present; run preprocessing before QEEG interpretation."
            )
            limitations.append("Raw stage computes descriptive time-domain and unfiltered PSD summaries only.")
        method_tag = {"engine": "mne_scipy", "stage": stage, "version": PIPELINE_VERSION}
        art_name = safe_path.name
        features.extend(
            [
                _make_feature("EV-RAW-RMS", "global_rms_amplitude", mean_rms_uv, "uV", art_name, method_tag, section="raw"),
                _make_feature("EV-RAW-PTP", "mean_peak_to_peak", mean_ptp_uv, "uV", art_name, method_tag, section="raw"),
                _make_feature("EV-RAW-USABLE-S", "usable_duration", usable_seconds, "s", art_name, method_tag, section="raw"),
                _make_feature("EV-RAW-BAD-CH", "bad_channel_count", len(bad_channels), "channels", art_name, method_tag, section="raw"),
            ]
        )

        # Descriptive Welch band power on selected signal (respecting Nyquist & active QEEG passband)
        win_sec = min(2.0, max(0.5, usable_seconds))
        freqs, psd_ch = welch_density(data_uv, sampling_hz, nperseg=round(win_sec * sampling_hz))
        req_fmin = 1.0
        req_fmax = min(45.0, sampling_hz * 0.45)
        if qeeg_summary and isinstance(qeeg_summary.get("passband_hz"), (list, tuple)) and len(qeeg_summary["passband_hz"]) == 2:
            lo_q, hi_q = float(qeeg_summary["passband_hz"][0]), float(qeeg_summary["passband_hz"][1])
            if lo_q > 0 and hi_q > lo_q:
                req_fmin = max(req_fmin, lo_q)
                req_fmax = min(req_fmax, hi_q)
        lo_hz, hi_hz = spectrum_limits(raw_obj.info, freqs, fmin=req_fmin, fmax=req_fmax)
        psd_mean = np.mean(psd_ch, axis=0)
        tot_f, tot_d = spectrum_interval(freqs, psd_mean, lo_hz, hi_hz)
        total_pow = float(np.trapezoid(tot_d, x=tot_f, axis=-1))
        _ranges, abs_bands = measured_bands(freqs, psd_mean, (lo_hz, hi_hz))
        psd_settings = {
            "method": f"welch_hann_{stage}",
            "window_sec": win_sec,
            "fmin_hz": round(lo_hz, 2),
            "fmax_hz": round(hi_hz, 2),
            "passband_hz": [round(lo_hz, 2), round(hi_hz, 2)],
            "relative_denominator_hz": [round(lo_hz, 2), round(hi_hz, 2)],
            "map_color_scale": None,
        }
        bands_out = []
        for b_name, (b_lo, b_hi) in CANONICAL_BANDS.items():
            val_abs = float(abs_bands[b_name]) if b_name in abs_bands else None
            val_rel = (100.0 * val_abs / total_pow) if (val_abs is not None and total_pow > 1e-18) else None
            if hi_hz < b_hi - 0.5 or not _is_finite_num(val_abs):
                bands_out.append({"name": b_name, "fmin_hz": b_lo, "fmax_hz": b_hi, "status": "unavailable", "abs_uv2": None, "rel_pct": None, "reason": "OUTSIDE_PASSBAND"})
                features.append(_make_feature(f"EV-PSD-{b_name.upper()}", f"{b_name}_band_status", "unavailable", "status", art_name, method_tag, section="psd"))
            else:
                bands_out.append({"name": b_name, "fmin_hz": b_lo, "fmax_hz": b_hi, "status": "available", "abs_uv2": round(float(val_abs), 4), "rel_pct": round(float(val_rel), 3) if val_rel is not None else None, "reason": None})
                features.append(_make_feature(f"EV-PSD-{b_name.upper()}-ABS", f"{b_name}_abs_uv2", float(val_abs), "uV^2", art_name, method_tag, section="psd"))
                if val_rel is not None:
                    features.append(_make_feature(f"EV-PSD-{b_name.upper()}-REL", f"{b_name}_rel_pct", float(val_rel), "%", art_name, method_tag, section="psd"))
        if _is_finite_num(total_pow):
            features.append(_make_feature("EV-PSD-TOTAL", "total_power_uv2", float(total_pow), "uV^2", art_name, method_tag, section="psd"))

    batch_summary: dict[str, Any] | None = None
    if qeeg_run_dir is not None:
        resolved_qeeg, resolved_batch, batch_limits = _resolve_qeeg_run_artifacts(
            Path(qeeg_run_dir), recording_id=recording_id, batch_mode=batch_mode
        )
        limitations.extend(batch_limits)
        if batch_mode and resolved_batch is not None:
            batch_summary = resolved_batch
            m_tag = {"engine": "batch_qeeg", "run": resolved_batch["run_dir"], "version": PIPELINE_VERSION}
            features.append(
                _make_feature("EV-BATCH-POOLED-N", "batch_pooled_participants", resolved_batch["pooled_count"], "participants", "outcome.json", m_tag, section="batch")
            )
            features.append(
                _make_feature("EV-BATCH-EXCLUDED-N", "batch_excluded_items", resolved_batch["excluded_count"], "recordings", "outcome.json", m_tag, section="batch")
            )
            for b_name, st_row in (resolved_batch.get("band_stats") or {}).items():
                features.append(
                    _make_feature(
                        f"EV-BATCH-{b_name.upper()}-MEAN",
                        f"batch_{b_name}_mean_uv2",
                        st_row["mean_uv2"],
                        "uV^2",
                        "batch_qeeg_cohort",
                        m_tag,
                        section="batch",
                    )
                )
                features.append(
                    _make_feature(
                        f"EV-BATCH-{b_name.upper()}-SD",
                        f"batch_{b_name}_sd_uv2",
                        st_row["sd_uv2"],
                        "uV^2",
                        "batch_qeeg_cohort",
                        m_tag,
                        section="batch",
                    )
                )
        if qeeg_summary is None and resolved_qeeg is not None:
            qeeg_summary = resolved_qeeg

    if feature_summary is None and features_parquet_path is not None:
        feature_summary = _summarize_features_parquet(Path(features_parquet_path))

    analysis_docs = _load_latest_analysis_manifests(ws_root, recording_id=recording_id)
    if qeeg_summary is None and analysis_docs.get("qeeg"):
        qdoc = analysis_docs["qeeg"]
        qbands = qdoc.get("bands") or []
        band_abs = {str(b.get("band") or "").lower(): b["absolute_uv2"] for b in qbands if _is_finite_num(b.get("absolute_uv2"))}
        band_rel = {str(b.get("band") or "").lower(): b["relative_percent"] for b in qbands if _is_finite_num(b.get("relative_percent"))}
        qproc = qdoc.get("processing") or {}
        qqc = qdoc.get("qc") or {}
        qeeg_summary = {
            "recording_id": str((qdoc.get("scope") or {}).get("recording_id") or recording_id),
            "montage": qproc.get("montage_id"),
            "reference": qproc.get("reference"),
            "sampling_hz": qproc.get("sampling_hz"),
            "passband_hz": qproc.get("passband_hz"),
            "n_channels_mapped": len({str(c.get("channel") or "") for c in (qdoc.get("channel_power") or []) if c.get("channel")}),
            "band_summary_uv2": band_abs,
            "band_summary_rel_pct": band_rel,
            "unavailable_bands": [{"band": str(b.get("band") or "").lower(), "reason": "OUTSIDE_PASSBAND"} for b in qbands if b.get("status") == "unavailable"],
            "color_scale_mode": (qdoc.get("map_scale") or {}).get("scale_mode"),
            "usable_seconds": usable_seconds,
            "qc_status": qqc.get("status"),
        }
    if eda_summary is None and analysis_docs.get("eda"):
        edoc = analysis_docs["eda"]
        ev_map = {str(e.get("id") or ""): e.get("value") for e in (edoc.get("evidence") or [])}
        eda_summary = {
            "n_channels": ev_map.get("EV-EDA-CHANNELS") or 0,
            "sfreq_hz": (edoc.get("processing") or {}).get("sampling_hz"),
            "dominant_band": ev_map.get("EV-EDA-DOM-BAND"),
        }
    if stage != "raw" and analysis_docs.get("cleaning"):
        cdoc = analysis_docs["cleaning"]
        cqc = cdoc.get("qc") or {}
        if rejected_epochs is None and cqc.get("total_epochs") is not None and cqc.get("retained_epochs") is not None:
            total_epochs = int(cqc["total_epochs"])
            rejected_epochs = max(0, total_epochs - int(cqc["retained_epochs"]))
        seen_ids = {f["id"] for f in features}
        for ev in cdoc.get("evidence") or []:
            eid = str(ev.get("id") or "")
            if eid and eid not in seen_ids and ev.get("value") is not None:
                seen_ids.add(eid)
                features.append(
                    _make_feature(
                        eid,
                        str(ev.get("metric") or eid),
                        ev["value"],
                        str(ev.get("unit") or "unit"),
                        str(ev.get("source_artifact") or "cleaning_summary.json"),
                        {"engine": "cleaning_summary", "revision": cdoc.get("revision")},
                        section="cleaning",
                    )
                )

    # Merge any existing QEEG / Stats / Features / ML artifacts seamlessly
    if qeeg_summary:
        for ref in _extract_qeeg_refs(qeeg_summary):
            features.append(_make_feature(ref["id"], ref["metric"], ref["value"], ref["unit"], ref["source_artifact"], {"engine": "qeeg_topomap", "scale": qeeg_summary.get("color_scale_mode")}, section="qeeg"))
        seen_unavail = {f["id"] for f in features}
        for ub in qeeg_summary.get("unavailable_bands") or []:
            if isinstance(ub, dict) and ub.get("band"):
                b_slug = str(ub["band"]).strip().lower()
                st_id = f"EV-QEEG-{b_slug.upper()}-STATUS"
                if st_id not in seen_unavail:
                    features.append(
                        _make_feature(
                            st_id,
                            f"{b_slug}_band_status",
                            f"unavailable ({ub.get('reason', 'OUTSIDE_PASSBAND')})",
                            "status",
                            "qeeg_metrics.json",
                            {"engine": "qeeg_topomap", "scale": qeeg_summary.get("color_scale_mode")},
                            section="qeeg",
                        )
                    )
        if qeeg_summary.get("channels"):
            channels = [str(c) for c in qeeg_summary["channels"]]
        if _is_finite_num(qeeg_summary.get("sampling_hz")):
            sampling_hz = float(qeeg_summary["sampling_hz"])
        if qeeg_summary.get("reference"):
            reference = str(qeeg_summary["reference"])
        if qeeg_summary.get("montage"):
            montage = str(qeeg_summary["montage"])
            coord_status = "verified" if int(qeeg_summary.get("n_channels_mapped") or 0) >= 8 else "partial"
        if _is_finite_num(qeeg_summary.get("usable_seconds")):
            usable_seconds = float(qeeg_summary["usable_seconds"])
        if stage != "raw":
            qc_status = "pass" if int(qeeg_summary.get("n_channels_mapped") or 0) > 0 else "limited"
        if not montage:
            limitations.append("Missing verified scalp montage coordinates: spatial topography interpretation is blocked.")

    stats_refs = _extract_stats_refs(statistics_bundle) if statistics_bundle else []
    for ref in stats_refs:
        features.append(_make_feature(ref["id"], ref["metric"], ref["value"], ref["unit"], ref["source_artifact"], {"engine": "scipy_statsmodels"}, section="statistics"))

    feat_refs = _extract_feature_refs(feature_summary, eda_summary)
    for ref in feat_refs:
        features.append(_make_feature(ref["id"], ref["metric"], ref["value"], ref["unit"], ref["source_artifact"], {"engine": "eeg_features"}, section="features"))

    if ml_metrics:
        for ref in _extract_ml_refs(ml_metrics):
            features.append(_make_feature(ref["id"], ref["metric"], ref["value"], ref["unit"], ref["source_artifact"], {"engine": "sklearn_eegnet_onnx"}, section="models"))

    clean_notes, filtered_any = _sanitize_untrusted_notes(untrusted_notes)
    clean_scope = {
        "scope_key": str(recording_id or participant_id or "workspace"),
        "workspace_path": str(ws_root),
        "recording_id": str(recording_id),
        "participant_id": str(participant_id),
        "session_id": str(session_id),
        "analysis_kind": "batch_qeeg" if batch_mode else f"evidence_snapshot_{stage}",
    }
    rev_hash = _canonical_sha256({"scope": clean_scope, "source_sha256": source_sha, "stage": stage, "features": features, "qc": {"status": qc_status, "usable_seconds": usable_seconds}})
    snapshot_id = f"snap-{stage}-{rev_hash[:12]}"

    snapshot: dict[str, Any] = {
        "schema_version": "1.0",
        "snapshot_id": snapshot_id,
        "source_sha256": source_sha,
        "created_at": datetime.now(UTC).isoformat(),
        "stage": stage,
        "parent_processing_ids": list(parent_processing_ids or []),
        "software_versions": {"mne": getattr(mne, "__version__", "unknown"), "numpy": getattr(np, "__version__", "unknown"), "pipeline": PIPELINE_VERSION},
        "scope": clean_scope,
        "protocol": {
            "sampling_hz": sampling_hz,
            "reference": reference,
            "channels": channels,
            "condition": condition,
            "montage": montage,
            "sensor_coordinates_status": coord_status,
            "window_seconds": win_tuple,
        },
        "psd_settings": psd_settings,
        "bands": bands_out,
        "qc": {
            "status": qc_status,
            "usable_seconds": max(0.0, usable_seconds),
            "rejected_epochs": rejected_epochs,
            "total_epochs": total_epochs,
            "bad_channels": bad_channels,
            "warnings": warnings_list,
        },
        "features": features,
        "refs": features,
        "batch_summary": batch_summary,
        "statistics": statistics_bundle if stats_refs else None,
        "classifier": ml_metrics,
        "limitations": limitations,
        "unavailable_sections": [
            s
            for s, has_data in (
                ("qeeg", bool(qeeg_summary) or bool(batch_summary)),
                ("statistics", bool(stats_refs)),
                ("features", bool(feat_refs)),
                ("models", bool(ml_metrics)),
            )
            if not has_data
        ],
        "untrusted_notes": clean_notes,
        "untrusted_notes_filtered": filtered_any,
        "analysis_revision": rev_hash,
        "analysis_revisions": analysis_docs.get("revisions", {}),
        "non_diagnostic_notice": "RESEARCH ANALYSIS ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS",
    }
    snapshot["snapshot_sha256"] = _canonical_sha256(snapshot)
    snapshot["evidence_packet_sha256"] = snapshot["snapshot_sha256"]

    snap_file = ev_dir / f"{snapshot_id}.json"
    snap_file.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
    snapshot["snapshot_file"] = str(snap_file)
    return snapshot
