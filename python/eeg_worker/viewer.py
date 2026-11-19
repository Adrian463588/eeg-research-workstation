"""Decimated multichannel waveform windowing and Welch PSD viewer computation."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import mne
import numpy as np
from scipy.signal import welch


def read_waveform_window(
    fif_path: Path,
    start_s: float = 0.0,
    duration_s: float = 10.0,
    max_buckets: int = 400,
    bad_channels: list[str] | None = None,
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
    n_samples = data_uv.shape[1]
    n_buckets = max(1, min(max_buckets, n_samples))

    traces: list[dict[str, Any]] = []
    for idx, ch_name in enumerate(raw.ch_names):
        vec = data_uv[idx]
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
        "traces": traces,
        "events": events,
    }


def compute_welch_psd(
    fif_path: Path,
    fmin_hz: float = 0.5,
    fmax_hz: float = 45.0,
    nperseg: int = 512,
) -> dict[str, Any]:
    """Compute Welch PSD (µV^2/Hz) safely clamped to Nyquist."""
    raw = mne.io.read_raw_fif(Path(fif_path), preload=True, verbose=False)
    sfreq = float(raw.info["sfreq"])
    nyquist = sfreq / 2.0
    effective_fmax = min(float(fmax_hz), nyquist)

    data_uv = raw.get_data() * 1e6
    seg_len = min(int(nperseg), data_uv.shape[1])
    freqs, psd = welch(data_uv, fs=sfreq, nperseg=seg_len, axis=-1)
    mask = (freqs >= fmin_hz) & (freqs <= effective_fmax)
    sel_freqs = freqs[mask]
    sel_psd = psd[:, mask]

    per_channel = {
        ch_name: [round(float(val), 5) for val in sel_psd[idx]]
        for idx, ch_name in enumerate(raw.ch_names)
    }
    return {
        "sfreq_hz": sfreq,
        "nyquist_hz": nyquist,
        "fmax_applied_hz": effective_fmax,
        "unit": "uV^2/Hz",
        "freqs_hz": [round(float(f), 3) for f in sel_freqs],
        "mean_psd_uv2_hz": [round(float(v), 5) for v in np.mean(sel_psd, axis=0)],
        "per_channel_psd": per_channel,
    }
