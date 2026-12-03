# Sprint 16 Scientific Validation (`SCIENTIFIC_VALIDATION.md`)

Executed: `2026-12-03T15:35:16.998295+00:00`

## 1. Analytic Verification (Sinusoid PSD & Unit Conversion)

| Signal | Theoretical Power | Measured Power (SciPy Welch, 1e12 scale) | Relative Error | Status |
| --- | --- | --- | --- | --- |
| 10 Hz sinusoid (20 µV peak) in Alpha (8–12 Hz) | `200.00 µV²` | `200.0000 µV²` | `0.00%` | PASS |
| 20 Hz sinusoid (10 µV peak) in Beta (13–30 Hz) | `50.00 µV²` | `50.0000 µV²` | `0.00%` | PASS |

## 2. Real EEG Dataset Validation (`datasets/local/eegmat/` — PhysioNet EEGMAT v1.0.0)

- Verified `16` EEGMAT EDF recordings (`8` participants x `2` sessions: Rest vs Mental Arithmetic), `21` EDF channels at `500 Hz`, cropped cleanly to `30 s` windows for deterministic pipeline validation.
- Effective preprocessing passband recorded honestly: `[1.0, 40.0] Hz`; Gamma (30–45 Hz) explicitly flagged `unavailable` when passband caps at `40.0 Hz`.
- Automatic `cleaning_summary.json` + `deterministic_summary.json` generated for every preprocessed recording.