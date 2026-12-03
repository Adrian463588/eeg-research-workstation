"""Reproducible MNE-Python QC scan, filtering, re-referencing, ICA & epoching."""

from __future__ import annotations

import hashlib
import json
import re
import warnings
from collections.abc import Callable
from pathlib import Path
from typing import Any

import mne
import numpy as np
from scipy.signal import welch
from sklearn.exceptions import ConvergenceWarning

from .constants import PIPELINE_VERSION
from .importer import compute_sha256, reject_partial_export
from .viewer import _decimate_traces


def _scan_channel_qc(
    raw: mne.io.BaseRaw,
    clip_uv: float = 500.0,
    flatline_uv: float = 0.1,
    user_bad_channels: list[str] | None = None,
    use_qc: bool = True,
) -> dict[str, Any]:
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
        is_flat = use_qc and (std_uv < flatline_uv or ptp_uv < (flatline_uv * 2.0))
        is_clip = use_qc and clip_frac > 0.05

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

    bad_channels = sorted(
        set(flatline_channels) | set(nan_channels) | set(clipped_channels)
        | set(raw.info.get("bads", [])) | set(user_bad_channels or []).intersection(raw.ch_names)
    )
    return {
        "flatline_channels": flatline_channels,
        "nan_channels": nan_channels,
        "clipped_channels": clipped_channels,
        "bad_channels": bad_channels,
        "per_channel": per_channel,
        "qc_passed": len(nan_channels) == 0 and len(bad_channels) < len(raw.ch_names),
    }


def _extract_preview_window(raw: mne.io.BaseRaw, bad_channels: list[str], max_channels: int = 4) -> dict[str, Any]:
    sfreq = float(raw.info["sfreq"])
    win_samples = min(raw.n_times, max(int(sfreq), int(sfreq * 10.0)))
    ch_slice = list(raw.ch_names[:max_channels])
    data_uv = raw.get_data(picks=ch_slice, start=0, stop=win_samples) * 1e6
    traces = _decimate_traces(ch_slice, data_uv, set(bad_channels), max_buckets=300)
    return {
        "start_s": 0.0,
        "end_s": round(float(win_samples / sfreq), 3),
        "sfreq_hz": sfreq,
        "unit": "uV",
        "traces": traces,
    }


def _notch_band_power_uv2(raw: mne.io.BaseRaw, notch_hz: float, good_channels: list[str]) -> float:
    sample_cap = min(raw.n_times, int(float(raw.info["sfreq"]) * 30.0))
    data_uv = raw.get_data(picks=good_channels, start=0, stop=sample_cap) * 1e6
    nperseg = min(data_uv.shape[1], 512)
    freqs, psd = welch(data_uv, fs=float(raw.info["sfreq"]), nperseg=nperseg, axis=-1)
    mask = (freqs >= max(0.5, notch_hz - 1.5)) & (freqs <= notch_hz + 1.5)
    if not np.any(mask):
        return 0.0
    return float(np.mean(psd[:, mask]) * mask.sum() * (freqs[1] - freqs[0]))


def _interpolate_if_positioned(raw: mne.io.BaseRaw, good_eeg: list[str]) -> tuple[bool, str]:
    if not raw.info["bads"]:
        return False, "No bad channels marked."
    montage = raw.get_montage()
    positions = montage.get_positions()["ch_pos"] if montage else {}
    required = good_eeg + list(raw.info["bads"])
    if len(good_eeg) < 4 or any(
        name not in positions or not np.isfinite(positions[name]).all() or not np.linalg.norm(positions[name])
        for name in required
    ):
        return False, "Interpolation skipped. Valid measured sensor positions are required."
    try:
        raw.interpolate_bads(reset_bads=False, on_bad_position="raise", verbose=False)
    except (ValueError, RuntimeError) as exc:
        return False, f"Interpolation skipped: {exc}"
    return True, ""


def _remove_eog_components(raw: mne.io.BaseRaw, good_eeg: list[str]) -> tuple[list[int], str]:
    eog = [name for name, kind in zip(raw.ch_names, raw.get_channel_types(), strict=True)
           if kind == "eog" and name not in raw.info["bads"]]
    if not eog:
        return [], "ICA skipped. No usable recorded EOG channel."
    if len(good_eeg) < 3 or raw.n_times < 2 * raw.info["sfreq"]:
        return [], "ICA skipped. Requires at least three good EEG channels and two seconds of data."
    try:
        fit_raw = raw if raw.info["highpass"] >= 1 else raw.copy().filter(1.0, None, verbose=False)
        data = fit_raw.get_data(picks=good_eeg, stop=min(raw.n_times, int(raw.info["sfreq"] * 60)))
        rank = np.linalg.matrix_rank(data - data.mean(axis=1, keepdims=True))
        if rank < 2:
            return [], "ICA skipped. EEG rank is below two."
        ica = mne.preprocessing.ICA(n_components=int(rank), method="fastica", random_state=42, max_iter=150)
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always", ConvergenceWarning)
            ica.fit(fit_raw, picks=good_eeg, verbose=False)
        if any(issubclass(w.category, ConvergenceWarning) for w in caught):
            return [], "ICA skipped. FastICA did not converge."
        indices, _ = ica.find_bads_eog(raw, ch_name=eog, verbose=False)
        excluded = [int(index) for index in indices]
        if not excluded:
            return [], "ICA fitted. No EOG-associated components were excluded."
        ica.apply(raw, exclude=excluded, verbose=False)
        return excluded, ""
    except (RuntimeError, ValueError) as exc:
        return [], f"ICA skipped: {exc}"


def preprocess_recording(
    canonical_raw_path: Path,
    output_dir: Path,
    recording_id: str,
    config: dict[str, Any] | None = None,
    progress_cb: Callable[[dict[str, Any]], None] | None = None,
    save_cleaned: bool = False,
) -> dict[str, Any]:
    """Run deterministic reversible EEG preprocessing and output [epochs, ch, samples]."""
    preset = (config or {}).get("filter_preset") or (config or {}).get("preset")
    default_l = 1.0
    default_h = 40.0
    if preset in {"gamma_45", "gamma_compatible", "gamma"}:
        default_l, default_h = 1.0, 45.0
    elif preset in {"broadband_50", "broadband"}:
        default_l, default_h = 0.5, 50.0

    cfg = {
        "l_freq": default_l,
        "h_freq": default_h,
        "filter_preset": preset or "standard_40",
        "bandpass_enabled": True,
        "notch_hz": 50.0,
        "notch_enabled": True,
        "reref": "average",
        "use_qc": True,
        "use_interp": True,
        "use_ica": False,
        "use_epoch": True,
        "bad_channels": [],
        "clip_uv": 500.0,
        "flatline_uv": 0.1,
        "resample_hz": None,
        "epoch_duration_s": 2.0,
        "epoch_overlap": 0.5,
        **(config or {}),
    }

    def emit(step: int, stage: str, message: str) -> None:
        if progress_cb is not None:
            progress_cb({"event": "progress", "step": step, "completed": step, "total": 7, "stage": stage, "message": message})

    out_dir = Path(output_dir)
    raw = mne.io.read_raw_fif(Path(canonical_raw_path), preload=False, verbose=False)
    reject_partial_export(raw)
    raw.load_data(verbose=False)
    out_dir.mkdir(parents=True, exist_ok=True)
    if raw.n_times < 16 or len(raw.ch_names) == 0:
        raise ValueError("Recording contains insufficient samples or zero EEG channels.")

    emit(1, "qc", "Step 1 · Running flatline, clipping & NaN/Inf QC scan")
    user_bads = [str(c) for c in (cfg.get("bad_channels") or [])]
    qc_summary = _scan_channel_qc(
        raw,
        clip_uv=float(cfg["clip_uv"]),
        flatline_uv=float(cfg["flatline_uv"]),
        user_bad_channels=user_bads,
        use_qc=bool(cfg["use_qc"]),
    )
    if qc_summary["nan_channels"]:
        raise ValueError("NaN/Inf samples in the recording. Re-import a finite signal before filtering.")

    raw.info["bads"] = list(qc_summary["bad_channels"])
    before_window = _extract_preview_window(raw, qc_summary["bad_channels"])
    good_channels = [
        name for name, kind in zip(raw.ch_names, raw.get_channel_types(), strict=True)
        if kind == "eeg" and name not in raw.info["bads"]
    ]
    if not good_channels:
        raise ValueError("No usable EEG channels remain after QC.")
    source_sfreq = float(raw.info["sfreq"])
    raw_limit_violations = None
    if cfg["use_qc"]:
        over_limit = np.any(np.abs(raw.get_data(picks=good_channels)) > float(cfg["clip_uv"]) * 1e-6, axis=0)
        raw_limit_violations = np.concatenate(([0], np.cumsum(over_limit)))

    nyquist = source_sfreq / 2.0

    emit(2, "interpolate", "Step 2 · Evaluating bad-channel spline interpolation")
    interp_applied, interp_reason = (
        _interpolate_if_positioned(raw, good_channels)
        if cfg["use_interp"] else (False, "Interpolation disabled.")
    )

    emit(3, "notch", "Step 3 · Measuring mains notch attenuation")
    notch_hz = float(cfg["notch_hz"]) if cfg["notch_hz"] is not None else None
    notch_active = bool(cfg["notch_enabled"] and notch_hz is not None and 1.5 < notch_hz < nyquist - 1.5)
    notch_attenuation_db = None
    if notch_active and notch_hz is not None:
        pre_notch_power = _notch_band_power_uv2(raw, notch_hz, good_channels)
        raw.notch_filter(freqs=[notch_hz], method="fir", verbose=False)
        post_notch_power = _notch_band_power_uv2(raw, notch_hz, good_channels)
        if pre_notch_power > 0 and post_notch_power > 0:
            notch_attenuation_db = round(10.0 * float(np.log10(post_notch_power / pre_notch_power)), 2)

    emit(4, "bandpass", "Step 4 · Applying zero-phase FIR band-pass filter")
    l_freq = cfg.get("l_freq")
    h_freq = cfg.get("h_freq")
    if cfg.get("bandpass_enabled", True) and (l_freq is not None or h_freq is not None):
        if h_freq is not None and float(h_freq) >= nyquist:
            h_freq = nyquist * 0.9
        raw.filter(l_freq=l_freq, h_freq=h_freq, method="fir", phase="zero", verbose=False)

    emit(5, "reref", "Step 5 · Checking the recorded EEG reference")
    reference_applied = "recorded"
    reference_reason = "Recorded reference retained."
    if cfg.get("reref") == "average":
        references = {match.group(1).upper() for name in raw.ch_names
                      if (match := re.search(r"-(A[12]|M[12]|LE|RE)$", name.strip(), re.IGNORECASE))}
        if len(references) > 1:
            reference_reason = "CAR skipped. Channel labels indicate mixed recorded references."
        elif len(good_channels) < 2:
            reference_reason = "CAR skipped. At least two good EEG channels are required."
        else:
            raw.set_eeg_reference("average", projection=False, verbose=False)
            reference_applied = "average"
            reference_reason = ""

    emit(6, "ica", "Step 6 · Checking FastICA / EOG artifact rejection suitability")
    ica_excluded_components, ica_skipped_reason = (
        _remove_eog_components(raw, good_channels) if cfg["use_ica"] else ([], "ICA disabled.")
    )
    ica_applied = bool(ica_excluded_components)

    resample_hz = cfg.get("resample_hz")
    if resample_hz is not None and float(resample_hz) > 0:
        raw.resample(float(resample_hz), verbose=False)

    after_window = _extract_preview_window(raw, qc_summary["bad_channels"])

    emit(7, "epoch", "Step 7 · Segmenting clean continuous signal into [epochs, ch, samples]")
    duration_s = float(cfg["epoch_duration_s"])
    overlap_ratio = float(cfg["epoch_overlap"])
    overlap_s = duration_s * overlap_ratio
    if not cfg.get("use_epoch", True):
        duration_s = float(raw.n_times / raw.info["sfreq"])
        overlap_s = 0.0

    epochs = mne.make_fixed_length_epochs(
        raw,
        duration=duration_s,
        overlap=overlap_s,
        preload=True,
        verbose=False,
    )
    n_total_epochs = len(epochs.drop_log)
    if not len(epochs):
        raise ValueError("No usable epochs remain after rejecting annotated intervals.")
    epoch_data = epochs.get_data(picks=good_channels, copy=True)
    sfreq = float(epochs.info["sfreq"])
    samples_per_epoch = epoch_data.shape[-1]
    start_samples = epochs.events[:, 0] - raw.first_samp
    keep_mask = np.isfinite(epoch_data).all(axis=(1, 2))
    nonfinite = ~keep_mask
    over_limit = np.zeros(len(epochs), dtype=bool)
    flatline = np.zeros(len(epochs), dtype=bool)
    if raw_limit_violations is not None:
        raw_start = np.rint(start_samples / sfreq * source_sfreq).astype(int)
        raw_stop = np.rint((start_samples + samples_per_epoch) / sfreq * source_sfreq).astype(int)
        limit = len(raw_limit_violations) - 1
        over_limit = raw_limit_violations[raw_start.clip(0, limit)] != raw_limit_violations[raw_stop.clip(0, limit)]
        flatline = np.ptp(epoch_data, axis=-1).max(axis=1) < float(cfg["flatline_uv"]) * 2e-6
        keep_mask &= ~(over_limit | flatline)
    retained_indices = np.flatnonzero(keep_mask).tolist()
    if not retained_indices:
        raise ValueError("No usable epochs remain after raw amplitude and signal quality checks.")

    clean_epochs = epochs[retained_indices]
    epochs_fif_path = out_dir / "epochs_clean-epo.fif"
    clean_epochs.save(epochs_fif_path, overwrite=True, verbose=False)

    data_uv = (clean_epochs.get_data(copy=True) * 1e6).astype(np.float32)
    epochs_npy_path = out_dir / "epochs_tensor.npy"
    np.save(epochs_npy_path, data_uv)

    n_retained_epochs = int(data_uv.shape[0])
    retention_pct = round(100.0 * n_retained_epochs / max(1, n_total_epochs), 1)
    time_intervals = [
        [float(start_samples[idx] / sfreq), float((start_samples[idx] + samples_per_epoch) / sfreq)]
        for idx in retained_indices
    ]

    manifest = {
        "pipeline_version": PIPELINE_VERSION,
        "source_recording_id": recording_id,
        "channel_names": list(clean_epochs.ch_names),
        "units": "uV",
        "sfreq_hz": sfreq,
        "mne_version": mne.__version__,
        "effective_passband_hz": [float(raw.info["highpass"]), float(raw.info["lowpass"])],
        "epochs_shape": list(data_uv.shape),
        "time_intervals_s": time_intervals,
        "config": cfg,
        "qc_summary": qc_summary,
        "n_total_epochs": n_total_epochs,
        "n_retained_epochs": n_retained_epochs,
        "retention_pct": retention_pct,
        "notch_attenuation_db": notch_attenuation_db,
        "notch_applied_hz": notch_hz if notch_active else None,
        "interp_applied": interp_applied,
        "interp_reason": interp_reason,
        "reference_applied": reference_applied,
        "reference_reason": reference_reason,
        "ica_applied": ica_applied,
        "ica_skipped_reason": ica_skipped_reason,
        "ica_excluded_components": ica_excluded_components,
    }
    if save_cleaned:
        cleaned_path = out_dir / "cleaned_raw.fif"
        raw.save(cleaned_path, verbose=False)
        manifest["cleaned_sha256"] = compute_sha256(cleaned_path)
        manifest["cleaned_qc"] = _scan_channel_qc(raw, float(cfg["clip_uv"]), float(cfg["flatline_uv"]),
                                                  use_qc=bool(cfg["use_qc"]))
        candidates = mne.make_fixed_length_events(raw, duration=duration_s, overlap=overlap_s)[:, 0] - raw.first_samp
        assessed = {original: index for index, original in enumerate(epochs.selection)}
        retained = {int(epochs.selection[index]): order for order, index in enumerate(retained_indices)}
        decisions = []
        for original, sample in enumerate(candidates):
            index = assessed.get(original)
            reasons = (list(epochs.drop_log[original]) if index is None else [
                name for name, mask in (("NONFINITE", nonfinite), ("RAW_AMPLITUDE", over_limit), ("FLATLINE", flatline))
                if mask[index]
            ])
            decisions.append({"candidate_index": original, "epoch_index": retained.get(original),
                              "window_start_s": float(sample / sfreq),
                              "window_end_s": float((sample + samples_per_epoch) / sfreq),
                              "qc_status": "retained" if original in retained else "rejected",
                              "reason": "|".join(reasons)})
        manifest["epoch_decisions"] = decisions
    manifest_path = out_dir / "preprocessing_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    npy_sha256 = hashlib.sha256(epochs_npy_path.read_bytes()).hexdigest()
    result = {
        "recording_id": recording_id,
        "epochs_fif_path": str(epochs_fif_path),
        "epochs_npy_path": str(epochs_npy_path),
        "manifest_path": str(manifest_path),
        "npy_sha256": npy_sha256,
        "epochs_shape": list(data_uv.shape),
        "n_total_epochs": n_total_epochs,
        "n_retained_epochs": n_retained_epochs,
        "retention_pct": retention_pct,
        "notch_attenuation_db": notch_attenuation_db,
        "ica_applied": ica_applied,
        "ica_skipped_reason": ica_skipped_reason,
        "ica_excluded_components": ica_excluded_components,
        "before_window": before_window,
        "after_window": after_window,
        "qc_summary": qc_summary,
        "manifest": manifest,
    }
    (out_dir / "preprocessing_result.json").write_text(json.dumps(result), encoding="utf-8")
    try:
        from .analysis_artifacts import write_cleaning_analysis

        analysis_root = out_dir.parent.parent if out_dir.parent.name == "processed" else out_dir
        cleaning_json = write_cleaning_analysis(
            analysis_root,
            analysis_id=f"clean-{recording_id}",
            recording_id=recording_id,
            manifest=manifest,
            result=result,
            source_hash=manifest.get("cleaned_sha256") or npy_sha256,
        )
        result["analysis_json_path"] = str(cleaning_json)
    except Exception:
        result["analysis_json_path"] = None
    return result
