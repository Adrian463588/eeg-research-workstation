# Sprint 16 Machine Learning & Deep Learning Validation (`ML_VALIDATION.md`)

Executed: `2026-12-03T15:35:59.572229+00:00`
- Dataset: Local PhysioNet **EEGMAT v1.0.0** (Rest `0` vs Mental Arithmetic `1`).
- Split policy: Participant-disjoint cross-validation (`shared_participants_across_splits = 0`).

## 1. Full EEGMAT Cohort Benchmark (`evaluate_eegmat_cohort`, up to 36 Subjects)

- Participants evaluated: `36` · Folds: `5` · Split: `StratifiedGroupKFold (5 folds)`.
- Logistic Regression: Balanced Accuracy `0.5278` (95% CI `[0.4195, 0.6434]`), Macro F1 `0.5278` vs Dummy Baseline Balanced Accuracy `0.5000` / Macro F1 `0.3333`.
- ONNX Runtime CPU Parity (`model.onnx`): max abs diff `1.19e-07` (`passed = True`).

## 2. Production `trainer.py` Dual-Track Benchmark (8 EEGMAT Participants, Classical ML + CleanEEGNet PyTorch)

| Track / Model | Accuracy | Balanced Acc | Macro F1 | Dummy Baseline Macro F1 | N Participants / Held-out Epochs | ONNX Max Diff | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Classical ML · Logistic Regression | `0.5862` | `0.5862` | `0.5821` | `0.3333` | `8` / `464` | `9.50e-08` | PASS |
| Classical ML · Random Forest | `0.6466` | `0.6466` | `0.6446` | `0.3333` | `8` / `464` | `N/A` | PASS |
| Deep Learning · CleanEEGNet (6 epochs) | `0.4440` | `0.4440` | `0.4389` | `0.3333` | `8` / `464` | `7.45e-08` | PASS |

### Evaluation Scope & Feasibility Notice
- `Feasibility-only sample (N=8 participants, 464 held-out epochs): results have wide variance and are not generalizable.`
- Participant-level aggregated probabilities & fold training curves verified non-empty in all runs.
- Research benchmark only (mental arithmetic vs rest); not a clinical diagnostic classifier.