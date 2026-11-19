"""Reproducible MNE-Python QC scan, filtering, re-referencing, ICA & epoching."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import mne
import numpy as np

from .constants import PIPELINE_VERSION


def _scan_channel_qc(raw: mne.io.BaseRaw, clip_uv: float = 500.0) -> dict[str, Any]:
    data_uv = raw.get_data() * 1e6
    flatline_channels: list[str] = []
    nan_channels: list[str] = []
    clipped_channels: list[str] = []
    per_channel: list[dict[str, Any]] = []

    for idx, ch_name in enumerate(raw.ch_names):
        vec = data_uv[idx]
        has_nan = bool(not np.all(np.isfinite(vec)))
        finite_vec = np.nan_to_num(vec, nan=0.0, posinf=0.0, neginf=0.0)
        std_uv = float(np.std(finite_vec))
        ptp_uv = float(np.ptp(finite_vec))
        clip_frac = float(np.mean(np.abs(finite_vec) > clip_uv))
        is_flat = std_uv < 0.1 or ptp_uv < 0.2
        is_clip = clip_frac > 0.05

        if has_nan:
            nan_channels.append(ch_name)
        if is_flat:
            flatline_channels.append(ch_name)
        if is_clip:
            clipped_channels.append(ch_name)

        per_channel.append(
            {
                "channel": ch_name,
                "std_uv": round(std_uv, 3),
                "ptp_uv": round(ptp_uv, 3),
                "clip_fraction": round(clip_frac, 4),
                "has_nan": has_nan,
                "flatline": is_flat,
                "clipped": is_clip,
            }
        )

    bad_channels = sorted(set(flatline_channels) | set(nan_channels) | set(raw.info.get("bads", [])))
    return {
        "flatline_channels": flatline_channels,
        "nan_channels": nan_channels,
        "clipped_channels": clipped_channels,
        "bad_channels": bad_channels,
        "per_channel": per_channel,
        "qc_passed": len(nan_channels) == 0 and len(flatline_channels) < len(raw.ch_names),
    }


def preprocess_recording(
    canonical_raw_path: Path,
    output_dir: Path,
    recording_id: str,
    config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Run deterministic reversible EEG preprocessing and output [epochs, ch, samples]."""
    cfg = {
        "l_freq": 1.0,
        "h_freq": 40.0,
        "notch_hz": 50.0,
        "reref": "average",
        "use_ica": False,
        "resample_hz": None,
        "epoch_duration_s": 2.0,
        "epoch_overlap": 0.5,
        **(config or {}),
    }

    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    raw = mne.io.read_raw_fif(Path(canonical_raw_path), preload=True, verbose=False)
    qc_summary = _scan_channel_qc(raw)

    nyquist = float(raw.info["sfreq"]) / 2.0
    l_freq = cfg.get("l_freq")
    h_freq = cfg.get("h_freq")
    if h_freq is not None and float(h_freq) >= nyquist:
        h_freq = round(nyquist - 1.0, 2)
    if l_freq is not None or h_freq is not None:
        raw.filter(l_freq=l_freq, h_freq=h_freq, method="fir", phase="zero", verbose=False)

    notch_hz = cfg.get("notch_hz")
    if notch_hz is not None and float(notch_hz) < nyquist:
        raw.notch_filter(freqs=[float(notch_hz)], method="fir", verbose=False)

    good_channels = [c for c in raw.ch_names if c not in qc_summary["bad_channels"]]
    if cfg.get("reref") == "average" and len(good_channels) >= 2:
        raw.set_eeg_reference("average", projection=False, verbose=False)

    if cfg.get("use_ica") and len(good_channels) >= 3:
        n_comp = min(len(good_channels), max(2, len(good_channels) - 1))
        ica = mne.preprocessing.ICA(n_components=n_comp, random_state=42, max_iter=200, verbose=False)
        ica.fit(raw, picks=good_channels, verbose=False)
        ica.apply(raw, verbose=False)

    resample_hz = cfg.get("resample_hz")
    if resample_hz is not None and float(resample_hz) > 0:
        raw.resample(float(resample_hz), verbose=False)

    duration_s = float(cfg["epoch_duration_s"])
    overlap_ratio = float(cfg["epoch_overlap"])
    overlap_s = duration_s * overlap_ratio
    epochs = mne.make_fixed_length_epochs(
        raw,
        duration=duration_s,
        overlap=overlap_s,
        preload=True,
        verbose=False,
    )

    epochs_fif_path = out_dir / "epochs_clean-epo.fif"
    epochs.save(epochs_fif_path, overwrite=True, verbose=False)

    data_uv = (epochs.get_data(copy=True) * 1e6).astype(np.float32)
    epochs_npy_path = out_dir / "epochs_tensor.npy"
    np.save(epochs_npy_path, data_uv)

    sfreq = float(epochs.info["sfreq"])
    time_intervals = [
        [round(idx * (duration_s - overlap_s), 4), round(idx * (duration_s - overlap_s) + duration_s, 4)]
        for idx in range(data_uv.shape[0])
    ]
    manifest = {
        "pipeline_version": PIPELINE_VERSION,
        "source_recording_id": recording_id,
        "channel_names": list(epochs.ch_names),
        "units": "uV",
        "sfreq_hz": sfreq,
        "epochs_shape": list(data_uv.shape),
        "time_intervals_s": time_intervals,
        "config": cfg,
        "qc_summary": qc_summary,
    }
    manifest_path = out_dir / "preprocessing_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    npy_sha256 = hashlib.sha256(epochs_npy_path.read_bytes()).hexdigest()
    return {
        "recording_id": recording_id,
        "epochs_fif_path": str(epochs_fif_path),
        "epochs_npy_path": str(epochs_npy_path),
        "manifest_path": str(manifest_path),
        "npy_sha256": npy_sha256,
        "epochs_shape": list(data_uv.shape),
        "qc_summary": qc_summary,
        "manifest": manifest,
    }
