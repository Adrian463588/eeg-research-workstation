# Sprint 14 Technical Implementation: Batch QEEG Brain Mapping & Bulk Research Export

## 1. Architecture Overview
Sprint 14 connects the desktop batch pipeline directly to the scientific QEEG brain mapping and export engines across three layers:
```
React / TypeScript UI
├── BatchScreen & BatchStepPanels (Configuration & 1-Click Navigation)
├── QeegScreen (Scope Selector, Batch CTA, Dynamic Preview)
├── BatchResultsExplorer (Counters, Filters, Row Selection, Preview Triggers)
└── ExportModal (Formats, Scopes, Study Name, Zip Option)
       │
       ▼ Tauri IPC (export_batch_qeeg)
Rust Orchestration Layer (apps/desktop/src-tauri)
├── qeeg.rs (Path Sandboxing, Format Filtering, Background Process Dispatch)
└── lib.rs (Registered Handlers, Safe File System Access)
       │
       ▼ Python Subprocess Engine
Python Scientific Worker (python/eeg_worker)
├── qeeg.py (_execute batch loop, bulk_export, generate_batch_report_pdf)
├── qeeg_spectral.py (Welch PSD, Canonical Band Disjointness, Log Power)
└── qeeg_figures.py (3-Mode Topomap Rendering, Matplotlib PdfPages)
```

---

## 2. Python Scientific Worker Modifications
### 2.1 Bulk Export Engine (`bulk_export` in `qeeg.py`)
- Added action `"bulk_export"` in `qeeg.py::_execute`.
- Copies participant deliverables into `participants/<sub_id>/<ses_id>/<rec_id>/`.
- Computes cohort power aggregation across all mapped participants:
  - `cohort_band_power.csv`: Long-format table containing `participant_id`, `session_id`, `recording_id`, `channel`, `band`, `absolute_uv2`, `relative_percent`, `log_power_db`.
  - `descriptive_statistics.csv`: Summary statistics (`count`, `mean`, `std`, `min`, `q25`, `median`, `q75`, `max`) per band and channel.
- Generates cohort grand-average topomap by averaging numerical channel-level powers across participants, creating figures adhering to the 3-mode spatial engine.
- Generates `batch_report.pdf` using Matplotlib `PdfPages`:
  - Page 1: High-contrast executive summary table of cohort statistics and execution counts.
  - Subsequent pages: High-resolution topomaps for each participant and the cohort grand average.
- Produces `batch_qeeg_manifest.json` with cryptographic SHA-256 hashes of all generated files.
- Optionally creates a consolidated `.zip` archive using `shutil.make_archive`.

### 2.2 Error Isolation
In `_execute()`, each participant's spectral power calculation and figure generation runs in an isolated `try...except` block. Corrupt files or geometry mismatches log errors and produce `NUMERIC_ONLY` or `FAILED` statuses without interrupting remaining participants.

---

## 3. Rust Tauri IPC Command (`export_batch_qeeg`)
Located in `apps/desktop/src-tauri/src/qeeg.rs`:
- Validates `run_id` and checks that the run directory exists in `data/qeeg_runs/<run_id>`.
- Applies strict path sandboxing to `export_dir` (preventing directory traversal or UNC network paths).
- Dispatches execution to the Python sidecar asynchronously via `command_output` or worker subprocess.
- Returns `{ status, export_dir, zip_path, exported_items_count, files_count }`.

---

## 4. Frontend Components & UI/UX Hardening
### 4.1 `BatchResultsExplorer.tsx`
- Metric counters strip (`Total Processed`, `Maps Generated`, `Needs Review`, `Failed / Skipped`) wrapped in semantic `<dl>` tags for WCAG 2.2 AA compliance.
- Search input with `aria-label` and status filter select.
- Row-level checkboxes and bulk select toggle for granular export selection.
- `View Maps` / `Viewing` button to immediately preview any participant in `QeegTopomapStage`.

### 4.2 `ExportModal.tsx`
- Format checkboxes: PNG figures, SVG vectors, PDF reports, CSV tables, Parquet tensors, and JSON manifests.
- Export scope radio group: `All Completed Recordings (N)` vs `Selected Participants (M)`.
- Project / Study name customization.
- Package as ZIP checkbox.

### 4.3 `QeegScreen.tsx` Enhancements
- Batch scope selector in toolbar: `All batch recordings (N)` vs `Active recording only`.
- `Generate Batch QEEG (N)` CTA button with dynamic batch count.
- Integrated `BatchResultsExplorer` in Section D when multiple items exist.
- Connected `ExportModal` to `exportBatchQeeg` IPC.

### 4.4 `BatchScreen.tsx` & `BatchStepPanels.tsx` Integration
- Step 4 (Processing Configuration): Added QEEG Brain Mapping toggle, band preset selector, and power metric selector.
- Step 5 (Review & Start): Added QEEG summary card.
- Completed Batch Panel: Added 1-click `View Batch Brain Maps (QEEG)` linking directly to `QeegScreen`.
