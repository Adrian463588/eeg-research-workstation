"""Scientifically valid EEG spectral/time-domain feature extraction to Parquet."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import mne
import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
from scipy.signal import coherence, welch

from .constants import CANONICAL_BANDS, FORBIDDEN_NON_EEG_COLS, PIPELINE_VERSION


def _hjorth_params(x: np.ndarray) -> tuple[float, float, float]:
    var_x = float(np.var(x))
    if var_x <= 1e-18:
        return 0.0, 0.0, 0.0
    dx = np.diff(x)
    var_dx = float(np.var(dx))
    mobility = math.sqrt(var_dx / var_x) if var_dx > 0.0 else 0.0
    if mobility <= 1e-18 or dx.size < 2:
        return var_x, mobility, 0.0
    ddx = np.diff(dx)
    var_ddx = float(np.var(ddx))
    mobility_dx = math.sqrt(var_ddx / var_dx) if var_dx > 1e-18 and var_ddx > 0.0 else 0.0
    complexity = mobility_dx / mobility
    return var_x, mobility, complexity


def _spectral_entropy(psd_vals: np.ndarray) -> float:
    total = float(np.sum(psd_vals))
    if total <= 1e-18:
        return 0.0
    probs = psd_vals / total
    probs = probs[probs > 1e-18]
    ent = float(-np.sum(probs * np.log2(probs)))
    max_ent = math.log2(len(psd_vals)) if len(psd_vals) > 1 else 1.0
    return ent / max_ent if max_ent > 0.0 else 0.0


def _band_powers(signal_uv: np.ndarray, sfreq: float) -> tuple[dict[str, float], float, float]:
    nyquist = sfreq / 2.0
    nperseg = min(len(signal_uv), 256)
    freqs, psd = welch(signal_uv, fs=sfreq, nperseg=nperseg)
    df = float(freqs[1] - freqs[0]) if len(freqs) > 1 else 1.0
    total_power = float(np.sum(psd) * df)

    abs_powers: dict[str, float] = {}
    for band_name, (low, high) in CANONICAL_BANDS.items():
        clamped_high = min(high, nyquist)
        if low >= clamped_high:
            abs_powers[band_name] = 0.0
            continue
        mask = (freqs >= low) & (freqs < clamped_high)
        abs_powers[band_name] = float(np.sum(psd[mask]) * df) if np.any(mask) else 0.0

    return abs_powers, total_power, _spectral_entropy(psd)


def _pair_alpha_coherence(
    epoch_uv: np.ndarray,
    ch_names: list[str],
    sfreq: float,
    left_name: str,
    right_name: str,
) -> float:
    if left_name not in ch_names or right_name not in ch_names:
        return float("nan")
    li = ch_names.index(left_name)
    ri = ch_names.index(right_name)
    nperseg = min(epoch_uv.shape[1], 128)
    freqs, coh = coherence(epoch_uv[li], epoch_uv[ri], fs=sfreq, nperseg=nperseg)
    alpha_mask = (freqs >= 8.0) & (freqs <= min(13.0, sfreq / 2.0))
    return float(np.mean(coh[alpha_mask])) if np.any(alpha_mask) else float("nan")


def extract_features_to_parquet(
    epochs_npz_or_fif: Path,
    output_parquet_path: Path,
    recording_id: str,
    participant_id: str,
    label: int | None = None,
    protocol_stage: str = "unlabeled",
) -> dict[str, Any]:
    """Extract per-epoch/per-channel valid EEG features to Parquet with schema provenance."""
    epochs = mne.read_epochs(Path(epochs_npz_or_fif), preload=True, verbose=False)
    sfreq = float(epochs.info["sfreq"])
    ch_names = list(epochs.ch_names)
    data_uv = epochs.get_data(copy=True) * 1e6

    has_f3_f4 = "F3" in ch_names and "F4" in ch_names
    has_fp1_fp2 = "Fp1" in ch_names and "Fp2" in ch_names
    faa_status = "computed" if (has_f3_f4 or has_fp1_fp2) else "unavailable_channel_pair"

    rows: list[dict[str, Any]] = []
    for epoch_idx in range(data_uv.shape[0]):
        epoch_arr = data_uv[epoch_idx]
        alpha_by_ch: dict[str, float] = {}
        epoch_rows: list[dict[str, Any]] = []

        for ch_idx, ch_name in enumerate(ch_names):
            sig = np.nan_to_num(epoch_arr[ch_idx], nan=0.0, posinf=0.0, neginf=0.0)
            abs_bands, total_pow, spec_ent = _band_powers(sig, sfreq)
            alpha_by_ch[ch_name] = abs_bands["alpha"]
            denom_pow = max(1e-12, total_pow)
            var_uv2, mobility, complexity = _hjorth_params(sig)
            centered = sig - np.mean(sig)
            sign_changes = float(np.sum(np.diff(np.signbit(centered)).astype(np.int32))) / max(1, len(sig) - 1)
            beta_denom = max(1e-12, abs_bands["beta"])
            theta_denom = max(1e-12, abs_bands["theta"])

            row: dict[str, Any] = {
                "participant_id": participant_id,
                "recording_id": recording_id,
                "epoch_index": epoch_idx,
                "channel": ch_name,
                "protocol_stage": protocol_stage,
                "label": int(label) if label is not None else -1,
                "mean_uv": float(np.mean(sig)),
                "sd_uv": float(np.std(sig)),
                "var_uv2": var_uv2,
                "rms_uv": float(np.sqrt(np.mean(sig**2))),
                "ptp_uv": float(np.ptp(sig)),
                "min_uv": float(np.min(sig)),
                "max_uv": float(np.max(sig)),
                "line_length_uv": float(np.sum(np.abs(np.diff(sig)))),
                "zcr": sign_changes,
                "hjorth_activity": var_uv2,
                "hjorth_mobility": mobility,
                "hjorth_complexity": complexity,
                "spectral_entropy": spec_ent,
                "delta_abs_uv2": abs_bands["delta"],
                "theta_abs_uv2": abs_bands["theta"],
                "alpha_abs_uv2": abs_bands["alpha"],
                "beta_abs_uv2": abs_bands["beta"],
                "gamma_abs_uv2": abs_bands["gamma"],
                "delta_rel": abs_bands["delta"] / denom_pow,
                "theta_rel": abs_bands["theta"] / denom_pow,
                "alpha_rel": abs_bands["alpha"] / denom_pow,
                "beta_rel": abs_bands["beta"] / denom_pow,
                "gamma_rel": abs_bands["gamma"] / denom_pow,
                "theta_beta_ratio": abs_bands["theta"] / beta_denom,
                "alpha_theta_ratio": abs_bands["alpha"] / theta_denom,
            }
            epoch_rows.append(row)

        faa_f4_f3 = (
            math.log(max(alpha_by_ch["F4"], 1e-12)) - math.log(max(alpha_by_ch["F3"], 1e-12))
            if has_f3_f4
            else float("nan")
        )
        faa_fp2_fp1 = (
            math.log(max(alpha_by_ch["Fp2"], 1e-12)) - math.log(max(alpha_by_ch["Fp1"], 1e-12))
            if has_fp1_fp2
            else float("nan")
        )
        coh_alpha = _pair_alpha_coherence(epoch_arr, ch_names, sfreq, "F3", "F4")
        for row in epoch_rows:
            row["faa_f4_f3"] = faa_f4_f3
            row["faa_fp2_fp1"] = faa_fp2_fp1
            row["coherence_alpha_f3_f4"] = coh_alpha
        rows.extend(epoch_rows)

    df = pd.DataFrame(rows)
    for forbidden in FORBIDDEN_NON_EEG_COLS:
        if forbidden in df.columns:
            raise AssertionError(f"Forbidden non-EEG metric detected: {forbidden}")

    schema_metadata = {
        "units": "uV",
        "sfreq_hz": sfreq,
        "channel_names": ch_names,
        "source_recording_id": recording_id,
        "pipeline_version": PIPELINE_VERSION,
        "hrv_status": "omitted_no_ecg_rr",
        "faa_status": faa_status,
    }
    out_path = Path(output_parquet_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    table = pa.Table.from_pandas(df, preserve_index=False)
    merged_meta = {
        **(table.schema.metadata or {}),
        b"eeg_provenance": json.dumps(schema_metadata).encode("utf-8"),
    }
    pq.write_table(table.replace_schema_metadata(merged_meta), out_path)

    return {
        "parquet_path": str(out_path),
        "n_rows": len(df),
        "feature_columns": [c for c in df.columns if c not in {"participant_id", "recording_id", "epoch_index", "channel", "protocol_stage", "label"}],
        "hrv_status": "omitted_no_ecg_rr",
        "faa_status": faa_status,
        "schema_metadata": schema_metadata,
    }
