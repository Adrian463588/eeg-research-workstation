# Technical Research & Spike Audit: Sprint 13 — Unified QEEG Workflow & Selective Channels

## 1. Root Cause Analysis

### 1.1 Disconnected Workflow Entry Points
- **Current State:** Preprocessing, Feature Explorer, and Signal Explorer have independent screens. In `SignalPreprocessScreens.tsx`, "Map band power" only appeared in secondary actions and called `onNavigate('qeeg')` without supplying the active recording, cleaned processing run ID, or seed parameters.
- **Root Cause:** `QeegSeed` in `qeegTypes.ts` was restricted to `{ source: 'batch' | 'workspace'; path: string; nonce: number }`. It lacked a `'single'` source variant with `recordingId`, `channels`, and `timeRange`.
- **Solution:** Expand `QeegSeed` to include `'single'` source with full context payload. Wire unified callbacks (`openQeeg(seed)`) in `App.tsx` and pass them to Preprocessing, Feature Explorer, Signal Explorer, and Channel Inventory.

### 1.2 Channel Selection in QEEG
- **Current State:** The frontend `QeegScreen.tsx` builds `selected` without a `channels` field.
- **Backend Finding:** Python's `python/eeg_worker/qeeg.py` (lines 80–97) already supports `selection.get("channels")`!
  ```python
  selected = selection.get("channels")
  if selected is not None:
      excluded.update({name: "outside_channel_selection" for name in channels if name not in selected})
      channels = [name for name in channels if name in selected]
  ```
  The Python worker cleanly handles channel filtering, excludes unselected channels as `outside_channel_selection`, computes Welch PSD exclusively on the selected channels, and returns `requested_channels: selected` in the evidence manifest.
- **Front-end Gap:** The UI lacked channel selection checkboxes, region filters, and passing `channels` inside `normalizedSelections` -> `start_qeeg_job`.

### 1.3 State Synchronization Discrepancy ("0 ch" vs "16 mapped")
- **Observed Bug in Screenshot:** Top montage bar showed:
  `Recognized: 0 ch`, `Valid scalp: 0 ch`, `Excluded: 0 ch`, while the bottom results showed `16 mapped / 16 excluded`.
- **Root Cause:** In `QeegScreen.tsx`, `recognizedCount`, `mappedCount`, and `unmappedCount` were computed strictly from `inspection`. If `inspection` was not triggered or if the screen opened via `savedRunId`, `inspection` remained `undefined` (falling back to 0).
- **Solution:** Provide fallback to `preview?.montage_summary` or `result` when `inspection` is not yet available, and trigger `quietInspect` immediately upon loading `current`.

### 1.4 Spatial Interpolation for Few Channels (F7, F3, F4)
- **Scientific Challenge:** When only 3 electrodes are selected (e.g. F7, F3, F4 in the frontal lobe), standard 2D spline/radial basis function interpolation extrapolated across the whole head creates unscientific pseudo-readings over parietal and occipital lobes where no sensors exist.
- **Solution:** Three visualization modes:
  - **Mode A (Full Scalp):** $\ge 8$ channels across multiple lobes -> Full head interpolation (`extrapolate="head"`).
  - **Mode B (Regional):** $\ge 4$ channels localized in one lobe (e.g. Frontal) -> Localized interpolation masked strictly to the region (`extrapolate="local"`).
  - **Mode C (Sensor-Level Power Map):** $< 4$ channels or sparse geometry -> Head outline with discrete color-coded sensor nodes, channel labels, and numeric power values. Unmeasured areas remain clean.
