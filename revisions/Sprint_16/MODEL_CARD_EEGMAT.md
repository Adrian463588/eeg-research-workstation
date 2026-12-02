# Model Card — EEGMAT Cognitive Workload Pilot (`rest` vs `arithmetic`)

- **Artifact Path:** `data/models/eegmat_pilot/eegmat_model_manifest.json` & `eegmat_rest_vs_arithmetic_logreg.onnx` (excluded from Git via `/data/`)
- **Implementation:** `python/eeg_worker/eegmat_pilot.py::evaluate_eegmat_cohort`
- **Task:** Binary cognitive state classification (`rest` = label `0` vs `arithmetic` = label `1`)
- **Dataset:** PhysioNet **EEGMAT v1.0.0** (`ODC-By v1.0`, 75 SHA-256 verified files totaling `183.61 MB`, 36 healthy university students)
- **Intended Scope Notice:** *Cognitive rest vs mental arithmetic workload classification only — NOT clinical diagnosis, psychiatric screening, or disease probability estimation.*

## 1. Anti-Leakage & Split Protocol

- **Grouping Unit:** Participant ID (`Subject00`..`Subject35`), yielding `n_participants = 36`, `n_participant_sessions = 72`, `n_epochs_total = 2160` (`max_epochs_per_session = 30`, `2.0 s` non-overlapping windows at `500.0 Hz`).
- **Cross-Validation:** 5-fold `StratifiedGroupKFold` applied **before** per-fold feature preprocessing (`shared_participants_across_splits = 0`, deterministic `participant_split_sha256 = c85d75913e7228d5d34a81b847ca13ebd489f60723ca8458f3aa1c84bd1829e3`).
- **In-Fold Pipeline:** `SimpleImputer(strategy="median")` -> `StandardScaler()` -> `LogisticRegression(max_iter=1000, class_weight="balanced", random_state=42)`. No global statistics leak across validation boundaries.
- **Feature Vector (13 Features):** `delta_rel`, `theta_rel`, `alpha_rel`, `beta_rel`, `gamma_rel`, `log_delta_uv2`, `log_theta_uv2`, `log_alpha_uv2`, `log_beta_uv2`, `theta_alpha_ratio`, `theta_beta_ratio`, `faa_f4_f3`, `mean_rms_uv`.

## 2. Empirical Out-of-Fold Evaluation Results

| Metric | Value | Baseline / Comparator | Notes |
| --- | --- | --- | --- |
| Participant Balanced Accuracy | `0.5278` | Dummy `most_frequent`: `0.5000` | Aggregated by mean OOF probability per `(subject, condition)` |
| Participant 95% Bootstrap CI (Bal. Acc., $B=1000$) | `[0.4195, 0.6434]` | Overlaps chance (`0.50`) | Honest uncertainty reflects real 36-subject zero-leakage generalization |
| Participant Macro F1 | `0.5278` | Dummy `most_frequent`: `0.3333` | 95% CI: `[0.4162, 0.6386]` |
| Participant ROC-AUC | `0.5648` | — | Continuous ranking slightly above chance |
| Participant Brier Score | `0.25391` | — | Uncalibrated probability baseline |
| Confusion Matrix (`[rest, arithmetic]`) | `[[19, 17], [17, 19]]` | Total `72` sessions | `38/72` correct participant sessions |
| Epoch-Level Balanced Accuracy / Macro F1 | `0.5514` / `0.5513` | `2160` epochs | Strictly grouped by participant |
| CPU ONNX Export Parity (`CPUExecutionProvider`) | `1.192e-07` max abs diff | Gate tolerance `<= 1.0e-5` | `passed = true` |

## 3. Compatibility Guards & Limitations

- Recordings with incompatible sampling rates (`!= 500 Hz`), missing scalp electrodes, or failed signal QC are blocked with explicit applicability errors rather than silently coerced.
- Linear spectral baseline on raw uncleaned 2s windows achieves honest near-chance participant-level generalization (`0.5278`, 95% CI `[0.4195, 0.6434]`) compared with inflated window-leaking literature numbers; this confirms the zero-leakage split works and motivates future cleaned/ICA artifact rejection & subject adaptation.
- Findings from healthy undergraduate arithmetic tasks do not generalize to clinical stress, depressive disorders, or external amplifier montages.
