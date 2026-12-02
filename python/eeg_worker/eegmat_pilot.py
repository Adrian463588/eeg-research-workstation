"""EEGMAT (PhysioNet 1.0.0) cognitive workload rest vs arithmetic classifier pilot with strict leakage & applicability guards."""

from __future__ import annotations

import hashlib
import json
import math
import re
from pathlib import Path
from typing import Any

import mne
import numpy as np
import onnxruntime as ort
from skl2onnx import convert_sklearn
from skl2onnx.common.data_types import FloatTensorType
from sklearn.dummy import DummyClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    balanced_accuracy_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .constants import PIPELINE_VERSION
from .features import resolve_electrode_name
from .preprocess import _scan_channel_qc
from .spectral import (
    eeg_picks,
    measured_bands,
    spectrum_interval,
    spectrum_limits,
    welch_density,
)

_SUBJ_PAIR_RE = re.compile(r"^(Subject\d+)_([12])\.edf$", re.IGNORECASE)
FEATURE_NAMES = [
    "delta_rel",
    "theta_rel",
    "alpha_rel",
    "beta_rel",
    "gamma_rel",
    "log_delta_uv2",
    "log_theta_uv2",
    "log_alpha_uv2",
    "log_beta_uv2",
    "theta_alpha_ratio",
    "theta_beta_ratio",
    "faa_f4_f3",
    "mean_rms_uv",
]


def _normalize_ch(ch: str) -> str:
    clean = ch.strip()
    for prefix in ("eeg ", "eeg-"):
        if clean.lower().startswith(prefix):
            clean = clean[len(prefix) :].strip()
    return clean.split("-")[0].split("_")[0].upper()


def _extract_epoch_features(
    raw: mne.io.BaseRaw,
    *,
    picks: list[int],
    ch_names: list[str],
    win_sec: float = 2.0,
    max_epochs: int = 30,
) -> np.ndarray:
    sfreq = float(raw.info["sfreq"])
    win_samp = max(32, round(win_sec * sfreq))
    data_uv = raw.get_data(picks=picks) * 1e6
    n_times = data_uv.shape[1]
    starts = list(range(0, max(0, n_times - win_samp + 1), win_samp))[:max_epochs]
    if not starts:
        raise ValueError("Recording too short for epoch feature extraction.")

    f3_name = resolve_electrode_name(ch_names, "F3")
    f4_name = resolve_electrode_name(ch_names, "F4")
    f3_idx = ch_names.index(f3_name) if f3_name in ch_names else None
    f4_idx = ch_names.index(f4_name) if f4_name in ch_names else None

    rows: list[list[float]] = []
    for st in starts:
        seg = data_uv[:, st : st + win_samp]
        freqs, psd_ch = welch_density(seg, sfreq, nperseg=win_samp)
        lo_hz, hi_hz = spectrum_limits(raw.info, freqs, fmin=1.0, fmax=min(45.0, sfreq * 0.45))
        psd_mean = np.mean(psd_ch, axis=0)
        tot_f, tot_d = spectrum_interval(freqs, psd_mean, lo_hz, hi_hz)
        tot_pow = max(1e-12, float(np.trapezoid(tot_d, x=tot_f, axis=-1)))
        _, abs_b = measured_bands(freqs, psd_mean, (lo_hz, hi_hz))

        d_abs = float(abs_b.get("delta", 0.0))
        t_abs = float(abs_b.get("theta", 0.0))
        a_abs = float(abs_b.get("alpha", 0.0))
        b_abs = float(abs_b.get("beta", 0.0))
        g_abs = float(abs_b.get("gamma", np.nan)) if hi_hz >= 44.0 and "gamma" in abs_b else float("nan")

        if f3_idx is not None and f4_idx is not None:
            _, ch_bands = measured_bands(freqs, psd_ch, (lo_hz, hi_hz))
            a_ch = ch_bands.get("alpha")
            faa = float(math.log(max(1e-12, float(a_ch[f4_idx]))) - math.log(max(1e-12, float(a_ch[f3_idx])))) if a_ch is not None else float("nan")
        else:
            faa = float("nan")

        rms = float(np.sqrt(np.mean(seg**2)))
        rows.append(
            [
                d_abs / tot_pow,
                t_abs / tot_pow,
                a_abs / tot_pow,
                b_abs / tot_pow,
                (g_abs / tot_pow) if math.isfinite(g_abs) else float("nan"),
                math.log(max(1e-12, d_abs)),
                math.log(max(1e-12, t_abs)),
                math.log(max(1e-12, a_abs)),
                math.log(max(1e-12, b_abs)),
                t_abs / max(1e-12, a_abs),
                t_abs / max(1e-12, b_abs),
                faa,
                rms,
            ]
        )
    return np.asarray(rows, dtype=np.float32)


def _bootstrap_ci(y_true: np.ndarray, y_pred: np.ndarray, *, n_boot: int = 1000, seed: int = 42) -> dict[str, list[float]]:
    rng = np.random.default_rng(seed)
    n = len(y_true)
    bacc_vals: list[float] = []
    f1_vals: list[float] = []
    for _ in range(n_boot):
        idx = rng.integers(0, n, size=n)
        yt = y_true[idx]
        yp = y_pred[idx]
        if len(np.unique(yt)) < 2:
            continue
        bacc_vals.append(float(balanced_accuracy_score(yt, yp)))
        f1_vals.append(float(f1_score(yt, yp, average="macro", zero_division=0)))
    if not bacc_vals:
        return {"balanced_accuracy": [0.0, 0.0], "macro_f1": [0.0, 0.0]}
    return {
        "balanced_accuracy": [round(float(np.percentile(bacc_vals, 2.5)), 4), round(float(np.percentile(bacc_vals, 97.5)), 4)],
        "macro_f1": [round(float(np.percentile(f1_vals, 2.5)), 4), round(float(np.percentile(f1_vals, 97.5)), 4)],
    }


def evaluate_eegmat_cohort(
    *,
    dataset_dir: Path,
    out_dir: Path,
    max_subjects: int = 36,
    seed: int = 42,
) -> dict[str, Any]:
    """Run verified, participant-grouped EEGMAT rest vs mental arithmetic evaluation + ONNX parity."""
    ds_path = Path(dataset_dir).resolve()
    out_path = Path(out_dir).resolve()
    out_path.mkdir(parents=True, exist_ok=True)

    pairs: dict[str, dict[str, Path]] = {}
    for edf in sorted(ds_path.glob("*.edf")):
        m = _SUBJ_PAIR_RE.match(edf.name)
        if not m:
            continue
        subj_id, sess = m.group(1), m.group(2)
        pairs.setdefault(subj_id, {})[sess] = edf

    eligible_subjects = [s for s in sorted(pairs.keys()) if "1" in pairs[s] and "2" in pairs[s]][:max_subjects]
    if len(eligible_subjects) < 4:
        return {
            "compatible": False,
            "classifier_enabled": False,
            "block_reason": f"Requires >= 4 matched rest/arithmetic EEGMAT participants, found {len(eligible_subjects)}.",
        }

    # Verify protocol consistency & QC across participants BEFORE any ML
    ref_sfreq: float | None = None
    ref_channels: set[str] | None = None
    subject_recordings: list[dict[str, Any]] = []
    for subj in eligible_subjects:
        for sess_code, cond_label, y_val in (("1", "rest", 0), ("2", "arithmetic", 1)):
            fpath = pairs[subj][sess_code]
            raw = mne.io.read_raw(fpath, preload=True, verbose=False)
            sfreq = float(raw.info["sfreq"])
            picks = eeg_picks(raw.info)
            ch_names = [raw.ch_names[i] for i in picks]
            norm_chs = {_normalize_ch(c) for c in ch_names}
            qc = _scan_channel_qc(raw)
            if not qc["qc_passed"]:
                return {
                    "compatible": False,
                    "classifier_enabled": False,
                    "block_reason": f"QC failed on {fpath.name}: {qc['bad_channels']}",
                }
            if ref_sfreq is None:
                ref_sfreq = sfreq
                ref_channels = norm_chs
            else:
                if abs(sfreq - ref_sfreq) > 1e-3:
                    return {
                        "compatible": False,
                        "classifier_enabled": False,
                        "block_reason": f"Incompatible sampling rate on {fpath.name}: {sfreq} Hz != {ref_sfreq} Hz.",
                    }
                if len(norm_chs.intersection(ref_channels)) < min(4, len(ref_channels)):
                    return {
                        "compatible": False,
                        "classifier_enabled": False,
                        "block_reason": f"Incompatible EEG channel layout on {fpath.name}: {sorted(norm_chs)}.",
                    }
            subject_recordings.append(
                {
                    "subject_id": subj,
                    "condition": cond_label,
                    "y": y_val,
                    "path": fpath,
                    "raw": raw,
                    "picks": picks,
                    "ch_names": ch_names,
                }
            )

    # Extract participant-indexed epoch matrices after protocol compatibility verified
    x_list: list[np.ndarray] = []
    y_list: list[np.ndarray] = []
    g_list: list[str] = []
    for rec in subject_recordings:
        feats = _extract_epoch_features(rec["raw"], picks=rec["picks"], ch_names=rec["ch_names"])
        x_list.append(feats)
        y_list.append(np.full(feats.shape[0], rec["y"], dtype=np.int64))
        g_list.extend([rec["subject_id"]] * feats.shape[0])

    x_all = np.vstack(x_list)
    y_all = np.concatenate(y_list)
    groups = np.asarray(g_list)

    n_splits = min(5, len(eligible_subjects))
    cv = StratifiedGroupKFold(n_splits=n_splits)
    oof_probs = np.zeros((len(y_all), 2), dtype=np.float64)
    oof_preds = np.zeros(len(y_all), dtype=np.int64)
    dummy_preds = np.zeros(len(y_all), dtype=np.int64)
    split_records: list[dict[str, Any]] = []

    for fold_idx, (tr_idx, te_idx) in enumerate(cv.split(x_all, y_all, groups)):
        tr_subjs = sorted({str(g) for g in groups[tr_idx]})
        te_subjs = sorted({str(g) for g in groups[te_idx]})
        shared = set(tr_subjs).intersection(te_subjs)
        if shared:
            raise AssertionError(f"Participant leakage across fold {fold_idx}: {shared}")

        pipe = Pipeline(
            [
                ("imputer", SimpleImputer(strategy="median")),
                ("scaler", StandardScaler()),
                ("clf", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=seed)),
            ]
        )
        pipe.fit(x_all[tr_idx], y_all[tr_idx])
        oof_probs[te_idx] = pipe.predict_proba(x_all[te_idx])
        oof_preds[te_idx] = pipe.predict(x_all[te_idx])

        dum = DummyClassifier(strategy="most_frequent")
        dum.fit(x_all[tr_idx], y_all[tr_idx])
        dummy_preds[te_idx] = dum.predict(x_all[te_idx])
        split_records.append({"fold": fold_idx, "train_subjects": tr_subjs, "test_subjects": te_subjs})

    # Aggregate participant-condition predictions cleanly (one vote per (subject, true_label))
    part_true: list[int] = []
    part_pred: list[int] = []
    part_prob1: list[float] = []
    dum_part_pred: list[int] = []
    for subj in eligible_subjects:
        for lbl in (0, 1):
            mask = (groups == subj) & (y_all == lbl)
            if not np.any(mask):
                continue
            mean_p1 = float(np.mean(oof_probs[mask, 1]))
            part_true.append(lbl)
            part_prob1.append(mean_p1)
            part_pred.append(1 if mean_p1 >= 0.5 else 0)
            dum_part_pred.append(int(np.round(np.mean(dummy_preds[mask]))))

    yt_p = np.asarray(part_true, dtype=np.int64)
    yp_p = np.asarray(part_pred, dtype=np.int64)
    yprob_p = np.asarray(part_prob1, dtype=np.float64)
    yd_p = np.asarray(dum_part_pred, dtype=np.int64)

    evaluation = {
        "n_epochs_total": int(len(y_all)),
        "n_participant_sessions": int(len(yt_p)),
        "epoch_balanced_accuracy": round(float(balanced_accuracy_score(y_all, oof_preds)), 4),
        "epoch_macro_f1": round(float(f1_score(y_all, oof_preds, average="macro", zero_division=0)), 4),
        "balanced_accuracy": round(float(balanced_accuracy_score(yt_p, yp_p)), 4),
        "macro_f1": round(float(f1_score(yt_p, yp_p, average="macro", zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(yt_p, yprob_p)), 4),
        "brier_score": round(float(brier_score_loss(yt_p, yprob_p)), 5),
        "confusion_matrix": confusion_matrix(yt_p, yp_p, labels=[0, 1]).tolist(),
        "labels": ["rest", "arithmetic"],
        "bootstrap_ci_95": _bootstrap_ci(yt_p, yp_p, n_boot=1000, seed=seed),
    }
    dummy_baseline = {
        "strategy": "most_frequent",
        "balanced_accuracy": round(float(balanced_accuracy_score(yt_p, yd_p)), 4),
        "macro_f1": round(float(f1_score(yt_p, yd_p, average="macro", zero_division=0)), 4),
    }

    # Fit final pipeline on all eligible training subjects and verify CPU ONNX parity <= 1e-5
    final_pipe = Pipeline(
        [
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            ("clf", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=seed)),
        ]
    )
    final_pipe.fit(x_all, y_all)
    onnx_model = convert_sklearn(
        final_pipe,
        initial_types=[("float_input", FloatTensorType([None, len(FEATURE_NAMES)]))],
        options={id(final_pipe.named_steps["clf"]): {"zipmap": False}},
    )
    onnx_path = out_path / "eegmat_rest_vs_arithmetic_logreg.onnx"
    onnx_path.write_bytes(onnx_model.SerializeToString())

    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    py_probs = final_pipe.predict_proba(x_all[:64])
    ort_out = sess.run(None, {"float_input": x_all[:64].astype(np.float32)})
    ort_probs = np.asarray(ort_out[1], dtype=np.float64)
    max_diff = float(np.max(np.abs(py_probs - ort_probs)))
    onnx_parity = {
        "onnx_path": str(onnx_path),
        "max_abs_diff": max_diff,
        "tolerance": 1e-5,
        "passed": bool(max_diff <= 1e-5),
    }

    split_sha = hashlib.sha256(json.dumps(split_records, sort_keys=True).encode("utf-8")).hexdigest()
    manifest = {
        "task": "cognitive_workload_rest_vs_arithmetic",
        "scope_notice": "Cognitive rest vs mental arithmetic workload classification only — NOT clinical diagnosis or psychological disease probability.",
        "dataset_version": "EEGMAT-1.0.0",
        "n_participants": len(eligible_subjects),
        "n_folds": n_splits,
        "shared_participants_across_splits": 0,
        "participant_split_sha256": split_sha,
        "sampling_hz": ref_sfreq,
        "preprocessing": {"window_sec": 2.0, "step_sec": 2.0, "max_epochs_per_session": 30, "per_fold_imputation": "median", "per_fold_scaling": "StandardScaler"},
        "feature_order": FEATURE_NAMES,
        "labels": ["rest", "arithmetic"],
        "evaluation": evaluation,
        "dummy_baseline": dummy_baseline,
        "onnx_parity": onnx_parity,
        "pipeline_version": PIPELINE_VERSION,
        "limitations": [
            "Cohort comprises 36 healthy university students performing serial subtraction arithmetic.",
            "Cognitive task discriminability does not generalize to depressive disorders, clinical stress, or external acquisition hardware.",
        ],
    }
    manifest_path = out_path / "eegmat_model_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    return {
        "compatible": True,
        "classifier_enabled": True,
        "manifest": manifest,
        "manifest_path": str(manifest_path),
        "evaluation": evaluation,
        "dummy_baseline": dummy_baseline,
        "onnx_parity": onnx_parity,
    }
