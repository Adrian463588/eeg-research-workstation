# Specification: QEEG Brain Mapping Montage Repair & Guided Interactive Redesign

**Feature ID:** `qeeg-brain-mapping-ux-repair`  
**Status:** Active Implementation Spec  
**Product Scope:** Offline Windows Research Workstation (Non-Diagnostic Research Scope)

## 1. Functional Requirements & Traceability

| Req ID | Requirement | Primary Owner |
| --- | --- | --- |
| `QEEG-UX-01` | Parse ear-referenced (`Fp1-A1`, `T3-A1`, `EEG Fp1`) and legacy 10–20 labels (`T3→T7`, `T4→T8`, `T5→P7`, `T6→P8`), preserving electrical reference metadata without rereferencing signals. | `python/eeg_worker/qeeg_spectral.py`, `QeegMontageDialog.tsx` |
| `QEEG-UX-02` | Distinguish digitized head coordinates (`recorded_head_coordinates`) from template-derived coordinates (`colin27_1020`, `colin27_1005`) and `Unmapped` (`Add_lead1–16`). Never invent locations or missing midline electrodes (`Fz`, `Cz`, `Pz`). | `python/eeg_worker/qeeg_spectral.py`, `QeegMontageDialog.tsx` |
| `QEEG-UX-03` | Support subset topographic interpolation when `>= 4` valid scalp sites pass bilateral/anterior-posterior geometry (`ConvexHull >= 0.10`) and QC checks, excluding `Add_lead` channels cleanly via `spatial_exclusions`. | `python/eeg_worker/qeeg_spectral.py`, `qeeg_figures.py` |
| `QEEG-UX-04` | Persist researcher-approved montage configuration (`standard`, `reviewer`, `aliases`, `use_proposals`, `allow_subset`) per recording ID and invalidate stale outputs when configuration, montage, or time interval changes. | `QeegScreen.tsx`, `QeegMontageDialog.tsx` |
| `QEEG-UX-05` | Replace the cluttered tall 2-column form with 4 structured sections: **A. Data Source**, **B. Electrode & Montage Review**, **C. Analysis Configuration**, **D. Brain Map Results**. Show only active source controls once a source is selected (`Change source` reveals switcher). | `QeegScreen.tsx` |
| `QEEG-UX-06` | Organize `C. Analysis Configuration` with progressive disclosure: primary row (`Band preset`, `Power metric`, `Color scale`, `Time interval`, `Generate QEEG` CTA) + collapsed `Advanced` Welch/figure/interpolation disclosure. | `QeegScreen.tsx` |
| `QEEG-UX-07` | Render interactive MNE topomap grid (`Delta | Theta | Alpha | Beta | Gamma`) with perceptually uniform `viridis` sequential / zero-centered `RdBu_r` paired difference colormaps, scientific units (`µV²`, `%`, `dB re 1 µV²`, `pp`), frequency bounds, inclusion counts, and explicit `Unavailable` band cards. | `qeeg_figures.py`, `qeeg.py`, `QeegTopomapStage.tsx` |
| `QEEG-UX-08` | Support interactive Band selector, Metric switcher (`Absolute / Relative / Log`), Overlay toggles (`Markers / Labels / Values`), Color scale (`Independent / Shared`), Electrode hover readout, and Click-electrode to inspect measured Welch PSD (`µV²/Hz`). | `qeeg_figures.py`, `qeeg_explorer.py`, `QeegTopomapStage.tsx` |
| `QEEG-UX-09` | Recompute Welch PSD, band power, and MNE topomaps from the selected time interval `[start_s, end_s]` or regenerated log-power settings instead of recoloring cached figures. | `qeeg.py`, `QeegScreen.tsx`, `QeegTopomapStage.tsx` |
| `QEEG-UX-10` | Provide verified local export actions (`PNG`, `SVG`, `PDF`, `CSV`, `Parquet`, `Open export folder`) backed by SHA-256 manifest verification in Rust (`export_qeeg_artifact`). | `src-tauri/src/qeeg.rs`, `QeegTopomapStage.tsx` |
| `QEEG-UX-11` | Implement complete micro-interactions & WCAG 2.2 AA compliance: `ActionButton` loading spinner, `QeegTopomapSkeleton`, cancellation, inline error recovery, zero duplicate job starts, >=44px controls, keyboard navigation, and reduced motion. | `UiControls.tsx`, `QeegScreen.tsx`, `QeegTopomapStage.tsx`, `QeegMontageDialog.tsx` |

## 2. Scientific Invariants

1. **Zero Fabricated Coordinates or Midlines:** Unknown `Add_lead1–16` remain unmapped unless explicitly mapped by a researcher; absent `Fz/Cz/Pz` are never synthesized.
2. **Voltage Reference Integrity:** `sensor_proposal()` extracts the reference string (`A1`, `A2`) strictly for display/provenance without altering voltage data in FIF.
3. **Passband Honesty:** Bands exceeding `[effective_passband_hz[0], min(effective_passband_hz[1], nyquist)]` output `status="outside_passband"` (`None`), rendering `Unavailable` rather than extrapolated or clamped values.
4. **Checksummed Exports:** Every exported figure (`scalp.png`, `scalp.svg`, `scalp.pdf`, `panel-NNN.png`) and table (`band_power.csv`, `band_power.parquet`, `psd.parquet`) is SHA-256 verified against `figure_manifest.json` before display or copy-out.

## 3. BDD Acceptance Scenarios

- **Scenario 1 — Auto-Inspection & Guided Montage Review:** Given an imported Contec EEG32 recording (`0000815.BDF`, 16 `Fp1-A1..T6-A2` + 16 `Add_lead1–16`), when selected in `QEEG Brain Mapping`, Section B displays `Recognized: 16`, `Unmapped: 16`, and `Review Electrode Mapping`. When the researcher reviews mappings in the dialog, enters `Montage reviewer`, and clicks `Approve & Apply Mapping`, the approved montage persists and `Verified geometry · standard_1020` activates.
- **Scenario 2 — Interactive Topomap Grid & Electrode PSD:** Given a completed QEEG run on `0000815.BDF`, Section D renders genuine MNE topomaps for `Delta`, `Theta`, `Alpha`, `Beta`, and an explicit `Unavailable` card for `Gamma` (1–30 Hz cleaned FIF). Clicking electrode `Fp1` plots `Fp1-A1` Welch PSD (`µV²/Hz`) alongside the scalp mean PSD.
- **Scenario 3 — Stale Config Detection & Regeneration:** Given displayed QEEG results, changing `Color scale` from `Independent` to `Shared` or changing the time interval displays a non-blocking stale-configuration notice with a 1-click `Regenerate QEEG` trigger that recomputes backend artifacts and updates `manifest_sha256`.
