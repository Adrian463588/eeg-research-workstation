# Sprint 13 — QEEG Channel Selection & 3-Mode Spatial Topomap Implementation

## 1. Overview
Sprint 13 introduces selective-channel QEEG analysis, enabling researchers to dynamically include, exclude, and group electrodes while preserving scientific provenance and numerical invariance.

---

## 2. Anatomical Region Categorization
Electrodes are automatically assigned to standardized neuroanatomical regions based on international 10–20 / 10–10 conventions:
- **Frontal**: Fp1, Fp2, F7, F3, Fz, F4, F8, AF3, AF4, etc.
- **Central**: C3, Cz, C4, FC1, FC2, CP1, CP2, etc.
- **Temporal**: T7 (T3), T8 (T4), P7 (T5), P8 (T6), FT9, FT10, TP9, TP10, etc.
- **Parietal**: P3, Pz, P4, etc.
- **Occipital**: O1, Oz, O2, PO7, PO8, etc.
- **Unknown / Auxiliary**: Non-standard labels or bipolar pairs lacking standard 10–20 mapping.

### UI Bulk Controls
In `QeegChannelSelector.tsx`, researchers can:
- **Select All / Deselect All**: Instant toggle of all valid scalp channels.
- **All Eligible**: Filters out any bad QC or unmapped auxiliary channels.
- **Region Chips**: Frontal, Central, Temporal, Parietal, Occipital one-click inclusion/exclusion.
- **Channel Search**: Instant substring filtering.

---

## 3. Spatial Representation Architecture

```
                 Number of Mapped Channels
                          │
         ┌────────────────┼────────────────┐
         ▼                                 ▼
       N ≥ 8                             N < 8
   Coverage ≥ 10%                          │
Span X, Y > -0.005                         │
         │                                 │
   [Mode A: Full Scalp]             ┌──────┴──────┐
   2D MNE Spline Interpolation      ▼             ▼
                                  N ≥ 4         N < 4
                             [Mode B: Regional] [Mode C: Sensor-Level]
                             Localized Spline   Polar Azimuthal Nodes
```

### 3.1 Mode A — Full Scalp
- Requires $\ge 8$ electrodes with coverage fraction $\ge 0.10$ and bidirectional coordinates spanning both hemispheres and anterior-posterior axes.
- Interpolated using MNE's standard `plot_topomap` Delaunay triangulation with cubic/linear spline interpolation.

### 3.2 Mode B — Regional Scalp
- Activated when 4–7 channels are selected or when channels are geographically clustered in a single region/hemisphere.
- Restricts interpolation to the convex hull of the selected sensors, preventing artifactual extrapolation across unmonitored scalp areas.

### 3.3 Mode C — Sensor-Level Power Topography
- Activated when fewer than 4 channels are selected (e.g. 1 to 3 electrodes).
- **The Mathematical Problem**: Delaunay triangulation requires at least 3 non-collinear vertices in 2D space. With $N=1, 2$ or collinear channels, MNE crashes with `IndexError: tuple index out of range` or `qhull precision error`.
- **The Mode C Solution**: `qeeg_figures.py` implements `_draw_sensor_level_head()`. Each electrode is positioned using its authentic azimuthal projection $(x = r\cos\theta, y = r\sin\theta)$ on a canonical head frame with nose and ear fiducials. Electrodes are rendered as circular sensor nodes color-mapped to absolute or relative power values with clean numeric badges.
- **Scientific Truth**: Mode C explicitly avoids fabricating 2D spatial gradients across unmeasured cortical regions.

---

## 4. Numerical Invariance Verification
When a subset of channels is analyzed, the spectral power, PSD, and relative percentage for any retained channel $c$ must be mathematically identical to its values when computed within the full montage:
$$P_{\text{subset}}(c, f) = P_{\text{full}}(c, f)$$
This invariant is enforced by independent channel-wise Welch windowing in `qeeg_spectral.py` and validated by automated regression test `test_numerical_invariance_on_channel_selection`.
