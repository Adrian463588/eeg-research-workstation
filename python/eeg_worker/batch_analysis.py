"""Batch reports and feature aggregation with participants as the independent unit."""

from __future__ import annotations

import csv
import html
import json
from contextlib import ExitStack
from itertools import combinations
from pathlib import Path

import mne
import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from .statistics import run_statistical_analysis

_KEYS = ["participant_id", "session_id", "recording_id", "source_hash", "processing_run_id",
         "epoch_index", "window_start_s", "window_end_s", "channel", "qc_status"]


def feature_unit(name: str) -> str:
    if name.endswith("_uv2") or name == "hjorth_activity":
        return "µV²"
    if name.endswith("_uv"):
        return "µV"
    return "log-ratio" if name.startswith("faa_") else "dimensionless"


def describe_features(frame: pd.DataFrame, keys: list[str], features: list[str]) -> pd.DataFrame:
    rows = []
    for key, group in frame.groupby(keys, sort=True, dropna=False):
        values = group[features]
        summary = values.describe(percentiles=[.25, .5, .75]).T.reset_index(names="feature")
        summary = summary.rename(columns={"count": "n", "std": "sample_sd", "25%": "q1", "50%": "median", "75%": "q3"})
        summary["missing"] = len(values) - summary["n"]
        summary["unit"] = summary["feature"].map(feature_unit)
        for column, value in zip(keys, key if isinstance(key, tuple) else (key,), strict=True):
            summary[column] = value
        rows.append(summary)
    return pd.concat(rows, ignore_index=True) if rows else pd.DataFrame()


def _retained_mask(raw, intervals) -> np.ndarray:
    included = np.zeros(raw.n_times, dtype=bool)
    sfreq = raw.info["sfreq"]
    for start, end in intervals:
        included[round(start * sfreq):round(end * sfreq)] = True
    return included


def recording_correlation(path: Path, channels: list[str], intervals: list[list[float]]) -> pd.DataFrame:
    raw = mne.io.read_raw_fif(path, verbose=False)
    included = _retained_mask(raw, intervals)
    values = raw.get_data(picks=channels)[:, included]
    with np.errstate(invalid="ignore", divide="ignore"):
        coeff = np.atleast_2d(np.corrcoef(values))
    return pd.DataFrame([{"channel_a": name, "channel_b": other, "pearson_r": coeff[i, j],
                          "n_retained_unique_samples": int(included.sum())}
                         for (i, name), (j, other) in combinations(enumerate(channels), 2)
                         ], columns=["channel_a", "channel_b", "pearson_r", "n_retained_unique_samples"])


def cohort_correlations(participants: pd.DataFrame, columns: list[str]) -> pd.DataFrame:
    pairs = []
    for feature in columns:
        values = participants.pivot(index="participant_id", columns="channel", values=feature)
        if values.shape[1] < 2:
            continue
        pearson = values.corr(method="pearson", min_periods=3)
        spearman = values.corr(method="spearman", min_periods=3)
        mask = values.notna().astype(np.int64)
        counts = mask.T @ mask
        for left, right in combinations(values.columns, 2):
            pairs.append({"feature": feature, "channel_a": left, "channel_b": right,
                          "n_participants": counts.at[left, right], "pearson_r": pearson.at[left, right],
                          "spearman_rho": spearman.at[left, right]})
    return pd.DataFrame(pairs, columns=["feature", "channel_a", "channel_b", "n_participants", "pearson_r", "spearman_rho"])


def _write_tests(directory: Path, observations: pd.DataFrame, settings: dict, labels: dict) -> dict:
    if not settings.get("design"):
        return {"status": "NOT_REQUESTED"}
    feature = settings.get("feature", "rms_uv")
    if feature not in observations.columns:
        raise ValueError("The statistical feature is not in the cohort table.")
    design = settings["design"]
    if design not in {"one_sample_t", "welch_t", "paired_t", "one_way_anova", "welch_anova", "rm_anova"}:
        raise ValueError("Select a supported study design.")
    if design != "one_sample_t" and not labels:
        return {"status": "BLOCKED", "reason": "Verified study conditions are required."}
    output = []
    for channel, group in observations.groupby("channel", sort=True):
        values = group[["participant_id", "condition", feature]].rename(columns={feature: "value"}).copy()
        if design == "one_sample_t":
            values["condition"] = "all"
        if design != "one_sample_t" and values["condition"].isna().any():
            return {"status": "BLOCKED", "reason": "Verified condition mapping is incomplete."}
        result = run_statistical_analysis(values.to_dict("records"), design=design, feature_name=feature,
                                          unit=feature_unit(feature), ref_mean=float(settings.get("reference_mean", 0)))
        output.append({"channel": channel, **result})
    valid = [(item, item["p_raw"]) for item in output if isinstance(item.get("p_raw"), (int, float))
             and np.isfinite(item["p_raw"])]
    if valid:
        from statsmodels.stats.multitest import multipletests

        adjusted = multipletests([p for _, p in valid], method="fdr_bh")[1]
        for (item, _), adjusted_p in zip(valid, adjusted, strict=True):
            item["p_fdr_across_channels"] = float(adjusted_p)
    (directory / "statistical_tests.json").write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"status": "ESTIMATED" if valid else "NOT_ESTIMABLE", "design": design, "feature": feature,
            "channels_tested": len(valid)}


def _cross_participant(directory, batch_root, successful, alignment) -> dict:
    paired = [record for record in successful if record["recording_id"] in alignment]
    if not paired:
        return {"status": "BLOCKED", "reason": "Verified time alignment required."}
    n_pairs = 0
    rejected = []
    with (directory / "cross_participant_waveform_correlations.csv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["recording_a", "participant_a", "channel_a", "recording_b", "participant_b", "channel_b", "pearson_r", "n_aligned_retained_samples"])
        for left, right in combinations(paired, 2):
            left_map, right_map = (alignment[x["recording_id"]] for x in (left, right))
            if left_map["group"] != right_map["group"] or left["participant_id"] == right["participant_id"]:
                continue
            rate = float(left["sfreq_hz"])
            offsets = [entry["offset_s"] * rate for entry in (left_map, right_map)]
            starts = [round(value) for value in offsets]
            if right["sfreq_hz"] != rate or any(abs(sample - value) > 1e-6 for sample, value in zip(starts, offsets, strict=True)):
                rejected.append([left["recording_id"], right["recording_id"], "Incompatible sample rates or non-integer sample offset"])
                continue
            folders = [batch_root / entry["folder"] for entry in (left, right)]
            raws = [mne.io.read_raw_fif(folder / "cleaned_raw.fif", verbose=False) for folder in folders]
            manifests = [json.loads((folder / "preprocessing_manifest.json").read_text(encoding="utf-8")) for folder in folders]
            lo = max(starts)
            hi = min(start + raw.n_times for start, raw in zip(starts, raws, strict=True))
            if hi <= lo:
                rejected.append([left["recording_id"], right["recording_id"], "No common sample interval"])
                continue
            masks = [_retained_mask(raw, manifest["time_intervals_s"])[lo-start:hi-start]
                     for start, raw, manifest in zip(starts, raws, manifests, strict=True)]
            keep = masks[0] & masks[1]
            count = int(keep.sum())
            if count < 3:
                rejected.append([left["recording_id"], right["recording_id"], "Insufficient shared retained samples"])
                continue
            data = [raw.get_data(picks=record["feature_channels"], start=lo-start, stop=hi-start)[:, keep]
                    for start, raw, record in zip(starts, raws, (left, right), strict=True)]
            split = len(data[0])
            with np.errstate(divide="ignore", invalid="ignore"):
                corr = np.corrcoef(np.concatenate(data))[:split, split:]
            for i, a in enumerate(left["feature_channels"]):
                for j, b in enumerate(right["feature_channels"]):
                    writer.writerow([left["recording_id"], left["participant_id"], a, right["recording_id"],
                                     right["participant_id"], b, corr[i, j] if np.isfinite(corr[i, j]) else "", count])
            n_pairs += 1
    pd.DataFrame(rejected, columns=["recording_a", "recording_b", "reason"]).to_csv(
        directory / "cross_participant_exclusions.csv", index=False)
    return {"status": "ESTIMATED" if n_pairs else "NOT_ESTIMABLE", "recording_pairs": n_pairs,
            "excluded_pairs": len(rejected), "method": "Descriptive Pearson on common retained samples, without p-values."}


def aggregate_batch(directory: Path, batch_root: Path, successful: list[dict], settings: dict, labels: dict, alignment: dict) -> dict:
    schema_by_recording = []
    summaries = []
    columns = sorted({feature for record in successful for feature in record["feature_columns"]})
    channels = sorted({channel for record in successful for channel in record["feature_channels"]})
    epoch_indices = []
    with ExitStack() as stack:
        wide_writer = long_writer = None
        for record in successful:
            folder = batch_root / record["folder"]
            frame = pd.read_parquet(folder / "features.parquet")
            for feature in set(columns) - set(frame.columns):
                frame[feature] = np.nan
            frame[columns] = frame[columns].astype(float)
            frame["condition"] = pd.Series(labels.get(record["recording_id"]), index=frame.index, dtype="string")
            observations = frame.groupby(["participant_id", "recording_id", "channel"], as_index=False)[columns].mean()
            observations["condition"] = labels.get(record["recording_id"])
            summaries.append(observations)
            frame = frame[[*_KEYS, "condition", *columns]]
            table = pa.Table.from_pandas(frame, preserve_index=False)
            if wide_writer is None:
                wide_writer = stack.enter_context(pq.ParquetWriter(directory / "cohort_features.parquet", table.schema))
            wide_writer.write_table(table)
            for feature in columns:
                tidy = frame[[*_KEYS, "condition"]].assign(feature_name=feature, value=frame[feature].astype(float),
                                                           unit=feature_unit(feature))
                table = pa.Table.from_pandas(tidy, preserve_index=False)
                if long_writer is None:
                    long_writer = stack.enter_context(pq.ParquetWriter(directory / "cohort_features_long.parquet", table.schema))
                long_writer.write_table(table)
            schema_by_recording.append({"recording_id": record["recording_id"], "channels": record["feature_channels"],
                                        "missing_channels": sorted(set(channels) - set(record["feature_channels"])),
                                        "missing_features": sorted(set(columns) - set(record["feature_columns"]))})
            retained = pd.read_parquet(folder / "epochs_index.parquet").dropna(subset=["epoch_index"])
            retained["epochs_fif"] = (Path(record["folder"]) / "epochs_clean-epo.fif").as_posix()
            retained["tensor_npy"] = (Path(record["folder"]) / "epochs_tensor.npy").as_posix()
            retained["recording_id"] = record["recording_id"]
            retained["participant_id"] = record["participant_id"]
            retained["session_id"] = record["session_id"]
            epoch_indices.append(retained)
    observations = pd.concat(summaries, ignore_index=True)
    participants = observations.groupby(["participant_id", "channel"], as_index=False)[columns].mean()
    participants.to_csv(directory / "participant_channel_means.csv", index=False)
    describe_features(participants, ["channel"], columns).to_csv(directory / "cohort_eda.csv", index=False)
    cohort_correlations(participants, columns).to_csv(directory / "cohort_channel_correlations.csv", index=False)
    pd.concat(epoch_indices).to_parquet(directory / "raw_epoch_index.parquet", index=False)
    (directory / "channel_schema.json").write_text(json.dumps({"policy": "exact_channel_name_union",
        "channel_union": channels, "recordings": schema_by_recording}, indent=2), encoding="utf-8")
    tests = _write_tests(directory, observations, settings, labels)
    return {"participants": int(participants["participant_id"].nunique()), "channels": len(channels),
            "statistics": tests, "cross_participant_waveform": _cross_participant(directory, batch_root, successful, alignment),
            "supervised_ml": {"status": "BLOCKED" if not labels else "READY_FOR_REVIEW",
                              "reason": "Verified labels and subject-aware split validation are required before training."}}


def report_html(title: str, frame: pd.DataFrame, detail: str = "") -> str:
    return (f"<!doctype html><html lang='en'><meta charset='utf-8'><title>{html.escape(title)}</title>"
            f"<body><h1>{html.escape(title)}</h1><p>{html.escape(detail)}</p>{frame.to_html(index=False, escape=True)}</body></html>")
