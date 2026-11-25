"""Bounded waveform inspection and physical-unit spectral displays."""

from __future__ import annotations

from contextlib import contextmanager

import numpy as np
import pandas as pd
from scipy.signal import butter, sosfiltfilt, spectrogram

from .importer import _load_native_raw
from .qeeg_spectral import BANDS, EEG32_BANDS, sensor_proposal, sensors
from .viewer import _decimate_traces


def describe_channels(inst, manifest, review):
    usable, exclusions = sensors(inst, manifest)
    per_channel = {
        row["channel"]: row for row in manifest["qc_summary"].get("per_channel", [])
    }
    proposals = {row["original"]: row for row in review.get("labels", [])}
    result = []
    for name, kind in zip(inst.ch_names, inst.get_channel_types(), strict=True):
        proposed = proposals.get(name, {})
        site = proposed.get("proposed")
        code = (site or "").casefold()
        region = next(
            (
                region
                for prefix, region in (
                    ("fp", "Frontal"),
                    ("af", "Frontal"),
                    ("ft", "Temporal"),
                    ("tp", "Temporal"),
                    ("f", "Frontal"),
                    ("c", "Central"),
                    ("p7", "Temporal"),
                    ("p8", "Temporal"),
                    ("p", "Parietal"),
                    ("o", "Occipital"),
                    ("t", "Temporal"),
                )
                if code.startswith(prefix)
            ),
            "Unknown",
        )
        metrics = per_channel.get(name)
        reasons = [
            key
            for key in ("flatline", "clipped", "has_nan")
            if metrics and metrics.get(key)
        ]
        reason = exclusions.get(name)
        state = (
            "BAD"
            if reason == "preprocessing_bad_channel"
            else "UNKNOWN"
            if reason or not metrics
            else "REVIEW"
            if not site
            else "GOOD"
        )
        result.append(
            {
                "channel": name,
                "type": kind,
                "site": site,
                "reference": proposed.get("reference") or sensor_proposal(name)[1],
                "coordinate_m": review.get("positions_m", {}).get(name),
                "region": region,
                "qc": state,
                "reason": ", ".join(reasons) or reason,
                "metrics": metrics,
                "eligible": name in usable,
            }
        )
    return result


def alignment_issue(raw, cleaned, manifest):
    if raw is None:
        return "The verified original recording is unavailable."
    if manifest["reference_applied"] != "recorded":
        return "Cleaning changed the EEG reference. Raw and cleaned traces cannot share an overlay."
    if (
        raw.n_times != cleaned.n_times
        or raw.first_samp != cleaned.first_samp
        or raw.info["sfreq"] != cleaned.info["sfreq"]
        or raw.info["meas_date"] != cleaned.info["meas_date"]
    ):
        return "Raw and cleaned recordings have different time origins, sample rates, or lengths."
    if (
        raw.ch_names != cleaned.ch_names
        or raw.get_channel_types() != cleaned.get_channel_types()
    ):
        return "Raw and cleaned recordings have different channel identities or units."
    if any(
        a["unit"] != b["unit"]
        for a, b in zip(raw.info["chs"], cleaned.info["chs"], strict=True)
    ):
        return "Raw and cleaned channel units differ."
    return None


@contextmanager
def compared_original(record, paths, opened):
    from .qeeg import original_file, verify_original

    cleaned, manifest, kind, _ = opened
    with original_file(record, paths) as path:
        raw = None
        if path:
            verify_original(record, path)
            raw = _load_native_raw(path, path.suffix.lower(), preload=False)
        reason = (
            alignment_issue(raw, cleaned, manifest)
            if kind == "cleaned_continuous_fif"
            else "A continuous cleaned FIF is required for an aligned overlay."
        )
        try:
            yield raw, reason
        finally:
            if raw is not None:
                raw.close()


def time_frequency(signal, rate, start):
    window = round(rate)
    if window < 4 or len(signal) < window:
        return None
    frequency, times, values = spectrogram(
        signal,
        rate,
        window="hann",
        nperseg=window,
        noverlap=window // 2,
        scaling="density",
        mode="psd",
    )
    valid = frequency <= min(rate / 2, 45)
    return frequency[valid], times + start, values[valid]


def spectrum_artifact(folder, analyses):
    rows = []
    for analysis in analyses:
        spectrum = analysis["density"]
        frequencies = spectrum["frequency_hz"]
        keep = frequencies <= analysis["evidence"]["spectral"]["measured_range_hz"][1]
        for data_type in ("cleaned", "raw"):
            values = spectrum[data_type]
            if values is None:
                continue
            for index, name in enumerate(spectrum["channels"]):
                count = int(spectrum["accepted_windows"][index])
                rows.append(
                    dict(
                        analysis["identity"],
                        role=analysis["rows"][0]["role"],
                        signal=data_type,
                        channel=name,
                        accepted_windows=count,
                        frequency_hz=frequencies[keep].tolist(),
                        density_uv2_hz=values[index, keep].tolist() if count else None,
                    )
                )
    pd.DataFrame(rows).to_parquet(folder / "psd.parquet", index=False)


def spectrum_preview(file):
    psd = pd.read_parquet(file)
    valid = psd[psd.accepted_windows > 0]
    output = []
    for (role, signal), group in valid.groupby(["role", "signal"], sort=False):
        freq = group.iloc[0].frequency_hz
        step = max(1, int(np.ceil(len(freq) / 800)))
        output.append(
            {
                "role": role,
                "signal": signal,
                "frequency_hz": freq[::step].tolist(),
                "density_uv2_hz": np.mean(np.stack(group.density_uv2_hz), axis=0)[
                    ::step
                ].tolist(),
            }
        )
    return output


def channel_spectra_preview(file, max_points=200):
    psd = pd.read_parquet(file)
    valid = psd[(psd.accepted_windows > 0) & (psd.signal == "cleaned")]
    if valid.empty:
        return None
    primary_role = valid.iloc[0].role
    group = valid[valid.role == primary_role]
    freq = np.asarray(group.iloc[0].frequency_hz, dtype=float)
    step = max(1, int(np.ceil(len(freq) / max_points)))
    channels = {}
    stacked = []
    for row in group.itertuples(index=False):
        density = np.asarray(row.density_uv2_hz, dtype=float)
        if density.shape == freq.shape and np.isfinite(density).all():
            channels[row.channel] = density[::step].tolist()
            stacked.append(density[::step])
    if not channels:
        return None
    return {
        "frequency_hz": freq[::step].tolist(),
        "channels": channels,
        "mean_uv2_hz": np.mean(np.stack(stacked), axis=0).tolist(),
    }


def waveform_request(request, record, paths, opened):
    from .qeeg import time_samples

    clean, manifest, kind, _ = opened
    if kind != "cleaned_continuous_fif":
        raise ValueError(
            "This run has retained epochs only. Run cleaning to create a continuous FIF for interactive viewing."
        )
    rate, size = float(clean.info["sfreq"]), int(clean.n_times)
    channels = request.get("channels")
    if (
        not isinstance(channels, list)
        or not 1 <= len(channels) <= 64
        or len(set(channels)) != len(channels)
        or any(name not in clean.ch_names for name in channels)
    ):
        raise ValueError("Choose 1–64 distinct channels for the waveform.")
    mode = request.get("mode", "cleaned")
    if mode not in {"cleaned", "both", "raw"}:
        raise ValueError("Choose Raw, Cleaned or Both.")
    start, end = time_samples(request["time_range_s"], rate, size)
    if end - start > rate * 60 or (end - start) * len(channels) > 2_000_000:
        raise ValueError("Show a shorter window or select fewer channels.")
    band = request.get("band_filter")
    raw_bounds = request.get("band_bounds")
    if raw_bounds is not None:
        if not isinstance(raw_bounds, (list, tuple)) or len(raw_bounds) != 2:
            raise ValueError("Band bounds require low and high frequencies in Hz.")
        bounds = (float(raw_bounds[0]), float(raw_bounds[1]))
    else:
        bounds = {**BANDS, **EEG32_BANDS}.get(band)
    if band and (
        not bounds
        or not manifest["effective_passband_hz"][0]
        <= bounds[0]
        < bounds[1]
        <= min(rate / 2 - 1e-6, manifest["effective_passband_hz"][1])
    ):
        raise ValueError(
            "This waveform band exceeds the cleaned recording's passband or Nyquist."
        )

    def samples(inst):
        if not set(channels).issubset(inst.ch_names):
            raise ValueError(
                "At least one selected channel is missing from the original."
            )
        data = inst.get_data(picks=channels, start=start, stop=end, units="uV")
        if not np.isfinite(data).all():
            raise ValueError("Selected waveform contains non-finite samples.")
        return data

    raw_data = None
    overlay_issue = None
    if mode != "cleaned":
        with compared_original(record, paths, opened) as (raw, overlay_issue):
            if (
                raw is not None
                and raw.info["sfreq"] == rate
                and raw.n_times >= end
                and (mode == "raw" or not overlay_issue)
            ):
                raw_data = samples(raw)
        if raw_data is None:
            mode = "cleaned"
    clean_data = samples(clean) if mode != "raw" else None
    shown = raw_data if mode == "raw" else clean_data
    if band:
        if mode != "cleaned" or end - start < rate * 2:
            raise ValueError(
                "Band-isolated display requires a cleaned window of at least two seconds."
            )
        padding = int(rate * 2)
        left, right = max(0, start - padding), min(size, end + padding)
        signal = clean.get_data(picks=channels, start=left, stop=right, units="uV")
        sos = butter(4, bounds, btype="bandpass", output="sos", fs=rate)
        clean_data = shown = sosfiltfilt(sos, signal, axis=1)[
            :, start - left : end - left
        ]
    bad = set(manifest["qc_summary"]["bad_channels"])
    annotations = [
        {
            "start": float(ann["onset"] - clean.first_time),
            "end": float(ann["onset"] - clean.first_time + ann["duration"]),
            "label": str(ann["description"]),
        }
        for ann in clean.annotations
        if str(ann["description"]).lower().startswith("bad")
    ]
    annotations += [
        {
            "start": row["window_start_s"],
            "end": row["window_end_s"],
            "label": row["reason"] or "Rejected epoch",
        }
        for row in manifest.get("epoch_decisions", [])
        if row["qc_status"] == "rejected"
    ]
    spectrogram_channel = request.get("spectrogram_channel")
    image = None
    if spectrogram_channel in channels:
        tf = time_frequency(
            shown[channels.index(spectrogram_channel)], rate, start / rate
        )
        if tf:
            freq, times, density = tf
            image = {
                "frequency_hz": freq.tolist(),
                "times_s": times.tolist(),
                "density_uv2_hz": density.tolist(),
                "channel": spectrogram_channel,
            }
    cursor_values = []
    cursor_channel = request.get("cursor_channel")
    if cursor_channel in channels:
        data = shown[channels.index(cursor_channel)]
        for time in request.get("cursors_s", [])[:2]:
            index = round(float(time) * rate) - start
            if 0 <= index < len(data) and np.isfinite(data[index]):
                cursor_values.append(
                    {"time_s": (start + index) / rate, "uv": float(data[index])}
                )
    return {
        "start_s": start / rate,
        "end_s": end / rate,
        "duration_s": size / rate,
        "sample_rate_hz": rate,
        "mode": mode,
        "overlay_issue": overlay_issue,
        "cleaned": _decimate_traces(channels, clean_data, bad, 320)
        if clean_data is not None
        else [],
        "raw": _decimate_traces(channels, raw_data, bad, 320)
        if raw_data is not None
        else [],
        "annotations": [
            row
            for row in annotations
            if row["end"] >= start / rate and row["start"] <= end / rate
        ][:500],
        "spectrogram": image,
        "cursors": cursor_values,
        "band_filter": band,
    }
