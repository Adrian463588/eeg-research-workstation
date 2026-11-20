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


def resolve_electrode_name(ch_names: list[str], target_base: str) -> str | None:
    """Resolve canonical 10-20 electrode name even with linked-ear suffixes (e.g. 'F3-A1' -> 'F3')."""
    target_lower = target_base.lower()
    for ch in ch_names:
        cleaned = ch.strip()
        for prefix in ("eeg ", "eeg-"):
            if cleaned.lower().startswith(prefix):
                cleaned = cleaned[len(prefix) :].strip()
        base = cleaned.split("-")[0].split("_")[0].strip().lower()
        if base == target_lower:
            return ch
    return None


def _pair_alpha_coherence(
    epoch_uv: np.ndarray,
    ch_names: list[str],
    sfreq: float,
    left_name: str,
    right_name: str,
) -> float:
    left_actual = resolve_electrode_name(ch_names, left_name)
    right_actual = resolve_electrode_name(ch_names, right_name)
    if left_actual is None or right_actual is None:
        return float("nan")
    li = ch_names.index(left_actual)
    ri = ch_names.index(right_actual)
    nperseg = min(epoch_uv.shape[1], 128)
    freqs, coh = coherence(epoch_uv[li], epoch_uv[ri], fs=sfreq, nperseg=nperseg)
    alpha_mask = (freqs >= 8.0) & (freqs <= min(13.0, sfreq / 2.0))
    return float(np.mean(coh[alpha_mask])) if np.any(alpha_mask) else float("nan")


def _build_summary_rows(df: pd.DataFrame) -> list[dict[str, Any]]:
    specs = [
        ("Mean Amplitude", "mean_uv", "µV", "Time-Domain"),
        ("Standard Deviation (SD)", "sd_uv", "µV", "Time-Domain"),
        ("Variance", "var_uv2", "µV²", "Time-Domain"),
        ("RMS Amplitude", "rms_uv", "µV", "Time-Domain"),
        ("Peak-to-Peak", "ptp_uv", "µV", "Time-Domain"),
        ("Line Length", "line_length_uv", "µV", "Time-Domain"),
        ("Zero-Crossing Rate (ZCR)", "zcr", "ratio", "Time-Domain"),
        ("Hjorth Activity", "hjorth_activity", "µV²", "Time-Domain"),
        ("Hjorth Mobility", "hjorth_mobility", "ratio", "Time-Domain"),
        ("Hjorth Complexity", "hjorth_complexity", "ratio", "Time-Domain"),
        ("Alpha Power (8–13 Hz)", "alpha_abs_uv2", "µV²", "Spectral"),
        ("Theta / Beta Ratio", "theta_beta_ratio", "ratio", "Spectral"),
        ("Frontal Alpha Asymmetry (ln F4 - ln F3)", "faa_f4_f3", "log-ratio", "Cross-Channel"),
    ]
    rows: list[dict[str, Any]] = []
    for label, col, unit, category in specs:
        if col not in df.columns:
            continue
        series = pd.to_numeric(df[col], errors="coerce").dropna()
        if series.empty:
            continue
        rows.append(
            {
                "metric": label,
                "column": col,
                "unit": unit,
                "category": category,
                "median": round(float(series.median()), 4),
                "min_val": round(float(series.min()), 4),
                "max_val": round(float(series.max()), 4),
            }
        )
    return rows


def _schema_columns(schema: pa.Schema) -> list[dict[str, str]]:
    return [{"name": field.name, "type": str(field.type)} for field in schema]


def inspect_feature_parquet(parquet_path: Path) -> dict[str, Any]:
    """Read schema, provenance and measured summaries from a saved feature file."""
    table = pq.read_table(parquet_path)
    metadata = json.loads((table.schema.metadata or {}).get(b"eeg_provenance", b"{}"))
    csv_path = parquet_path.with_suffix(".csv")
    return {
        "parquet_path": str(parquet_path),
        "csv_path": str(csv_path) if csv_path.is_file() else None,
        "n_rows": table.num_rows,
        "schema_columns": _schema_columns(table.schema),
        "summary_rows": _build_summary_rows(table.to_pandas()),
        "schema_metadata": metadata,
        "hrv_status": metadata.get("hrv_status"),
        "faa_status": metadata.get("faa_status"),
    }


def extract_features_to_parquet(
    epochs_npz_or_fif: Path,
    output_parquet_path: Path,
    recording_id: str,
    participant_id: str,
    label: int | None = None,
    protocol_stage: str = "unlabeled",
    export_csv: bool = False,
) -> dict[str, Any]:
    """Extract per-epoch/per-channel valid EEG features to Parquet with schema provenance."""
    epochs = mne.read_epochs(Path(epochs_npz_or_fif), preload=True, verbose=False)
    sfreq = float(epochs.info["sfreq"])
    ch_names = list(epochs.ch_names)
    data_uv = epochs.get_data(copy=True) * 1e6

    f3_name = resolve_electrode_name(ch_names, "F3")
    f4_name = resolve_electrode_name(ch_names, "F4")
    fp1_name = resolve_electrode_name(ch_names, "Fp1")
    fp2_name = resolve_electrode_name(ch_names, "Fp2")
    has_f3_f4 = f3_name is not None and f4_name is not None
    has_fp1_fp2 = fp1_name is not None and fp2_name is not None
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
            math.log(max(alpha_by_ch[f4_name], 1e-12)) - math.log(max(alpha_by_ch[f3_name], 1e-12))
            if has_f3_f4 and f3_name and f4_name
            else float("nan")
        )
        faa_fp2_fp1 = (
            math.log(max(alpha_by_ch[fp2_name], 1e-12)) - math.log(max(alpha_by_ch[fp1_name], 1e-12))
            if has_fp1_fp2 and fp1_name and fp2_name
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
    csv_path: str | None = None
    if export_csv:
        csv_file = out_path.with_suffix(".csv")
        df.to_csv(csv_file, index=False)
        csv_path = str(csv_file)

    import hashlib

    parquet_sha256 = hashlib.sha256(out_path.read_bytes()).hexdigest()
    summary_rows = _build_summary_rows(df)

    return {
        "parquet_path": str(out_path),
        "csv_path": csv_path,
        "parquet_sha256": parquet_sha256,
        "n_rows": len(df),
        "schema_columns": _schema_columns(table.schema),
        "feature_columns": [c for c in df.columns if c not in {"participant_id", "recording_id", "epoch_index", "channel", "protocol_stage", "label"}],
        "summary_rows": summary_rows,
        "hrv_status": "omitted_no_ecg_rr",
        "faa_status": faa_status,
        "schema_metadata": schema_metadata,
    }
