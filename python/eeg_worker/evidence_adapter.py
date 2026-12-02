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
        refs.append(
            {
                "id": ev_id,
                "section": "statistics",
                "metric": key,
                "value": round(float(val), 5) if _is_finite_num(val) else "unavailable",
                "unit": unit,
                "source_artifact": "statistics_run",
            }
        )
    eff = stats.get("effect_size")
    if isinstance(eff, dict) and _is_finite_num(eff.get("value")):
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


def _assert_safe_file_path(path: Path) -> Path:
    raw_str = str(path)
    if raw_str.startswith("\\\\") or ".." in path.parts:
        raise ValueError(f"Unsafe or network UNC path rejected: '{raw_str}'.")
    resolved = path.resolve()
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
    statistics_bundle: dict[str, Any] | None = None,
    eda_summary: dict[str, Any] | None = None,
    feature_summary: dict[str, Any] | None = None,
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

    ws_root = Path(workspace_root).resolve()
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

    # Merge any existing QEEG / Stats / Features / ML artifacts seamlessly
    if qeeg_summary:
        for ref in _extract_qeeg_refs(qeeg_summary):
            features.append(_make_feature(ref["id"], ref["metric"], ref["value"], ref["unit"], ref["source_artifact"], {"engine": "qeeg_topomap", "scale": qeeg_summary.get("color_scale_mode")}, section="qeeg"))
        for ub in qeeg_summary.get("unavailable_bands") or []:
            if isinstance(ub, dict) and ub.get("band"):
                b_slug = str(ub["band"]).strip().lower()
                features.append(
                    _make_feature(
                        f"EV-QEEG-{b_slug.upper()}-STATUS",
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

    if statistics_bundle:
        for ref in _extract_stats_refs(statistics_bundle):
            features.append(_make_feature(ref["id"], ref["metric"], ref["value"], ref["unit"], ref["source_artifact"], {"engine": "scipy_statsmodels"}, section="statistics"))

    for ref in _extract_feature_refs(feature_summary, eda_summary):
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
        "analysis_kind": f"evidence_snapshot_{stage}",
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
        "statistics": statistics_bundle,
        "classifier": ml_metrics,
        "limitations": limitations,
        "unavailable_sections": [
            s
            for s, obj in (("qeeg", qeeg_summary), ("statistics", statistics_bundle), ("models", ml_metrics))
            if not obj
        ],
        "untrusted_notes": clean_notes,
        "untrusted_notes_filtered": filtered_any,
        "analysis_revision": rev_hash,
        "non_diagnostic_notice": "RESEARCH ANALYSIS ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS",
    }
    snapshot["snapshot_sha256"] = _canonical_sha256(snapshot)
    snapshot["evidence_packet_sha256"] = snapshot["snapshot_sha256"]

    snap_file = ev_dir / f"{snapshot_id}.json"
    snap_file.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
    snapshot["snapshot_file"] = str(snap_file)
    return snapshot
