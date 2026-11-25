# Implementation Plan: Sprint 13 — Unified QEEG Workflow, Selective Channels & Responsive UI/UX

## 1. Architectural Phases

### Phase 1: Shared Analysis Context & Workflow Integration
1. Extend `QeegSeed` in `apps/desktop/src/components/qeeg/qeegTypes.ts` to support `'single'` source with `recordingId`, `channels`, `timeRange`, `preset`, and `metric`.
2. Add `openQeeg(seed)` callback across `App.tsx` and pass to:
   - `SignalPreprocessScreens.tsx` (Direct "Open Brain Mapping" button on preprocessing success).
   - `FeatureDatasetScreens.tsx` (Add "Open QEEG Brain Mapping" and "Map Selected Channels").
   - `SignalExplorerScreen` ("Map Selected Channels & Time Range").
   - `ImportOverviewScreens.tsx` ("Use Selection in QEEG" in Channel Inventory).
3. Ensure seed context hydrates QEEG state without requiring manual reselection.

### Phase 2: Channel Selection UI & Analysis Filtering
1. Create `apps/desktop/src/components/qeeg/QeegChannelSelector.tsx`:
   - Region buttons: All, Frontal, Central, Temporal, Parietal, Occipital.
   - Channel checklist with checkboxes, QC tags, and region labels.
   - Search input for channel name.
   - Select all / Deselect all / Invert / Exclude Bad actions.
   - Interactive badge displaying `${selectedCount}/${eligibleCount} selected`.
2. Integrate `QeegChannelSelector` as a slide-out drawer or popover in QEEG.
3. Wire selected channels into `selected.selection.channels` in `QeegScreen.tsx` and pass to `start_qeeg_job`.

### Phase 3: Python Backend Selective Processing & 3-Mode Visualization
1. In `python/eeg_worker/qeeg_figures.py`:
   - Implement `assess_spatial_mode(names, positions)`:
     - Mode A: Full Scalp Topomap ($\ge 8$ channels spanning head, `extrapolate="head"`).
     - Mode B: Regional Topomap ($\ge 4$ localized channels, `extrapolate="local"`).
     - Mode C: Sensor-Level Power Map ($< 4$ channels or sparse geometry: head outline, discrete color-coded sensor disks, labels, values).
   - In `_scalp_image` and `_export_panel_png`: render according to detected spatial mode.
2. In `python/eeg_worker/qeeg.py`:
   - Ensure `selection.get("channels")` correctly isolates channels in `inst`, `density`, `counts`, and `rows`.
   - Ensure numerical invariance: Welch PSD of retained channels is identical to when computed in full set.
   - Include `spatial_mode` in panel metadata and manifest evidence.

### Phase 4: Results-First Responsive Workspace Redesign
1. Refactor `QeegScreen.tsx`:
   - Top Header: Active recording, participant, channel count badge, stale notice, help icon.
   - Compact Toolbar: Band preset, power metric, time range, "Generate QEEG" / "Update Maps".
   - Central Stage: Delta, Theta, Alpha, Beta, Gamma maps immediately visible above the fold.
   - Contextual Inspector: Selected electrode Welch PSD and numeric table.
   - Technical Settings Drawer: Montage reviewer, aliases, Welch parameters, color scales.
2. Fix montage counter synchronization:
   - Compute `recognizedCount`, `mappedCount`, `unmappedCount` with fallback to `preview?.montage_summary` or `result`.
   - Auto-trigger `quietInspect` on recording load.

### Phase 5: Progressive Onboarding & State Synchronization
1. Integrate 3-step contextual onboarding in `QeegScreen.tsx` using `OnboardingPrimitives.tsx`.
2. Enforce state synchronization:
   - Calculate `currentConfigSig` including `selectedChannels`.
   - Mark `isStale` when `currentConfigSig !== lastRunSig`.
   - Display `Update Maps` CTA when stale.

### Phase 6: Automated Testing & Verification
1. Python unit tests in `tests/test_sprint13_selective_qeeg.py`.
2. Frontend unit tests in `apps/desktop/src/__tests__/sprint13-qeeg-workflow.test.tsx`.
3. FigCraft prototype: `design/sprint-13-unified-qeeg.figcraft` & `design/exports/sprint-13-unified-qeeg.png`.
4. Full test suites: Pytest, Vitest, Cargo, Playwright E2E.
5. Windows release package in `target/27_20261125_v0.8.0_sprint13-unified-qeeg/`.
6. Git hygiene, commit, push, and CI verification.
