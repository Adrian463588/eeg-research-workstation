"""Decimated multichannel waveform windowing and Welch PSD viewer computation."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import mne
import numpy as np

from .spectral import (
    eeg_picks,
    measured_bands,
    spectrum_interval,
    spectrum_limits,
    welch_density,
)


def _decimate_traces(
    ch_names: list[str],
    data_uv: np.ndarray,
    bad_set: set[str],
    max_buckets: int,
) -> list[dict[str, Any]]:
    n_samples = data_uv.shape[1]
    n_buckets = max(1, min(max_buckets, n_samples))
    traces: list[dict[str, Any]] = []
    for idx, ch_name in enumerate(ch_names):
        vec = np.nan_to_num(data_uv[idx], nan=0.0, posinf=0.0, neginf=0.0)
        splits = np.array_split(vec, n_buckets)
        min_uv = [round(float(np.min(seg)), 3) for seg in splits if seg.size > 0]
        max_uv = [round(float(np.max(seg)), 3) for seg in splits if seg.size > 0]
        rms_uv = float(np.sqrt(np.mean(vec**2))) if vec.size else 0.0
        ptp_uv = float(np.ptp(vec)) if vec.size else 0.0
        traces.append(
            {
                "channel": ch_name,
                "is_bad": ch_name in bad_set,
                "rms_uv": round(rms_uv, 3),
                "ptp_uv": round(ptp_uv, 3),
                "flatline": bool(ptp_uv < 0.2),
                "clipping": bool(np.mean(np.abs(vec) > 500.0) > 0.05),
                "min_uv": min_uv,
                "max_uv": max_uv,
            }
        )
    return traces


def _apply_montage_to_window(
    ch_names: list[str],
    data_uv: np.ndarray,
    bad_set: set[str],
    montage: str,
) -> tuple[list[str], np.ndarray, set[str]]:
    if montage == "Average Reference":
        good_indices = [idx for idx, name in enumerate(ch_names) if name not in bad_set]
        if len(good_indices) >= 2:
            avg_ref = np.mean(data_uv[good_indices], axis=0, keepdims=True)
            return ch_names, data_uv - avg_ref, bad_set
        return ch_names, data_uv, bad_set

    if montage == "Bipolar Longitudinal" and len(ch_names) >= 2:
        preferred_pairs = [
            ("Fp1", "F3"),
            ("F3", "C3"),
            ("C3", "O1"),
            ("Fp2", "F4"),
            ("F4", "C4"),
            ("C4", "O2"),
        ]
        from .features import resolve_electrode_name

        name_to_idx = {name: i for i, name in enumerate(ch_names)}
        selected_pairs: list[tuple[str, str]] = []
        for a_base, b_base in preferred_pairs:
            a_actual = resolve_electrode_name(ch_names, a_base)
            b_actual = resolve_electrode_name(ch_names, b_base)
            if a_actual and b_actual:
                selected_pairs.append((a_actual, b_actual))
        if not selected_pairs:
            selected_pairs = [(ch_names[i], ch_names[i + 1]) for i in range(len(ch_names) - 1)]
        bip_names: list[str] = []
        bip_rows: list[np.ndarray] = []
        bip_bads: set[str] = set()
        for a, b in selected_pairs:
            label = f"{a}-{b}"
            bip_names.append(label)
            bip_rows.append(data_uv[name_to_idx[a]] - data_uv[name_to_idx[b]])
            if a in bad_set or b in bad_set:
                bip_bads.add(label)
        return bip_names, np.vstack(bip_rows), bip_bads

    return ch_names, data_uv, bad_set


def read_waveform_window(
    fif_path: Path,
    start_s: float = 0.0,
    duration_s: float = 10.0,
    max_buckets: int = 400,
    bad_channels: list[str] | None = None,
    montage: str = "10-20 Standard",
) -> dict[str, Any]:
    """Return min/max decimated envelopes in µV for fast low-memory frontend rendering."""
    raw = mne.io.read_raw_fif(Path(fif_path), preload=False, verbose=False)
    sfreq = float(raw.info["sfreq"])
    total_s = float(raw.n_times / sfreq)
    clamped_start = max(0.0, min(start_s, max(0.0, total_s - 0.1)))
    start_idx = round(clamped_start * sfreq)
    stop_idx = min(raw.n_times, round((clamped_start + duration_s) * sfreq))
    if stop_idx <= start_idx:
        stop_idx = min(raw.n_times, start_idx + int(sfreq))

    data_uv = raw.get_data(start=start_idx, stop=stop_idx) * 1e6
    bad_set = set(bad_channels or []) | set(raw.info.get("bads", []))
    out_names, out_uv, out_bads = _apply_montage_to_window(list(raw.ch_names), data_uv, bad_set, montage)
    traces = _decimate_traces(out_names, out_uv, out_bads, max_buckets)

    events = [
        {
            "onset_s": float(ann["onset"]),
            "duration_s": float(ann["duration"]),
            "description": str(ann["description"]),
        }
        for ann in raw.annotations
    ]
    return {
        "start_s": float(start_idx / sfreq),
        "end_s": float(stop_idx / sfreq),
        "total_duration_s": total_s,
        "sfreq_hz": sfreq,
        "unit": "uV",
        "montage": montage,
        "traces": traces,
        "events": events,
    }


def compute_welch_psd(
    fif_path: Path,
    fmin_hz: float = 0.5,
    fmax_hz: float = 45.0,
    nperseg: int | None = None,
) -> dict[str, Any]:
    """Compute Welch PSD (µV^2/Hz) safely clamped to Nyquist on raw or epoched FIF."""
    path = Path(fif_path)
    is_epochs = path.name.endswith(("-epo.fif", "_epo.fif", "-epo.fif.gz", "_epo.fif.gz"))
    recording = (
        mne.read_epochs(path, preload=True, verbose=False)
        if is_epochs else mne.io.read_raw_fif(path, preload=False, verbose=False)
    )
    sfreq = float(recording.info["sfreq"])
    picks = eeg_picks(recording.info)
    ch_names = [recording.ch_names[idx] for idx in picks]
    data_uv = recording.get_data(picks=picks) * 1e6
    if not data_uv.size or not np.isfinite(data_uv).all():
        raise ValueError("PSD needs retained, finite EEG samples.")
    freqs, psd = welch_density(data_uv, sfreq, nperseg)
    if is_epochs:
        psd = psd.mean(axis=0)

    nyquist = sfreq / 2.0
    limits = spectrum_limits(recording.info, freqs, fmin_hz, fmax_hz)
    sel_freqs, sel_psd = spectrum_interval(freqs, psd, *limits)
    mean_psd = np.mean(sel_psd, axis=0)
    band_ranges, band_powers = measured_bands(freqs, psd.mean(axis=0), limits)
    total_power = float(np.trapezoid(mean_psd, sel_freqs))

    return {
        "sfreq_hz": sfreq,
        "nyquist_hz": nyquist,
        "fmin_applied_hz": limits[0],
        "fmax_applied_hz": limits[1],
        "signal_source": "retained_epochs" if is_epochs else "raw_continuous",
        "n_epochs": len(recording) if is_epochs else None,
        "n_channels": len(ch_names),
        "excluded_channels": [name for name in recording.ch_names if name not in ch_names],
        "unit": "uV^2/Hz",
        "freqs_hz": sel_freqs.tolist(),
        "mean_psd_uv2_hz": mean_psd.tolist(),
        "per_channel_psd": dict(zip(ch_names, sel_psd.tolist(), strict=True)),
        "total_power_uv2": total_power,
        "band_ranges_hz": band_ranges,
        "band_summary_uv2": {name: float(power) for name, power in band_powers.items()},
        "band_summary_rel_pct": {
            name: 100 * float(power) / total_power
            for name, power in band_powers.items()
        } if total_power else {},
    }
