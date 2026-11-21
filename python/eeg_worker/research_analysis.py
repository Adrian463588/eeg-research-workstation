"""Participant-level research analysis using validated Sprint 06 epoch features."""

from __future__ import annotations

import math
from collections import defaultdict

import numpy as np
import pandas as pd
from statsmodels.stats.multitest import multipletests

from .batch_analysis import cohort_correlations, describe_features, feature_unit
from .research_store import read_json
from .statistics import _not_estimable, run_statistical_analysis
from .timeline import active_timelines, approved_rows

_DESIGNS = {"descriptive", "one_sample_t", "welch_t", "paired_t", "one_way_anova", "welch_anova", "rm_anova"}
_PAIRED = {"paired_t", "rm_anova"}
_TWO_LEVEL = {"welch_t", "paired_t"}
_FEATURES = {
    "mean_uv": "Arithmetic mean of voltage samples per retained epoch.",
    "sd_uv": "Population standard deviation of voltage samples per retained epoch (ddof=0).",
    "rms_uv": "Square root of the mean squared voltage per retained epoch.",
    "var_uv2": "Population variance of voltage samples per retained epoch (ddof=0).",
    "ptp_uv": "Peak-to-peak voltage per retained epoch.",
    "hjorth_activity": "Variance of the voltage series.",
    "hjorth_mobility": "Square root of the first-difference variance divided by the signal variance.",
    "hjorth_complexity": "Mobility of the first difference divided by signal mobility.",
    "line_length_uv": "Sum of absolute successive voltage differences in one retained epoch.",
}


def catalog(features):
    return [{"name": f, "unit": feature_unit(f), "definition": _FEATURES.get(f,
             "Integral of Welch PSD over the available band edges." if f.endswith("_abs_uv2") else
             "Band power divided by total power over the measured spectrum." if f.endswith("_rel") else
             "Sprint 06 retained-epoch feature. See the extractor and recorded configuration.")}
            for f in features]


def make_plan(request, overview):
    feature = request.get("feature", "rms_uv")
    channels = request.get("channels", []) or overview["channels"]
    design = request.get("design", "descriptive")
    correction = request.get("correction", "holm")
    intent = request.get("intent", "exploratory")
    missing = request.get("missing", "require_complete")
    correlation = request.get("correlation", "pearson")
    alpha = float(request.get("alpha", .05))
    dpi = int(request.get("dpi", 300))
    reference = request.get("reference_mean")
    levels = request.get("conditions", [])
    hypothesis = request.get("hypothesis", "").strip()
    axis = request.get("comparison_axis", "condition")
    visit = request.get("comparison_visit")
    if feature not in overview["features"] or not set(channels).issubset(overview["channels"]):
        raise ValueError("Choose a measured feature and channel coverage from the verified cohort.")
    if (design not in _DESIGNS or correction not in {"holm", "fdr_bh"} or not 0 < alpha < 1
        or intent not in {"exploratory", "confirmatory"} or missing not in {"require_complete", "complete_cases"}
        or correlation not in {"pearson", "spearman"} or not 72 <= dpi <= 600):
        raise ValueError("The selected research design, correction, alpha or figure DPI is unsupported.")
    if len(levels) != len(set(levels)) or any(level not in overview["conditions"] for level in levels):
        raise ValueError("Every selected condition must be distinct and approved in the mapping.")
    if design != "descriptive" and (not hypothesis or len(hypothesis) > 500):
        raise ValueError("State the prespecified hypothesis or exploratory question for inference.")
    if design == "one_sample_t" and (reference is None or not math.isfinite(float(reference))):
        raise ValueError("Enter a finite prespecified reference mean.")
    if axis not in {"condition", "visit", "group", "group_time"}:
        raise ValueError("Unknown participant-level comparison axis.")
    if axis != "condition" and (len(levels) != 1 or design in {"descriptive", "one_sample_t"}
            or axis == "visit" and design != "paired_t"
            or axis in {"group", "group_time"} and design not in {"welch_t", "one_way_anova", "welch_anova"}
            or axis == "group" and visit not in {"pre", "post"}):
        raise ValueError("Select one phase and a compatible design. Use paired t for pre/post or a between-group test for group comparisons.")
    return {"feature": feature, "unit": feature_unit(feature), "channels": sorted(set(channels)), "design": design,
            "conditions": levels, "reference_mean": float(reference) if reference is not None else None,
            "alpha": alpha, "dpi": dpi, "correlation": correlation, "correction": correction, "intent": intent,
            "missing": missing, "hypothesis": hypothesis, "seed": 42,
            "timeline_only": axis != "condition" or bool(request.get("timeline_only")), "waveform": request.get("waveform"),
            "comparison_axis": axis, "comparison_visit": visit,
            "covariates": request.get("covariates") or [], "factors": request.get("factors") or [],
            "unit_of_analysis": "participant", "aggregation": "Mean within each recording and condition, then equally weighted recording means within participant and condition."}


def trajectory(workspace, request):
    rec = request["recording_id"]
    feature = request["feature"]
    channel = request["channel"]
    record = workspace.records[rec]
    if feature not in record["feature_columns"] or channel not in record["feature_channels"]:
        raise ValueError("This feature or channel is absent in the selected recording.")
    frame = pd.read_parquet(workspace.artifact(rec, "features.parquet"),
                            columns=["channel", "window_start_s", "window_end_s", feature], filters=[("channel", "=", channel)])
    frame = frame.sort_values("window_start_s").rename(columns={feature: "value"})
    condition = request.get("condition")
    if condition:
        rows = approved_rows(workspace.log())
        matching = [row for row in rows if row["recording_id"] == rec and row["condition"] == condition]
        parts = _windows(frame, matching, [condition])
        frame = pd.concat(parts, ignore_index=True) if parts else frame.iloc[:0]
    raw_n = len(frame)
    step = max(1, math.ceil(raw_n / 400))
    entries = _rows(frame.iloc[::step])
    decisions = pd.read_parquet(workspace.artifact(rec, "epochs_index.parquet"), columns=["qc_status", "window_start_s", "window_end_s", "reason"])
    rejected = decisions[decisions["qc_status"] == "rejected"]
    psd = read_json(workspace.artifact(rec, "psd.json"))
    channel_power = psd["per_channel_psd"].get(channel)
    return {"recording_id": rec, "feature": feature, "unit": feature_unit(feature), "channel": channel,
            "definition": catalog([feature])[0]["definition"], "n_epochs": raw_n, "points": entries,
            "display_step": step, "rejected_count": len(rejected), "rejected": _rows(rejected.head(150)),
            "psd": {"frequency": psd["freqs_hz"], "density": channel_power} if channel_power else None}


def _rows(frame):
    return frame.astype(object).where(frame.notna(), None).to_dict("records")


def _windows(frame, mappings, levels):
    if not mappings:
        return []
    matched = []
    for row in mappings:
        condition = row["condition"]
        if condition not in levels:
            continue
        window = frame
        if row["start_s"] is not None:
            window = window[(window.window_start_s >= row["start_s"]) & (window.window_end_s <= row["end_s"])]
        if not window.empty:
            provenance = {"timeline_source_row": row["source_row"], "interval_start_sample": row["start_sample"],
                          "interval_end_sample": row["end_sample"], "alignment_status": "VERIFIED"} if "source_row" in row else {}
            matched.append(window.assign(condition=condition, **provenance))
    return matched


def _infer(plan, values, expected, unmapped):
    results = []
    design = plan["design"]
    if design == "descriptive":
        return results
    levels = plan["conditions"] if design != "one_sample_t" else ["All retained epochs"]
    for channel in plan["channels"]:
        data = values.loc[values["channel"] == channel].dropna(subset=["value"])
        mapped = set(data["participant_id"])
        observed = data.groupby("condition")["participant_id"].nunique().to_dict()
        reason = None
        if plan["covariates"] or plan["factors"]:
            reason = "Additional covariates and factors are unavailable for this design."
        elif plan["timeline_only"] and (unmapped or not len(data)):
            reason = "Verified timeline coverage and retained participant data are required for the declared analysis."
        elif design == "one_sample_t" and unmapped:
            reason = "Verify the participant and recording identities through approved metadata before inference."
        elif design != "one_sample_t" and (unmapped or len(levels) < 2):
            reason = "Approved conditions and sufficient explicit levels are required for included recordings."
        elif design in _TWO_LEVEL and len(levels) != 2:
            reason = "Select exactly two declared conditions for this contrast."
        elif design.endswith("anova") and len(levels) < 3:
            reason = "Select at least three declared conditions for ANOVA."
        missing = set(expected) - mapped
        if design in _PAIRED:
            missing |= {p for p, group in data.groupby("participant_id") if set(group["condition"]) != set(levels)}
        if not reason and missing and plan["missing"] == "require_complete":
            reason = "Included participants lack complete requested data. Review coverage or explicitly select complete-case analysis."
        if reason:
            outcome = _not_estimable(design, reason, len(mapped), len(data))
        else:
            if design in _PAIRED:
                data = data.loc[~data["participant_id"].isin(missing)]
            outcome = run_statistical_analysis(data[["participant_id", "condition", "value"]].to_dict("records"),
                                               design=design, feature_name=plan["feature"], unit=plan["unit"],
                                               ref_mean=plan["reference_mean"] or 0, condition_order=levels,
                                               correction=plan["correction"], alpha=plan["alpha"])
        results.append({"channel": channel, **outcome, "declared_levels": levels, "n_per_level_observed": observed,
                        "n_missing_participants": len(missing), "missing_participants": sorted(missing),
                        "eligibility": "INCOMPLETE_DESIGN" if reason else "ENGINE_EVALUATED"})
    valid = [r for r in results if r["status"] == "ESTIMATED" and np.isfinite(r["p_raw"])]
    if valid:
        adjusted = multipletests([r["p_raw"] for r in valid], alpha=plan["alpha"], method=plan["correction"])[1]
        for result, p in zip(valid, adjusted, strict=True):
            result["p_adjusted"] = float(p)
    for result in results:
        result["family"] = {"declared_channels": len(plan["channels"]), "estimable_tests": len(valid), "method": plan["correction"]}
    return results


def _comparison(plan, tidy, included):
    """Map reviewed phase means to visits, groups, or each participant's paired change."""
    axis = plan["comparison_axis"]
    metadata = pd.DataFrame([{key: rec.get(key) for key in ("recording_id", "study_group", "visit")}
                             for rec in included])
    if axis == "group":
        metadata = metadata[metadata.visit.eq(plan["comparison_visit"]) | metadata.visit.isna()]
    joined = tidy.merge(metadata, on="recording_id", how="inner", validate="many_to_one")
    invalid = metadata.loc[metadata["study_group"].isna() | ~metadata["visit"].isin(["pre", "post"]), "recording_id"].tolist()
    valid = joined[joined["study_group"].notna() & joined["visit"].isin(["pre", "post"])]
    valid = valid.groupby(["participant_id", "channel", "study_group", "visit"], as_index=False).agg(
        value=("value", "mean"), n_retained_windows=("value", "count"))
    if axis == "group_time":
        index = ["participant_id", "channel", "study_group"]
        pre = valid[valid.visit.eq("pre")].drop(columns="visit")
        post = valid[valid.visit.eq("post")].drop(columns="visit")
        wide = pre.merge(post, on=index, suffixes=("_pre", "_post"), validate="one_to_one")
        summary = wide.assign(value=wide.value_post - wide.value_pre,
                              n_retained_windows=wide.n_retained_windows_pre + wide.n_retained_windows_post)
    else:
        summary = valid
    key = "visit" if axis == "visit" else "study_group"
    levels = ["pre", "post"] if axis == "visit" else sorted(metadata["study_group"].dropna().unique())
    values = summary.rename(columns={key: "condition"})[
        ["participant_id", "channel", "condition", "value", "n_retained_windows"]]
    selected = set(metadata["recording_id"])
    expected = {rec["participant_id"] for rec in included if rec["recording_id"] in selected}
    return values, levels, invalid, expected, selected


def analyze(workspace, request, progress=None):
    log = workspace.log()
    checkpoint = request.get("review_log_max_id")
    if checkpoint is not None:
        if not isinstance(checkpoint, int) or checkpoint < 0 or checkpoint > max((e["id"] for e in log), default=0):
            raise ValueError("Unknown review snapshot.")
        log = [e for e in log if e["id"] <= checkpoint]
    overview = workspace.overview(log)
    plan = make_plan(request, overview)
    included = [r for r in overview["recordings"] if r["review"] == "include" and r["qc_passed"]]
    if not included:
        raise ValueError("Review and include at least one QC-passing recording before analysis.")
    approved = next((e for e in reversed(log) if e["event"] == "metadata"), None)
    timeline = active_timelines(log)
    rows = approved_rows(log)
    if plan["timeline_only"]:
        rows = [row for row in rows if row["recording_id"] in timeline]
    window_levels = plan["conditions"]
    if plan["timeline_only"] and not window_levels and plan["design"] == "descriptive":
        window_levels = sorted({row["condition"] for row in rows if row["condition"]})
    grouped = defaultdict(list)
    for row in rows:
        if row["condition"]:
            grouped[row["recording_id"]].append(row)
    feature = plan["feature"]
    frames, psd_data, used, unmapped = [], [], [], []
    for index, rec in enumerate(included):
        rec_id = rec["recording_id"]
        if progress:
            progress({"stage": "features", "completed": index, "total": len(included) + 2,
                      "message": f"Reading verified recording {index+1} of {len(included)}"})
        record = workspace.records[rec_id]
        psd = read_json(workspace.artifact(rec_id, "psd.json"))
        chosen = [name for name in plan["channels"] if name in psd["per_channel_psd"]]
        if chosen:
            psd_data.append({"recording_id": rec_id, "participant_id": rec["participant_id"], "frequencies": psd["freqs_hz"],
                             "density": np.mean([psd["per_channel_psd"][name] for name in chosen], axis=0),
                             "channels": chosen})
        if feature not in record["feature_columns"]:
            continue
        frame = pd.read_parquet(workspace.artifact(rec_id, "features.parquet"),
            columns=["channel", "epoch_index", "window_start_s", "window_end_s", feature],
            filters=[("channel", "in", plan["channels"])])
        frame = frame.rename(columns={feature: "value"}).assign(**{key: rec[key] for key in ("participant_id", "session_id", "recording_id")},
            processing_run_id=record["processing_run_id"], source_sha256=record["source_hash"],
            feature_name=feature, unit=plan["unit"], qc_status="retained")
        if plan["timeline_only"] and plan["design"] == "one_sample_t":
            selected = [window.assign(condition="All retained epochs") for window in _windows(
                frame, grouped[rec_id], plan["conditions"] or overview["conditions"])]
            if not selected:
                unmapped.append(rec_id)
        elif (plan["conditions"] or plan["timeline_only"]) and plan["design"] != "one_sample_t":
            selected = _windows(frame, grouped[rec_id], window_levels)
            if not grouped[rec_id]:
                unmapped.append(rec_id)
        else:
            selected = [frame.assign(condition="All retained epochs")]
        if selected:
            frames.extend(selected)
            used.append(rec_id)
    names = ["participant_id", "session_id", "recording_id", "channel", "condition", "value"]
    tidy = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame(columns=names)
    tidy["value"] = pd.to_numeric(tidy["value"], errors="coerce").replace([np.inf, -np.inf], np.nan)
    per_record = tidy.groupby(["participant_id", "recording_id", "channel", "condition"], as_index=False).agg(
        value=("value", "mean"), n_retained_windows=("value", "count"))
    participants = per_record.groupby(["participant_id", "channel", "condition"], as_index=False).agg(
        value=("value", "mean"), n_retained_windows=("n_retained_windows", "sum"))
    expected = {r["participant_id"] for r in included}
    infer_plan = plan
    if plan["comparison_axis"] != "condition":
        participants, levels, invalid, expected, selected = _comparison(plan, tidy, included)
        unmapped = sorted((set(unmapped) & selected) | set(invalid))
        infer_plan = {**plan, "conditions": levels}
        if plan["comparison_axis"] == "group_time":
            plan["aggregation"] = "Within each reviewed phase, mean across retained windows per visit, then participant post minus pre. Between-group tests operate on participant change scores."
        else:
            plan["aggregation"] = "Mean retained phase feature within each reviewed participant, group and measurement visit."
    if plan["design"] not in {"descriptive", "one_sample_t"} and not plan["conditions"]:
        unmapped = [r["recording_id"] for r in included]
    if plan["design"] == "one_sample_t" and not plan["timeline_only"]:
        reviewed = {r["recording_id"] for r in rows}
        unmapped = sorted({r["recording_id"] for r in included} - reviewed)
    results = _infer(infer_plan, participants, expected, unmapped)
    overview["counts"]["analyzed"] = participants.loc[participants["value"].notna(), "participant_id"].nunique()
    summarizing = participants.rename(columns={"value": feature})
    desc = describe_features(summarizing, ["channel", "condition"], [feature])
    if not desc.empty:
        desc = desc.assign(sample_variance=desc["sample_sd"] ** 2, iqr=desc["q3"] - desc["q1"],
                           missing_fraction=desc["missing"] / (desc["n"] + desc["missing"]))
    pooled = summarizing.groupby(["participant_id", "channel"], as_index=False)[feature].mean()
    corr = cohort_correlations(pooled, [feature])
    waveform = None
    if plan["waveform"]:
        from .timeline_signal import inspect_signal

        if plan["waveform"].get("recording_id") not in {r["recording_id"] for r in included}:
            raise ValueError("Choose a QC-included recording for the publication correlation scope.")
        waveform = inspect_signal(workspace, plan["waveform"], log)
    return {"plan": plan, "overview": overview, "included": included, "used": used, "unmapped": unmapped, "log": log,
            "metadata": approved, "values": tidy, "participants": participants, "descriptives": desc,
            "correlations": corr, "inference": results, "psd": psd_data, "timelines": timeline, "waveform": waveform}
