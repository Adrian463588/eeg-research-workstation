"""QC-aware sample selection, waveform inspection and channel statistics."""

from __future__ import annotations

import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import mne
import numpy as np
import pandas as pd
from scipy.stats import rankdata

from .batch_sources import local_path
from .importer import compute_sha256
from .research_store import resolve_below, write_json
from .timeline import active_timelines, marker_catalog


def _requested_ranges(request, timeline, epochs, size, rate):
    scope = request.get("scope", "whole")
    intervals = timeline["payload"]["intervals"] if timeline else []
    if scope == "whole":
        return [(0, size)]
    if scope in {"interval", "condition"}:
        if not intervals:
            raise ValueError("REVIEW_REQUIRED: approve the recording's timeline before selecting conditions.")
        if scope == "interval":
            rows = [row for row in intervals if row["source_row"] == request.get("source_row")]
        else:
            rows = [row for row in intervals if row["condition"] == request.get("condition")]
        if not rows:
            raise ValueError("Select a verified interval or condition for this recording.")
        return [(row["start_sample"], row["end_sample"]) for row in rows]
    if scope == "epoch":
        selected = epochs[epochs["candidate_index"] == request.get("candidate_index")]
        if selected.empty or selected.iloc[0]["qc_status"] != "retained":
            raise ValueError("Choose a retained epoch's candidate index.")
        return [(round(selected.iloc[0]["window_start_s"] * rate), round(selected.iloc[0]["window_end_s"] * rate))]
    raise ValueError("Unknown EEG analysis scope.")


def _coverage(size, lower, upper, epochs, rate):
    cover = np.zeros(size, dtype=bool)
    for start, end in zip(lower, upper, strict=True):
        cover[start:end] = True
    good = np.zeros(size, dtype=bool)
    for status in ("retained", "rejected"):
        for row in epochs.loc[epochs.qc_status == status, ["window_start_s", "window_end_s"]].itertuples(index=False):
            good[round(row.window_start_s * rate):round(row.window_end_s * rate)] = status == "retained"
    return cover & good, int(cover.sum())


def _selection(workspace, request, log):
    rec = request["recording_id"]
    record = workspace.records.get(rec)
    if not record:
        raise ValueError("Choose a verified recording.")
    path = workspace.artifact(rec, "cleaned_raw.fif")
    raw = mne.io.read_raw_fif(path, verbose=False)
    obs = marker_catalog(workspace, rec)
    rate, size = float(raw.info["sfreq"]), int(raw.n_times)
    if obs["sfreq"] != rate or obs["samples"] != size:
        raise ValueError("Cleaned sample grid differs from its recording provenance.")
    if size > 15_000_000:
        raise ValueError("Recording exceeds the sample coverage budget for a timeline operation.")
    markers = active_timelines(log).get(rec)
    epochs = pd.read_parquet(workspace.artifact(rec, "epochs_index.parquet"))
    spans = _requested_ranges(request, markers, epochs, size, rate)
    # The same selected sample cannot enter twice when input epochs overlap.
    mask, requested_samples = _coverage(size, *zip(*spans, strict=True), epochs, rate)
    transitions = np.flatnonzero(np.diff(np.r_[False, mask, False]))
    segments = [{"start_sample": int(left), "end_sample": int(right),
                 "start_s": left / rate, "end_s": right / rate, "n_samples": int(right - left)}
                for left, right in transitions.reshape(-1, 2)]
    return record, raw, obs, markers, segments, requested_samples


def channel_statistics(data, channels, method):
    if method not in {"pearson", "spearman"}:
        raise ValueError("Choose Pearson or Spearman correlation.")
    n = data.shape[1]
    valid = np.isfinite(data).all(axis=1) & (np.ptp(data, axis=1) > 0)
    matrix = np.full((len(channels), len(channels)), np.nan)
    if n >= 3 and valid.any():
        values = data[valid]
        if method == "spearman":
            values = rankdata(values, axis=1)
        matrix[np.ix_(valid, valid)] = np.clip(np.corrcoef(values), -1.0, 1.0)

    def value(x):
        return float(x) if np.isfinite(x) else None

    pairs = [{"channel_a": ch, "channel_b": channels[j], "coefficient": value(matrix[i, j]),
              "n_samples": n, "status": "DESCRIPTIVE" if np.isfinite(matrix[i, j]) else "UNDEFINED"}
             for i, ch in enumerate(channels) for j in range(i + 1, len(channels))]
    descriptives = []
    for channel, values in zip(channels, data, strict=True):
        finite = values[np.isfinite(values)]
        count = len(finite)
        row = {"channel": channel, "n": count, "missing": n - count, "unit": "µV", "variance_unit": "µV²"}
        if count:
            q1, median, q3 = np.percentile(finite, [25, 50, 75])
            row.update(mean=value(finite.mean()), sample_sd=value(finite.std(ddof=1)) if count > 1 else None,
                       variance=value(finite.var(ddof=1)) if count > 1 else None, min=value(finite.min()), max=value(finite.max()),
                       median=value(median), q1=value(q1), q3=value(q3), iqr=value(q3 - q1),
                       rms=value(np.sqrt(np.mean(finite**2))), peak_to_peak=value(np.ptp(finite)))
        descriptives.append(row)
    return {"matrix": [[value(x) for x in row] for row in matrix], "pairs": pairs, "descriptives": descriptives,
            "invalid_channels": [ch for ch, ok in zip(channels, valid, strict=True) if not ok]}


def inspect_signal(workspace, request, log=None, progress=None):
    if progress:
        progress({"stage": "selection", "completed": 0, "total": 2, "message": "Validating cleaned signal and selected QC coverage"})
    log = workspace.log() if log is None else log
    rec = request["recording_id"]
    record, raw, observation, entry, segments, asked = _selection(workspace, request, log)
    channels = record["feature_channels"]
    n = sum(row["n_samples"] for row in segments)
    result = {"recording_id": rec, "scope": request.get("scope", "whole"), "method": request.get("method", "pearson"),
              "requested_samples": asked, "n_samples": n, "excluded_samples": asked - n, "channels": channels,
              "segments": segments[:250], "segment_count": len(segments), "sfreq_hz": observation["sfreq"],
              "intervals": entry["payload"]["intervals"] if entry else [], "review_id": entry["id"] if entry else None,
              "markers": observation["markers"][:500], "marker_count": len(observation["markers"])}
    if n == 0:
        return {**result, "status": "NOT_ESTIMABLE", "reason": "The requested interval has no retained QC sample coverage.",
                "matrix": [], "pairs": [], "descriptives": [], "traces": []}
    if not channels or n * len(channels) > 12_000_000:
        raise ValueError("The selected scope has no usable channels or exceeds the exact correlation memory budget.")
    data = np.empty((len(channels), n))
    position = 0
    for row in segments:
        count = row["n_samples"]
        data[:, position:position + count] = raw.get_data(picks=channels, start=row["start_sample"], stop=row["end_sample"], units="uV")
        position += count
    if progress:
        progress({"stage": "correlation", "completed": 1, "total": 2, "message": "Computing synchronous channel summaries"})
    numeric = channel_statistics(data, channels, result["method"])
    # Show a bounded, contiguous envelope so the plot never connects samples over a rejected gap.
    first = segments[0]
    points_stop = first["end_sample"]
    bins = np.array_split(data[:4, :first["n_samples"]], min(300, first["n_samples"]), axis=1)
    edges = np.cumsum([0, *[block.shape[1] for block in bins]])
    times = (first["start_sample"] + edges[:-1]) / observation["sfreq"]
    lines = [{"channel": channel, "times_s": times.tolist(),
              "min_uv": [float(block[i].min()) if np.isfinite(block[i]).all() else None for block in bins],
              "max_uv": [float(block[i].max()) if np.isfinite(block[i]).all() else None for block in bins]}
             for i, channel in enumerate(channels[:4])]
    return {**result, **numeric, "status": "ESTIMATED" if n >= 3 and len(numeric["invalid_channels"]) < len(channels) - 1 else "NOT_ESTIMABLE",
            "reason": None if n >= 3 and len(numeric["invalid_channels"]) < len(channels) - 1 else
            "Correlation needs three synchronous samples and at least two nonconstant finite channels.",
            "traces": lines, "preview_range_s": [first["start_s"], points_stop / observation["sfreq"]]}


def export_segments(workspace, request, progress=None):
    if request.get("scope") not in {"interval", "condition"}:
        raise ValueError("Select a verified interval or condition to export cleaned segments.")
    log = workspace.log()
    record, raw, obs, entry, segments, asked = _selection(workspace, request, log)
    if not segments:
        raise ValueError("No retained QC samples are available for the selected condition.")
    if len(segments) > 250:
        raise ValueError("Too many discontinuous ranges. Select a smaller verified interval.")
    target = local_path(Path(request["destination"])).resolve()
    if target.is_relative_to(workspace.batch_dir) or target.is_relative_to(workspace.root):
        raise ValueError("Select a local destination outside the original batch and workspace.")
    target.mkdir(parents=True, exist_ok=True)
    final = target / f"cleaned-segments-{uuid4().hex[:12]}"
    with TemporaryDirectory(prefix=".segments-", dir=target) as temporary:
        stage = Path(temporary) / "publish"
        stage.mkdir()
        for index, row in enumerate(segments, 1):
            if progress:
                progress({"stage": "segment", "completed": index - 1, "total": len(segments), "message": "Writing verified cleaned sample ranges"})
            name = f"segment-{index:03d}_raw.fif"
            # Create a derived RawArray so EDF subject info, device dates and free-text
            # annotations do not travel with the export.
            channels = record["feature_channels"]
            data = raw.get_data(picks=channels, start=row["start_sample"], stop=row["end_sample"])
            info = mne.create_info(channels, obs["sfreq"], "eeg")
            mne.io.RawArray(data, info, verbose=False).save(stage / name, fmt="double", verbose=False)
            row.update(filename=name, sha256=compute_sha256(stage / name))
        pd.DataFrame(segments).to_parquet(stage / "segment_index.parquet", index=False)
        write_json(stage / "manifest.json", {"schema": 1, "operation": "verified_condition_segments",
                   "source_sha256": obs["source_sha256"], "cleaned_sha256": record["artifacts"]["cleaned_raw.fif"],
                   "timeline_review_id": entry["id"], "timeline_signature": entry["payload"]["signature"],
                   "requested_samples": asked, "retained_samples": sum(row["n_samples"] for row in segments),
                   "sfreq_hz": obs["sfreq"], "time_basis": "recording_relative_samples", "units": "V",
                   "segment_index_sha256": compute_sha256(stage / "segment_index.parquet"), "segments": segments})
        stage.rename(final)
    return {"path": str(resolve_below(target, final.name)), "segments": len(segments),
            "manifest_sha256": hashlib.sha256((final / "manifest.json").read_bytes()).hexdigest()}
