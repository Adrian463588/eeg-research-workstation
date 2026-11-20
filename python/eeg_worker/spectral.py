"""Shared Welch density and band integration for the viewer and feature export."""

from __future__ import annotations

import mne
import numpy as np
from scipy.signal import welch

from .constants import CANONICAL_BANDS


def welch_density(data_uv: np.ndarray, sfreq: float, nperseg: int | None = None) -> tuple[np.ndarray, np.ndarray]:
    length = min(data_uv.shape[-1], nperseg if nperseg is not None else round(2 * sfreq))
    if length < 2:
        raise ValueError("Welch PSD requires at least two samples per segment.")
    return welch(
        data_uv, fs=sfreq, axis=-1, nperseg=length, noverlap=length // 2,
        window="hann_periodic", detrend="constant", scaling="density",
    )


def eeg_picks(info: mne.Info) -> list[int]:
    picks = mne.pick_types(info, eeg=True, exclude="bads").tolist()
    if not picks:
        raise ValueError("No usable EEG channels are available for spectral analysis.")
    return picks


def spectrum_limits(info: mne.Info, freqs: np.ndarray, fmin: float = 0.5, fmax: float = 45.0) -> tuple[float, float]:
    low = max(fmin, float(info["highpass"]), float(freqs[0]))
    high = min(fmax, float(info["lowpass"]), float(freqs[-1]))
    if low >= high:
        raise ValueError(f"No spectral coverage in the requested band ({low:g}–{high:g} Hz).")
    return low, high


def spectrum_interval(
    freqs: np.ndarray, density: np.ndarray, low: float, high: float,
) -> tuple[np.ndarray, np.ndarray]:
    """Insert exact band endpoints by linear interpolation of the density."""
    edges = np.array([low, high])
    right = np.searchsorted(freqs, edges).clip(1, len(freqs) - 1)
    left = right - 1
    weight = (edges - freqs[left]) / (freqs[right] - freqs[left])
    values = density[..., left] * (1 - weight) + density[..., right] * weight
    inside = (freqs > low) & (freqs < high)
    return (
        np.concatenate((edges[:1], freqs[inside], edges[1:])),
        np.concatenate((values[..., :1], density[..., inside], values[..., 1:]), axis=-1),
    )


def measured_bands(
    freqs: np.ndarray, density: np.ndarray, limits: tuple[float, float],
) -> tuple[dict[str, tuple[float, float]], dict[str, np.ndarray]]:
    ranges = {}
    powers = {}
    for name, (low, high) in CANONICAL_BANDS.items():
        low, high = max(low, limits[0]), min(high, limits[1])
        if low < high:
            band_freqs, band_density = spectrum_interval(freqs, density, low, high)
            ranges[name] = (low, high)
            powers[name] = np.trapezoid(band_density, x=band_freqs, axis=-1)
    return ranges, powers
