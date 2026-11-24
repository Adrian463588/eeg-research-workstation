# Test Plan: Sprint 13 — Unified QEEG Workflow & Selective Channels

## 1. Test Scenarios

### Scenario 1: Direct Entry Points
- From Preprocessing Screen, clicking "Open Brain Mapping" transitions to `qeeg` with active recording.
- From Feature Explorer, selecting F7, F3, F4 and clicking "Map Selected Channels" opens QEEG with those 3 channels pre-checked.
- From Signal Explorer, clicking "Map Selected Channels & Time Range" opens QEEG with time range and channels hydrated.

### Scenario 2: Channel Selection & Invariance
- Select F7, F3, F4.
- Verify:
  - Exactly 3 channels are sent in `selection["channels"]`.
  - Python backend returns `evidence["requested_channels"] == ["F7-A1", "F3-A1", "F4-A2"]`.
  - Retained channels have numerical invariance ($\pm 10^{-6}\ \mu\text{V}^2$) compared to 16-channel run.
  - Unselected channels are listed in `excluded_channels` as `outside_channel_selection`.

### Scenario 3: Three Brain Mapping Modes
- Mode A (Full scalp): $\ge 8$ channels across multiple regions -> `spatial_mode == "full_scalp"`, continuous interpolation.
- Mode B (Regional): $\ge 4$ frontal channels -> `spatial_mode == "regional"`, local interpolation.
- Mode C (Sensor-level): 3 channels (F7, F3, F4) -> `spatial_mode == "sensor_level"`, discrete sensor nodes with numeric values on head canvas.

### Scenario 4: Montage State Synchronization
- Verify `recognizedCount`, `mappedCount`, and `unmappedCount` match `preview?.montage_summary` or `result`, eliminating the "0 ch" discrepancy.
- Modifying channels after a run immediately sets `isStale == true` and presents `Update Maps`.

### Scenario 5: Progressive Onboarding
- First time visiting QEEG displays Step 1 (Channels), Step 2 (Montage), Step 3 (Generate).
- Dismissing via "Maybe Later" or `Escape` hides the spotlight and persists dismissal.
