# Implementation Plan: QEEG Gamma Recovery & Single Import UI/UX Hardening

**Document:** `specs/qeeg-gamma-import-ux-fix/plan.md`  

---

## 1. Architectural Strategy

1. **Backend Scientific Service (`python/eeg_worker/`):**
   - Enhance `qeeg_spectral.py`:
     - Implement `assess_band_eligibility(...)` returning explicit statuses: `AVAILABLE`, `LIMITED_BANDWIDTH`, `OUTSIDE_EFFECTIVE_PASSBAND`, `INSUFFICIENT_VALID_WINDOWS`, `NYQUIST_LIMIT`.
     - In `band_table(...)`, attach eligibility metadata to each band row.
     - When `Limited Gamma` ($30 - 40\text{ Hz}$) is requested, integrate over validated bins and compute proper absolute/relative/log powers.
   - Enhance `qeeg.py`:
     - Surface `band_eligibility` map in the `preview` and `run` results dictionary.
     - Ensure `BANDS` / custom band parsing accepts `Limited Gamma`.
   - Enhance `preprocess.py`:
     - Introduce clean bandpass filter presets: `standard_40` ($1 - 40\text{ Hz}$), `gamma_45` ($1 - 45\text{ Hz}$ with $50\text{ Hz}$ notch), and `broadband_50` ($0.5 - 50\text{ Hz}$).
2. **Frontend UI Components (`apps/desktop/src/`):**
   - `components/qeeg/qeegTypes.ts`:
     - Add `BandEligibility` type.
     - Add preset options: `Research 5-band (Standard 30–45 Hz)`, `Research 5-band (Limited Gamma 30–40 Hz)`.
   - `components/qeeg/QeegTopomapStage.tsx`:
     - Redesign the `Unavailable` card into an actionable diagnostic card when code is `LIMITED_BANDWIDTH`.
     - Render `Use Limited Gamma (30–40 Hz)`, `Reprocess for Gamma (1–45 Hz)`, and `Inspect Spectrum` buttons.
     - Handle `Limited Gamma` rendering cleanly when selected.
   - `screens/QeegScreen.tsx`:
     - Connect the actionable buttons to switch preset, trigger recompute, or navigate to Preprocessing.
   - `screens/ImportOverviewScreens.tsx`:
     - Remove `secondaryActions` (developer synthetic buttons).
     - Consolidate duplicate header warnings into one `Recording duration mismatch` notice.
     - Move format capability registry to collapsible details / Help.
     - Auto-probe files upon drop or browse.
     - Move SHA-256 and internal staging paths to `Inspect File Details`.
   - `screens/SignalPreprocessScreens.tsx`:
     - Provide selectable filter preset: `Standard (1–40 Hz)` vs `Gamma-Compatible (1–45 Hz)` vs `Broadband (0.5–50 Hz)`.
3. **Automated Verification:**
   - Python unit tests (`test_qeeg_gamma_spike.py` and `test_qeeg_ux_repair.py`).
   - Rust unit tests (`cargo test`).
   - Frontend unit tests (`vitest`).
   - Playwright E2E tests (`single-import-redesign.spec.ts`).
   - Windows build packaging and native verification.
