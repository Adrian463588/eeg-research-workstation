# Architecture & Implementation Plan: QEEG UX Repair

## 1. End-to-End Pipeline Contract
`React (QeegScreen, QeegMontageDialog, QeegTopomapStage) → Tauri IPC (qeeg_command, start_qeeg_job, export_qeeg_artifact) → Rust (qeeg.rs) → Python/MNE (qeeg.py, qeeg_spectral.py, qeeg_figures.py, qeeg_explorer.py) → Versioned SHA-256 Artifacts`

## 2. Backend Contract Extensions (Additive, Zero Breaking Changes)

1. **`qeeg_figures.py`:**
   - `settings["color_scale"]`: `"independent"` (per-band min/max, default) or `"shared"` (global non-difference min/max across plotted bands per metric). Paired `"After − Before"` retains zero-centered `RdBu_r`.
   - `settings["interpolation"]`: `"linear" | "cubic" | "nearest"` passed cleanly to `mne.viz.plot_topomap`.
   - `settings["show_markers"]`: boolean controlling white-dot markers on static publication figures.
   - `projected_electrodes(positions)`: extracts exact Matplotlib axes-normalized `(x_norm, y_norm)` points matching `plot_topomap(..., xlim=(-0.12, 0.12), ylim=(-0.115, 0.125))` for accurate SVG overlay alignment.
   - Renders clean 220×220px borderless `panel-NNN.png` scalp maps (no baked dots) for each mapped `(role, band, metric)` panel so React can toggle markers/labels/values instantaneously without distorting scientific values.
2. **`qeeg_explorer.py`:**
   - `channel_spectra_preview(psd_parquet_path)`: returns downsampled real Welch PSD curves (`<= 200` frequency bins) per channel plus mean scalp PSD for click-electrode PSD inspection.
3. **`qeeg.py`:**
   - Validates `color_scale`, `interpolation`, `show_markers` in `settings_for()`.
   - Stores `"electrodes"` and `"bounds_hz"` / `"panel_file"` metadata in `figure_manifest.json` (`artifacts` automatically SHA-256 hashes every `panel-NNN.png`).
   - Enriches `_execute(action="preview")` with `bands`, `color_scale`, `interpolation`, `export_files`, `montage_summary`, `electrodes`, `panels` (base64 verified PNGs), and `channel_spectra`.
4. **`apps/desktop/src-tauri/src/qeeg.rs` & `lib.rs`:**
   - New `export_qeeg_artifact(run_id, item, file_name)` command: strictly allowlisted filenames, verifies SHA-256 against `figure_manifest.json` before `rfd::FileDialog` copy-out.

## 3. Frontend Component Architecture & Design Tokens
- Reuses `design/tokens.json` palette (`#0B0C0F` canvas, `#17191E` surface, `#202229` raised, `#30333C` border, `#F5F5F6`/`#A5A8B1` text, `#C63338` CTA, `#45B692` success, `#E0AF5A` warning).
- Splits responsibilities cleanly:
  - `apps/desktop/src/components/qeeg/qeegTypes.ts`: domain types, presets (`DEFAULT_BANDS`, `EEG32_PRESET`), color-scale & persistence keys.
  - `apps/desktop/src/components/qeeg/QeegMontageDialog.tsx`: modal table/review/persistence workflow built on `ModalFrame`.
  - `apps/desktop/src/components/qeeg/QeegTopomapStage.tsx`: hero topomap grid, colorbars, interactive SVG electrode overlays, click-electrode Welch PSD viewer, export toolbar, channel table.
  - `apps/desktop/src/screens/QeegScreen.tsx`: streamlined 4-section orchestrator (`A. Data Source`, `B. Electrode & Montage Review`, `C. Analysis Configuration`, `D. Brain Map Results`), stale-config signature check, and `InteractiveQeeg` linkage.
