# Feature Specification: Sprint 13 — Unified EEG Research Workflow, Selective Channel QEEG, Progressive Onboarding & Responsive UI/UX

## 1. Metadata
- **Sprint:** 13
- **Feature Name:** Unified EEG Research Workflow & QEEG Hardening
- **Target Platform:** Windows 11 x64 (Tauri v2 + React 19 + Rust + MNE Python)
- **Root Directory:** `D:\SEMESTER13\EEGPROJECT`
- **Branch:** `codex/eeg32-import-regression`
- **Prerequisites:** Sprint 11 QEEG Brain Mapping, Sprint 12 Interactive Mapping & Signal Explorer, Gamma Band Fix.

---

## 2. Invariants & Guardrails
1. **Offline-First & Local:** Zero external network calls or cloud dependencies; all processing runs locally on the MSVC/Python sidecar runtime.
2. **Scientific Invariance:** Selecting a subset of channels (e.g. F7, F3, F4) must NOT alter the Welch PSD, absolute power, or relative power of the retained channels on unchanged cleaned data.
3. **No False Topographic Extrapolation:** When channel coverage is sparse ($< 4$ electrodes or non-spanning frontal-only subset like F7, F3, F4), the workstation MUST NOT extrapolate unmeasured posterior scalp values across the whole head. Instead, it must switch to **Mode C: Sensor-Level Power Map** (discrete color-coded sensor nodes with numerical annotations on the head canvas).
4. **Separation of Concerns:**
   - *Display Visibility* (Show/Hide in Signal Explorer) controls visual decluttering only.
   - *Analysis Inclusion* (Include in QEEG) explicitly defines input channels to spectral estimation and spatial interpolation.
   - Channel selection in QEEG must never mutate raw recordings, delete channels from disk, or silently alter ANOVA/ML cohort policies.
5. **State Synchronization:** Active configuration (selected channels, time window, montage reviewer) and displayed results must remain strictly synchronized. Any draft modification marks displayed results as `CONFIG_CHANGED` (stale), requiring an explicit "Update Maps" trigger.

---

## 3. Detailed Requirements & BDD Scenarios

### Requirement 1: Unified Research Workflow Entry Points (P0)
- **REQ-WF-01:** Preprocessing screen provides a direct "Open Brain Mapping" action upon successful cleaning and QC.
- **REQ-WF-02:** Feature Explorer screen provides "Open QEEG Brain Mapping" and "Map Selected Channels" actions.
- **REQ-WF-03:** Signal Explorer screen provides "Map Selected Channels & Time Range" contextual action.
- **REQ-WF-04:** Channel Inventory in Overview screen provides "Use Selection in QEEG".
- **REQ-WF-05:** All entry points transfer the active recording ID, processing run ID, approved montage, selected channels, and time interval into QEEG without requiring duplicate source selection.

#### BDD Scenario: Direct Transition from Preprocessing to QEEG
- **Given:** A recording `rec-001` has completed Auto-Cleaning producing `canonical_raw.fif` and `retained_spans`.
- **When:** The researcher clicks "Open Brain Mapping" on the Preprocessing success banner.
- **Then:** The application transitions directly to `qeeg` route, auto-loads `rec-001`, reuses the verified montage if previously reviewed, and displays the ready QEEG workspace without asking the user to browse or select files again.

---

### Requirement 2: Selective Channel QEEG & Anatomical Presets (P0)
- **REQ-CH-01:** A shared channel selector component is available in QEEG, Channel Inventory, and Feature Explorer.
- **REQ-CH-02:** Anatomical region filters allow 1-click toggling of:
  - **Frontal:** Fp1, Fp2, F7, F3, Fz, F4, F8
  - **Central:** C3, Cz, C4
  - **Temporal:** T3/T7, T4/T8, T5/P7, T6/P8
  - **Parietal:** P3, Pz, P4
  - **Occipital:** O1, Oz, O2
- **REQ-CH-03:** Global selectors (`Select All`, `Deselect All`, `Invert Selection`, `Reset to Eligible`) allow rapid bulk selection.
- **REQ-CH-04:** Unchecked channels are explicitly passed to Python backend as `selection["channels"]`.
- **REQ-CH-05:** Unselected channels are listed in `evidence["excluded_channels"]` as `outside_channel_selection` and are excluded from Welch PSD and spatial interpolation.

#### BDD Scenario: Frontal Channel Selection (F7, F3, F4)
- **Given:** A 16-channel mapped recording with frontal, central, and occipital electrodes.
- **When:** The researcher selects only `F7-A1`, `F3-A1`, and `F4-A2` and clicks "Generate QEEG".
- **Then:**
  1. The backend calculates PSD and band power strictly for the 3 selected channels.
  2. The retained channels have identical absolute power ($\pm 10^{-6}\ \mu\text{V}^2$) as when computed within the 16-channel set.
  3. The unselected 13 channels are recorded as `outside_channel_selection`.
  4. The visualization engine switches to **Mode C: Sensor-Level Power Map**, rendering discs at F7, F3, F4 without extrapolating across posterior electrodes.

---

### Requirement 3: Three Valid Brain Mapping Modes (P0)
- **REQ-MAP-01 (Mode A: Full Scalp Topomap):** When $\ge 8$ valid scalp channels are selected spanning anterior, central, and posterior regions, the system renders a continuous interpolated topomap with full-head boundary (`extrapolate="head"`).
- **REQ-MAP-02 (Mode B: Regional Topomap):** When $\ge 4$ valid channels belonging to a localized anatomical region (e.g. Frontal) are selected with adequate regional span, the system renders localized interpolation masked strictly within the region (`extrapolate="local"`), leaving unmeasured regions unshaded.
- **REQ-MAP-03 (Mode C: Sensor-Level Power Map):** When $1 \le N < 4$ channels are selected (or geometry lacks 2D spanning area), the system renders the head canvas with color-coded sensor nodes, numeric channel labels, and power values at the true $(x, y)$ positions, without unscientific interpolation.

---

### Requirement 4: Results-First Compact Workspace Layout (P0)
- **REQ-UI-01:** Redesign the top of QEEG into a compact, responsive toolbar:
  - Header with active participant, recording, status, and selected channel count.
  - Primary controls (Band preset, Power metric, Time range, Generate/Update CTA) consolidated into a single horizontal toolbar.
- **REQ-UI-02:** Collapsible left-side Channel Selection Drawer/Panel with search, region chips, channel list with QC badges, and live selected count.
- **REQ-UI-03:** Central stage immediately displays Brain Maps (Delta, Theta, Alpha, Beta, Gamma) above the fold on 1280x720 viewports.
- **REQ-UI-04:** Contextual Inspector panel displaying selected electrode Welch PSD, numeric channel table, and analysis limits.
- **REQ-UI-05:** Secondary technical settings (Montage review details, Welch window length, FFT parameters, color scales) collapsed into a clean Settings Drawer.

---

### Requirement 5: Contextual Progressive Onboarding (P0)
- **REQ-ONB-01:** On first visit to QEEG, trigger a 3-step anchored spotlight guide:
  - Step 1: Highlight Channel Selector ("Choose which electrodes to include in your brain maps.")
  - Step 2: Highlight Montage Review ("Verify electrode positions before creating a spatial map." - auto-skipped if montage is already approved).
  - Step 3: Highlight Generate QEEG ("Calculate power maps for your selected channels and recording interval.")
- **REQ-ONB-02:** Spotlight guide is dismissible via "Maybe Later" or `Escape`, persists in `localStorage` under `eeg_ws_onboarding_prefs_v1`, and can be replayed from Help & Manual.

---

### Requirement 6: State Synchronization & Cache Validation (P0)
- **REQ-SYNC-01:** When the user modifies channel selection, time window, or band preset after a run, previous results are flagged with a prominent stale notice (`CONFIG_CHANGED`), and the primary button turns into `Update Maps`.
- **REQ-SYNC-02:** Cache fingerprint incorporates `recordingId`, sorted `channels`, `timeRange`, `montageFingerprint`, `bands`, `metric`, and `cleanFifSha256`. A change in any component invalidates stale cache.
- **REQ-SYNC-03:** Top montage summary counts (`Recognized`, `Valid scalp`, `Excluded`) automatically synchronize with the active inspection and result state, eliminating the "0 ch" vs "16 mapped" discrepancy.
