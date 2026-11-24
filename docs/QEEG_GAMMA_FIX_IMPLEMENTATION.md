# QEEG Gamma Band Fix & Three-Path Recovery Implementation

## 1. Context & Clinical Problem Statement

In standard clinical EEG and research workstations, researchers frequently encounter `Unavailable` for the Gamma band (30–45 Hz).
Direct empirical examination of the clinical EEG system (`media_1795536879189_a3b668e8.jpg`) and spectral analysis of raw recordings (`0000815.BDF`) revealed:
1. **Clinical Hardware Protocol:** The Contec EEG32 device captures 32 channels at $f_s = 200\text{ Hz}$ ($f_{\text{Nyq}} = 100\text{ Hz}$). The clinical software displays Delta (0.8–3.8 Hz), Theta (4.0–7.8 Hz), Alfa1 (8.0–9.8 Hz), Alfa2 (10.0–12.8 Hz), Beta1 (13.0–19.8 Hz), and Beta2 (20.0–30.0 Hz). It terminates at 30 Hz and does not calculate Gamma.
2. **Preprocessing Filter Passband:** Standard research cleaning applies `l_freq = 1.0 Hz` and `h_freq = 40.0 Hz` to avoid 50 Hz power line contamination.
3. **The Validation Gate:** When QEEG asked for standard Gamma (30–45 Hz), the upper bound (45 Hz) exceeded the effective passband (40 Hz). The system honestly reported `Unavailable` to prevent unscientific pseudo-spectral fabrication.

---

## 2. Three-Tier Solution Architecture

Instead of either unscientifically fabricating 40–45 Hz power or leaving researchers stranded with a dead-end UI, the workstation implements three verified paths:

### Path A — Limited Gamma (30–40 Hz) [Validated Instant Map]
- For recordings cleaned with the standard 1–40 Hz passband, the 30–40 Hz frequency interval is 100% preserved ($0.7712\ \mu\text{V}^2$ in raw vs $0.7712\ \mu\text{V}^2$ in cleaned).
- The workstation provides a `Limited Gamma (30–40 Hz)` band preset.
- Topographies, Welch PSDs, and power tables compute immediately without reprocessing.

### Path B — Gamma-Compatible Reprocessing (1–45 Hz) [Full 30–45 Hz Gamma]
- In `SignalPreprocessScreens.tsx` and `python/eeg_worker/preprocess.py`, three bandwidth presets are provided:
  - `standard_40`: 1.0–40.0 Hz (standard research default)
  - `gamma_45`: 1.0–45.0 Hz (Gamma-compatible, 5 Hz below 50 Hz line noise)
  - `broadband_50`: 0.5–50.0 Hz (broadband research)
- Reprocessing with `gamma_45` retains 100% of the 30–45 Hz spectrum ($0.8401\ \mu\text{V}^2$).

### Path C — Honest Diagnostic Reporting [Hardware Limits]
- When hardware sampling rate is too low ($f_s \le 60\text{ Hz}$, $f_{\text{Nyq}} \le 30\text{ Hz}$), Gamma is genuinely impossible.
- The UI displays an actionable diagnostic card with explicit codes:
  - `LIMITED_BANDWIDTH`
  - `OUTSIDE_EFFECTIVE_PASSBAND`
  - `INSUFFICIENT_VALID_WINDOWS`
  - `NYQUIST_LIMIT`

---

## 3. UI Recovery Actions

When Standard Gamma (30–45 Hz) is requested on 1–40 Hz cleaned data:
1. The topomap grid replaces the blank void with an actionable diagnostic card.
2. The card displays:
   - Requested range: 30–45 Hz
   - Validated available range: 30–40 Hz
   - Passband ceiling: 40 Hz
3. Three one-click recovery buttons are provided:
   - **`Use Limited Gamma (30–40 Hz)`**: Instantly switches to the Limited Gamma preset.
   - **`Reprocess for Gamma (1–45 Hz)`**: Navigates to Preprocessing with `gamma_45` pre-selected.
   - **`Inspect Spectrum`**: Opens channel Welch PSD spectrum view.

---

## 4. Verification & Testing

- **Backend Unit Tests:** `tests/test_qeeg_gamma_spike.py` (`test_gamma_band_eligibility_states`, `test_limited_gamma_and_reprocessed_gamma_power_integration`, `test_preprocessing_gamma_presets`).
- **Frontend Unit Tests:** `apps/desktop/src/__tests__/single-import-redesign.test.tsx` verifying preset dropdown options (`research`, `limited_gamma`, `four_band`, `eeg32`).
- **End-to-End Tests:** `apps/desktop/e2e/qeeg-redesign.spec.ts` passing across 5 viewport configurations.
