"""Decimated multichannel waveform windowing and Welch PSD viewer computation."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import mne
import numpy as np
from scipy.signal import welch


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
    nperseg: int = 512,
) -> dict[str, Any]:
    """Compute Welch PSD (µV^2/Hz) safely clamped to Nyquist on raw or epoched FIF."""
    path = Path(fif_path)
    if path.name.endswith("-epo.fif"):
        epochs = mne.read_epochs(path, preload=True, verbose=False)
        sfreq = float(epochs.info["sfreq"])
        ch_names = list(epochs.ch_names)
        data_uv = epochs.get_data(copy=True) * 1e6  # [epochs, ch, samples]
        seg_len = min(int(nperseg), data_uv.shape[2])
        freqs, psd_ep = welch(data_uv, fs=sfreq, nperseg=seg_len, axis=-1)
        psd = np.mean(psd_ep, axis=0)  # [ch, freqs]
    else:
        raw = mne.io.read_raw_fif(path, preload=True, verbose=False)
        sfreq = float(raw.info["sfreq"])
        ch_names = list(raw.ch_names)
        data_uv = raw.get_data() * 1e6
        seg_len = min(int(nperseg), data_uv.shape[1])
        freqs, psd = welch(data_uv, fs=sfreq, nperseg=seg_len, axis=-1)

    nyquist = sfreq / 2.0
    effective_fmax = min(float(fmax_hz), nyquist)
    mask = (freqs >= fmin_hz) & (freqs <= effective_fmax)
    sel_freqs = freqs[mask]
    sel_psd = psd[:, mask]

    per_channel = {
        ch_name: [round(float(val), 5) for val in sel_psd[idx]]
        for idx, ch_name in enumerate(ch_names)
    }
    bands = {
        "delta": (0.5, 4.0),
        "theta": (4.0, 8.0),
        "alpha": (8.0, 13.0),
        "beta": (13.0, 30.0),
        "gamma": (30.0, 45.0),
    }
    mean_psd = np.mean(sel_psd, axis=0)
    df = float(sel_freqs[1] - sel_freqs[0]) if len(sel_freqs) > 1 else 1.0
    band_summary = {}
    for b_name, (lo, hi) in bands.items():
        b_mask = (sel_freqs >= lo) & (sel_freqs <= min(hi, effective_fmax))
        band_summary[b_name] = round(float(np.sum(mean_psd[b_mask]) * df), 4) if np.any(b_mask) else 0.0

    return {
        "sfreq_hz": sfreq,
        "nyquist_hz": nyquist,
        "fmax_applied_hz": effective_fmax,
        "unit": "uV^2/Hz",
        "freqs_hz": [round(float(f), 3) for f in sel_freqs],
        "mean_psd_uv2_hz": [round(float(v), 5) for v in mean_psd],
        "per_channel_psd": per_channel,
        "band_summary_uv2": band_summary,
    }
