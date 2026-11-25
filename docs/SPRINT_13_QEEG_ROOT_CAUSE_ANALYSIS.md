# Sprint 13 — QEEG Root Cause Analysis & Technical Diagnostics

## 1. Executive Summary
During validation of Sprint 11 & 12 QEEG Brain Mapping and Single Import workflows, two primary categories of defects and usability bottlenecks were identified:
1. **QEEG Spectral & Spatial Limitations**:
   - **Gamma Band Incompatibility**: Delta (1–4 Hz), Theta (4–8 Hz), Alpha (8–13 Hz), and Beta (13–30 Hz) rendered topographic maps successfully, but Gamma (30–45 Hz) remained permanently `Unavailable` (`OUTSIDE_EFFECTIVE_PASSBAND` / `LIMITED_BANDWIDTH`).
   - **Rigid Full-Scalp Montage Gate**: `reviewed_montage` enforced hardcoded geometric spans (`span_x >= 0.08`, `span_y >= 0.08`, and $\ge 8$ electrodes across full scalp). Selecting regional or sparse electrode sets (e.g., Frontal-only or Temporal-only) triggered `MONTAGE_REVIEW_REQUIRED` and blocked topomap generation.
   - **Triangulation Failures on Sparse Channels**: MNE's `plot_topomap` uses Delaunay triangulation, which crashes with `IndexError` or produces unscientific visual distortion when $N < 3$ or when points are collinear.
2. **Single Import UI/UX Noise**:
   - Developer test buttons (`Generate Synthetic Sample (.edf)`, `Generate Synthetic Sample (.csv)`, `Test Unknown .dat Binary`) cluttered the primary user workflow.
   - Multiple stacked and duplicate warning banners repeated the same header record count notice for EDF/BDF files.

---

## 2. Deep-Dive Root Cause Analysis

### 2.1 Gamma Band Unavailable Root Cause
- **Signal Preprocessing Passband**: The default MNE preprocessing bandpass filter in the pipeline applies:
  $$\text{Highpass} = 1.0\text{ Hz}, \quad \text{Lowpass} = 40.0\text{ Hz}$$
- **QEEG Spectral Request**: The default `BANDS['Gamma']` was defined as `(30.0, 45.0)` Hz.
- **Eligibility Check**: `assess_band_eligibility()` evaluates whether the requested band ceiling exceeds the filter passband ceiling:
  $$f_{\text{high}} (45.0\text{ Hz}) > f_{\text{passband\_max}} (40.0\text{ Hz})$$
- Because $45 > 40$, the engine classified the band as `LIMITED_BANDWIDTH` and set `available = False`.
- Consequently, power values were zeroed out, marked `outside_passband`, and rendered on the UI with an `Unavailable` badge rather than computing power for the valid portion or offering a compatible passband preset.

### 2.2 Strict Full-Scalp Montage Gate Root Cause
- In `python/eeg_worker/qeeg_spectral.py`, `reviewed_montage` validated electrode sets using:
  ```python
  if len(selected) < 8 or not (np.ptp(xy[:, 0]) >= 0.08 and np.ptp(xy[:, 1]) >= 0.08):
      issue = "Full scalp montage requires adequate spatial coverage."
  ```
- This architectural assumption coupled montage approval strictly to full-head 10–20 caps, preventing researchers from isolating Frontal (Fp1, Fp2, F3, F4) or Motor/Central channels for focused hemispheric studies.
- If fewer than 8 channels were retained or if all channels lay in one hemisphere/region, the entire QEEG pipeline was halted with `MONTAGE_REVIEW_REQUIRED`.

### 2.3 Single Import UI Clutter
- Developer convenience test buttons (`Generate Synthetic Sample`, etc.) were placed prominently in the main user action row next to `Validate & Import`.
- For files with duration discrepancies (such as BDF recordings stopped mid-session), the UI simultaneously rendered:
  1. Header record count mismatch notice in the staging card.
  2. Consolidated `Recording duration mismatch` `QCNotice`.
  3. `probe.parser_warnings` echoing the exact same header count sentence.
- This created perceived instability, making the production application feel like an unfinished developer prototype.

---

## 3. Remediations Implemented
1. **Passband-Adaptive Band Presets**:
   - Maintained scientific honesty: never fabricate or interpolate frequencies filtered out during preprocessing.
   - Added `LIMITED_GAMMA_PRESET` (30–40 Hz Gamma) and `EEG32_PRESET` (Delta, Theta, Alpha1, Alpha2, Beta1, Beta2 up to 30 Hz matching clinical standards).
   - In `QeegScreen`, provided instant preset switching and informative guidance on filter passband requirements.
2. **Three-Tier Spatial Modes**:
   - **Mode A (Full Scalp)**: $\ge 8$ channels with bidirectional scalp spread $\rightarrow$ authentic 2D MNE Delaunay spline interpolation.
   - **Mode B (Regional)**: $\ge 4$ localized channels $\rightarrow$ bounded regional scalp interpolation.
   - **Mode C (Sensor-Level)**: $< 4$ channels $\rightarrow$ discrete azimuthal polar sensor nodes ($x = r\cos\theta, y = r\sin\theta$) colored by absolute/relative power, avoiding triangulation crashes.
3. **Single Import Cleanliness**:
   - Removed synthetic and developer debug triggers from production import views.
   - Consolidated duration notices into a single non-blocking `QCNotice`.
