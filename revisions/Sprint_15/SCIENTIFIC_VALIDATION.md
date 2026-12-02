# Sprint 15 Scientific Validation (`SCIENTIFIC_VALIDATION.md`)

**Date:** 2026-12-01 | **Branch:** `codex/sprint-15-ai-research-assistant` | **Status:** VERIFIED ON REAL EEG DATA

## 1. Independent Numerical Verification on Real `POST KONTROL` 32-Ch EDF

- **Source File:** `D:\SEMESTER13\EEGPROJECT\POST KONTROL\POST KONTROL\A1\EEG32EDFCase\0000888.EDF`
- **Recording Properties:** `32` EEG channels, `sfreq = 200.0 Hz`, `637` retained 2.0-second epochs (`1.0–40.0 Hz` bandpass, `50.0 Hz` notch, average reference).
- **Worker vs Independent `scipy.signal.welch` Cross-Check:**
  - `welch_density(...)` vs `scipy.signal.welch(window="hann_periodic", detrend="constant", scaling="density")` across all `32` channels and frequencies `1.0–40.0 Hz`: **`welch_psd_max_abs_diff_uv2_hz = 0.0`**.
  - Trapezoidal band integration parity (`tests/test_sprint15_scientific_fidelity.py`): agrees within `rtol <= 1e-4` against `np.trapezoid`.
- **Passband Eligibility Guard (`1–40 Hz` vs `1–45 Hz`):**
  - On `1–40 Hz` cleaned epochs: Delta (`71.4902 uV²`, `44.833%`), Theta (`32.1146 uV²`, `20.234%`), Alpha (`16.9462 uV²`, `10.691%`), Beta (`35.4051 uV²`, `22.339%`), **Gamma (`30–45 Hz`): explicitly marked `unavailable` (`OUTSIDE_EFFECTIVE_PASSBAND`)**.
  - On `1–45 Hz` cleaned epochs: Gamma passes eligibility and computes finite numerical band power cleanly (`tests/test_sprint15_scientific_fidelity.py`).

## 2. Leakage-Free Cohort Modeling & Participant-Grouped LOSO Verification

Evaluated on **8 real 32-channel EDF recordings** across two distinct study folders on disk (`4` from `POST KONTROL`: `A1`, `A2`, `A3`, `A12`; `4` from `POST EKSPERIMEN_RUANG B`: `A11`, `A14`, `B15`, `B3`, dataset SHA-256 `1980369574fa46a2b9ce6207c91ba2608abdc520d98f5ef8ff9602c63823b0f6`):

| Track / Algorithm | Scope | Macro F1 | Balanced Acc | ROC-AUC | Brier | ECE | ONNX Max Abs Diff |
|---|---|---|---|---|---|---|---|
| Track A · Logistic Regression (`logreg`) | Epoch-level (`5,185` epochs) | `0.5715` | `0.5774` | `0.5858` | `0.35145` | `0.30555` | `7.033e-6 <= 1e-5` (**PASS**) |
| Track A · Logistic Regression (`logreg`) | **Participant-level (`n = 8`)** | `0.6190` | `0.6250` | `0.7500` | `0.22571` | `0.20863` | Shared bundle |
| Track B · `CleanEEGNet` (4 epochs, early stop) | Epoch-level (`5,185` epochs) | `0.3512` | `0.3584` | `0.3149` | `0.40195` | `0.36045` | `9.537e-7 <= 1e-5` (**PASS**) |
| Track B · `CleanEEGNet` (4 epochs, early stop) | **Participant-level (`n = 8`)** | `0.2500` | `0.2500` | `0.1875` | `0.37232` | `0.45606` | Shared bundle |

### Key Scientific Observations (Zero Leakage, Honest Reporting)
1. **Zero Data Leakage (`group_before_windowing = True`):** Overlapping windows never cross subject folds, BIDS/shared `ses-*` session tags are participant-scoped (`_scoped_session_id`), and `SimpleImputer(strategy="median")` + `StandardScaler()` fit strictly inside each fold's training split (`fold_imputation_leakage_free = True`).
2. **Small-N Reality:** Under strict LOSO with `n = 8` real participants, unregularized deep learning (`CleanEEGNet`, 4 epochs) underfits relative to regularized `logreg` (`0.619` vs `0.250` participant Macro F1). Both results are preserved transparently without inflating synthetic accuracy.
3. **Cohort Statistics (`alpha_rel_participant_mean`):** Two-sided Mann-Whitney U (`n = 8`, `U = 6.0`, `p_raw = 0.6857`, `rank_biserial = 0.25`) aligns with non-significant univariate separation at `n = 8`.
4. **Regression Track & Multiclass Matrix:** Verified cleanly in `tests/test_sprint15_ml_metrics.py` (`ridge` regression `MAE`/`RMSE`/`R²`/`pearson_r` + CPU ONNX parity `<= 1e-5`; 3-class `StratifiedGroupKFold` dynamic `3x3` confusion matrix).

## 3. External Label Audit & Exploratory Integrity

- Verified CSV/XLSX bulk import (`python/eeg_worker/labels_import.py`) audits matched recordings, unmatched recordings (`unmatched_recording_count`), unmatched external rows, duplicate participant IDs, and missing target values, writing `label_audit.csv`.
- Unlabeled cohorts remain usable for QEEG Brain Mapping and Statistics & EDA without coercing fake class labels.
