# Responsive UI/UX Audit & Layout Architecture

## 1. Problem Statement
The current QEEG Brain Mapping screen exhibits a vertical form-heavy structure:
1. Section A (Data Source): 3 large buttons with excessive empty background space.
2. Section B (Electrode & Montage Review): Takes 400px of vertical space before any analysis.
3. Section C (Analysis Configuration): Stretched across several rows.
4. Section D (Results): Pushed 700px below the viewport fold, requiring heavy scrolling on laptops (1280x720, 1366x768).

## 2. Redesigned Layout Architecture: Results-First Workspace
```
+----------------------------------------------------------------------------------------------------+
| QEEG Header: Recording ID | Participant | Status Badge | Channels: 16/16 Selected | Help | Stale Badge |
+----------------------------------------------------------------------------------------------------+
| Compact Analysis Toolbar:                                                                          |
| [Recording Selector] [Channels (16) v] [Preset v] [Metric v] [Start-End s] [ UPDATE / GENERATE ]   |
+----------------------------------------------------------------------------------------------------+
|                                                                                                    |
|  +----------------------------------------------+  +--------------------------------------------+  |
|  | Main Topomap Stage (Visible above the fold)  |  | Contextual Inspector Panel                 |  |
|  | - Band tabs: All | Delta | Theta | Alpha ... |  | - Selected Electrode: F3-A1                |  |
|  | - 5-Grid: Delta  Theta  Alpha  Beta  Gamma   |  | - Welch PSD Curve (0-45 Hz)                |  |
|  |   [Mode A/B Topomap or Mode C Sensor Map]    |  | - Power Table (Absolute, Relative, Log)    |  |
|  | - Scientific Colorbars                       |  | - QC & Montage Summary                     |  |
|  +----------------------------------------------+  +--------------------------------------------+  |
|                                                                                                    |
+----------------------------------------------------------------------------------------------------+
| Collapsible Drawers:                                                                               |
| [> Channel Selector Drawer] [> Montage Review & Aliases] [> Welch & FFT Settings] [> Exports]      |
+----------------------------------------------------------------------------------------------------+
```

## 3. Breakpoint & Scaling Matrix
- **1024x768 (Tablet/Small):** Single column maps, drawer overlays for channels and inspector.
- **1280x720 (Standard HD):** 4-5 map grid above the fold, side-by-side inspector.
- **1440x900 & 1920x1080 (FHD):** Full responsive multi-column layout with open channel panel and inspector.
- **DPI Scaling:** Tested at 100%, 125%, 150% without clipping or horizontal overflow.
