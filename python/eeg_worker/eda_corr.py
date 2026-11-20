"""Channel-level Exploratory Data Analysis (EDA) & pairwise EEG channel correlation."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import mne
import numpy as np
import pandas as pd
from scipy import stats


def _load_window_uv(
    fif_path: Path,
    start_s: float | None = None,
    end_s: float | None = None,
) -> tuple[list[str], np.ndarray, float, float, float, set[str]]:
    """Load [n_channels, n_samples] slice in microvolts (µV) using MNE mmap reader."""
    raw = mne.io.read_raw_fif(Path(fif_path), preload=False, verbose=False)
    sfreq = float(raw.info["sfreq"])
    total_s = float(raw.n_times / sfreq) if sfreq > 0 else 0.0
    t0 = max(0.0, float(start_s) if start_s is not None else 0.0)
    t1 = min(total_s, float(end_s) if end_s is not None else total_s)
    start_idx = round(t0 * sfreq)
    stop_idx = min(raw.n_times, round(t1 * sfreq))
    if stop_idx <= start_idx:
        raise ValueError(f"Invalid analysis time interval [{t0}, {t1}] s on recording duration {total_s} s.")
    data_uv = raw.get_data(start=start_idx, stop=stop_idx) * 1e6
    return list(raw.ch_names), data_uv, sfreq, float(start_idx / sfreq), float(stop_idx / sfreq), set(raw.info["bads"])


def compute_channel_eda(
    fif_path: Path,
    start_s: float | None = None,
    end_s: float | None = None,
    bad_channels: list[str] | None = None,
    bins: int = 20,
    feature_parquet: Path | None = None,
    progress_cb: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Compute sample-accurate descriptive statistics and histogram bins for every channel."""
    if progress_cb:
        progress_cb({"event": "progress", "stage": "eda", "completed": 1, "total": 3, "message": "Reading multichannel EEG window"})

    ch_names, data_uv, sfreq, t0, t1, recorded_bads = _load_window_uv(fif_path, start_s=start_s, end_s=end_s)
    bad_set = set(bad_channels or []) | recorded_bads
    n_samples_total = int(data_uv.shape[1])

    channel_stats: list[dict[str, Any]] = []
    for idx, ch_name in enumerate(ch_names):
        vec = data_uv[idx]
        finite_mask = np.isfinite(vec)
        valid = vec[finite_mask]
        n_valid = int(valid.size)
        missing_count = int(vec.size - n_valid)
        missing_pct = round(100.0 * missing_count / max(1, vec.size), 4)

        if n_valid == 0:
            channel_stats.append(
                {
                    "channel": ch_name,
                    "unit": "µV",
                    "is_bad": True,
                    "n_total": n_samples_total,
                    "n_valid": 0,
                    "missing_count": missing_count,
                    "missing_pct": missing_pct,
                    "mean": None,
                    "sd": None,
                    "variance": None,
                    "min": None,
                    "max": None,
                    "median": None,
                    "q1": None,
                    "q3": None,
                    "iqr": None,
                    "histogram_counts": [],
                    "histogram_edges": [],
                }
            )
            continue

        mean_val = float(np.mean(valid))
        sd_val = float(np.std(valid, ddof=1)) if n_valid > 1 else 0.0
        var_val = float(np.var(valid, ddof=1)) if n_valid > 1 else 0.0
        q1, med, q3 = (float(x) for x in np.percentile(valid, [25.0, 50.0, 75.0]))
        hist_counts, hist_edges = np.histogram(valid, bins=max(4, min(bins, n_valid)))

        channel_stats.append(
            {
                "channel": ch_name,
                "unit": "µV",
                "is_bad": (ch_name in bad_set) or sd_val < 1e-6,
                "n_total": n_samples_total,
                "n_valid": n_valid,
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "mean": round(mean_val, 6),
                "sd": round(sd_val, 6),
                "variance": round(var_val, 6),
                "min": round(float(np.min(valid)), 6),
                "max": round(float(np.max(valid)), 6),
                "median": round(med, 6),
                "q1": round(q1, 6),
                "q3": round(q3, 6),
                "iqr": round(q3 - q1, 6),
                "histogram_counts": [int(c) for c in hist_counts.tolist()],
                "histogram_edges": [round(float(e), 4) for e in hist_edges.tolist()],
            }
        )

    feature_summary: list[dict[str, Any]] = []
    if feature_parquet is not None and Path(feature_parquet).exists():
        if progress_cb:
            progress_cb({"event": "progress", "stage": "eda", "completed": 2, "total": 3, "message": "Summarizing extracted epoch features"})
        df = pd.read_parquet(feature_parquet)
        skip = {"participant_id", "recording_id", "epoch_index", "channel", "protocol_stage", "label"}
        for col in [c for c in df.columns if c not in skip]:
            s = pd.to_numeric(df[col], errors="coerce")
            n_tot = len(s)
            valid_s = s[np.isfinite(s)]
            if valid_s.empty:
                continue
            fq1, fmed, fq3 = np.percentile(valid_s.to_numpy(dtype=np.float64), [25.0, 50.0, 75.0])
            feature_summary.append(
                {
                    "feature": col,
                    "n_valid": len(valid_s),
                    "missing_count": int(n_tot - len(valid_s)),
                    "mean": round(float(valid_s.mean()), 6),
                    "sd": round(float(valid_s.std(ddof=1)) if len(valid_s) > 1 else 0.0, 6),
                    "min": round(float(valid_s.min()), 6),
                    "max": round(float(valid_s.max()), 6),
                    "median": round(float(fmed), 6),
                    "q1": round(float(fq1), 6),
                    "q3": round(float(fq3), 6),
                    "iqr": round(float(fq3 - fq1), 6),
                }
            )

    if progress_cb:
        progress_cb({"event": "progress", "stage": "eda", "completed": 3, "total": 3, "message": "Channel & feature EDA ready"})

    return {
        "n_channels": len(ch_names),
        "sfreq_hz": sfreq,
        "window_start_s": round(t0, 3),
        "window_end_s": round(t1, 3),
        "duration_analyzed_s": round(t1 - t0, 3),
        "unit": "µV",
        "signal_source": "raw_continuous",
        "channel_stats": channel_stats,
        "feature_summary": feature_summary,
        "terminology_note": "EDA refers strictly to Exploratory Data Analysis of EEG channels/features (not electrodermal activity).",
    }


def compute_channel_correlation(
    fif_path: Path,
    method: str = "pearson",
    start_s: float | None = None,
    end_s: float | None = None,
    bad_channels: list[str] | None = None,
    progress_cb: Callable[[dict[str, Any]], None] | None = None,
) -> dict[str, Any]:
    """Compute symmetric NxN Pearson or Spearman channel correlation matrix & unique pairs."""
    norm_method = method.strip().lower()
    if norm_method not in {"pearson", "spearman"}:
        raise ValueError(f"Unsupported correlation method '{method}'. Expected 'pearson' or 'spearman'.")

    if progress_cb:
        progress_cb({"event": "progress", "stage": "correlation", "completed": 1, "total": 3, "message": f"Computing {norm_method} channel matrix"})

    ch_names, data_uv, sfreq, t0, t1, recorded_bads = _load_window_uv(fif_path, start_s=start_s, end_s=end_s)
    bad_set = set(bad_channels or []) | recorded_bads
    n_ch = len(ch_names)
    matrix: list[list[float | None]] = [[None for _ in range(n_ch)] for _ in range(n_ch)]
    pairs: list[dict[str, Any]] = []
    excluded_channels: list[str] = []

    finite_masks = [np.isfinite(data_uv[i]) for i in range(n_ch)]
    is_zero_var = []
    for i, ch in enumerate(ch_names):
        valid = data_uv[i][finite_masks[i]]
        zero_var = valid.size < 3 or float(np.std(valid, ddof=1)) < 1e-12
        is_zero_var.append(zero_var)
        if zero_var or ch in bad_set:
            excluded_channels.append(ch)
        matrix[i][i] = None if zero_var or ch in bad_set else 1.0

    # Vectorize fast path when no NaNs exist on active channels
    all_finite_fast = all(bool(np.all(m)) for m in finite_masks)
    if n_ch > 1 and all_finite_fast and not any(is_zero_var):
        if norm_method == "pearson":
            corr_arr = np.corrcoef(data_uv)
        else:
            corr_arr, _ = stats.spearmanr(data_uv, axis=1)
            if np.ndim(corr_arr) == 0:
                corr_arr = np.array([[1.0, float(corr_arr)], [float(corr_arr), 1.0]])
    else:
        corr_arr = None

    if progress_cb:
        progress_cb({"event": "progress", "stage": "correlation", "completed": 2, "total": 3, "message": "Assembling pairwise channel table"})

    for i in range(n_ch):
        for j in range(i + 1, n_ch):
            if ch_names[i] in bad_set or ch_names[j] in bad_set:
                pairs.append({
                    "channel_a": ch_names[i],
                    "channel_b": ch_names[j],
                    "coefficient": None,
                    "n_valid": 0,
                    "method": norm_method,
                    "status": "excluded_bad_channel",
                })
                continue
            if is_zero_var[i] or is_zero_var[j]:
                pairs.append(
                    {
                        "channel_a": ch_names[i],
                        "channel_b": ch_names[j],
                        "coefficient": None,
                        "n_valid": int(np.sum(finite_masks[i] & finite_masks[j])),
                        "method": norm_method,
                        "status": "undefined_zero_variance",
                    }
                )
                continue

            mask_ij = finite_masks[i] & finite_masks[j]
            n_valid = int(np.sum(mask_ij))
            if n_valid < 3:
                pairs.append(
                    {
                        "channel_a": ch_names[i],
                        "channel_b": ch_names[j],
                        "coefficient": None,
                        "n_valid": n_valid,
                        "method": norm_method,
                        "status": "insufficient_samples",
                    }
                )
                continue

            if corr_arr is not None:
                coef = float(corr_arr[i, j])
            else:
                xi = data_uv[i][mask_ij]
                xj = data_uv[j][mask_ij]
                if float(np.std(xi, ddof=1)) < 1e-12 or float(np.std(xj, ddof=1)) < 1e-12:
                    pairs.append(
                        {
                            "channel_a": ch_names[i],
                            "channel_b": ch_names[j],
                            "coefficient": None,
                            "n_valid": n_valid,
                            "method": norm_method,
                            "status": "undefined_zero_variance",
                        }
                    )
                    continue
                if norm_method == "pearson":
                    coef = float(stats.pearsonr(xi, xj).statistic)
                else:
                    coef = float(stats.spearmanr(xi, xj).statistic)

            rounded = round(coef, 6) if np.isfinite(coef) else None
            matrix[i][j] = rounded
            matrix[j][i] = rounded
            pairs.append(
                {
                    "channel_a": ch_names[i],
                    "channel_b": ch_names[j],
                    "coefficient": rounded,
                    "n_valid": n_valid,
                    "method": norm_method,
                    "status": "ok" if rounded is not None else "undefined_zero_variance",
                }
            )

    if progress_cb:
        progress_cb({"event": "progress", "stage": "correlation", "completed": 3, "total": 3, "message": f"{len(pairs)} channel pairs computed"})

    return {
        "n_channels": n_ch,
        "n_pairs": len(pairs),
        "channels": ch_names,
        "method": norm_method,
        "sfreq_hz": sfreq,
        "window_start_s": round(t0, 3),
        "window_end_s": round(t1, 3),
        "matrix": matrix,
        "pairs": pairs,
        "excluded_or_bad_channels": sorted(set(excluded_channels)),
        "p_value_policy": "Descriptive sensor-space coefficients reported; naive sample-level p-values omitted due to temporal autocorrelation.",
        "caveat": (
            "Sensor-space EEG correlation is statistical amplitude/rank co-variation shaped by reference montage "
            "and volume conduction. It does NOT establish causal neural connectivity or clinical diagnosis."
        ),
    }
