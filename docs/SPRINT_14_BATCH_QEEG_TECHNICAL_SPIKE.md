# Sprint 14 Technical Spike — Batch QEEG Brain Mapping & Bulk Research Export

## 1. Executive Summary & Objective
This technical spike investigates the actual implementation architecture of the EEG Research Workstation to determine the exact seams, data structures, and pipeline connections required for end-to-end Batch QEEG Brain Mapping and Bulk Research Export.

The target outcome is: **one-time folder/archive import, one-time configuration, one-time batch run, and automated multi-participant brain map generation with bulk export.**

---

## 2. Technical Findings from Actual Code Inspection

### 2.1 Backend Pipeline (`python/eeg_worker/qeeg.py` & `batch.py`)
- **Shared Scientific Service**:
  `python/eeg_worker/qeeg.py` uses `qeeg_spectral.py` (`estimate`, `band_table`, `reviewed_montage`) and `qeeg_figures.py` (`export_figures`, `assess_spatial_mode`). Both single and batch QEEG routes already funnel through `analyze()` and `estimate()` in `qeeg.py`. No secondary PSD algorithm exists or is needed.
- **Multi-Item Batch Support**:
  `qeeg.py` lines 882–910 (`planned`) and 1136–1264 (`_execute`) already accept a list of `selections: [...]` (1 to 128 recordings). The loop iterates through groups, creates an atomic output directory `data/qeeg/<run_id>/item-<index>/`, executes Welch PSD, generates topomap figures, and emits progress events (`verifying`, `welch`, `export`, `checkpoint`).
- **Resilience to Single Failures**:
  Line 1256 explicitly wraps each item in `try ... except (OSError, ValueError, RuntimeError, KeyError, TypeError) as error: item.update(status="FAILED", issue=str(error))`. A single corrupt recording or unmapped montage does not crash the entire batch; remaining eligible recordings continue processing.
- **Cache & Checkpointing**:
  `checkpoint(folder, digest)` validates the SHA-256 signature of inputs, configuration, and environment (`SOFTWARE`, `INTERPOLATION`, `paths.get('config_sha256')`). Unchanged recordings are reused immediately without re-computation.

### 2.2 Desktop Orchestration (`apps/desktop/src-tauri/src/qeeg.rs`)
- **Tauri IPC Command `start_qeeg_job`**:
  Receives `{ request: { source, path, selections, settings }, resume }`, writes to `data/qeeg/<run_id>/request.json`, spawns a background job tracked via `state.jobs`, and streams progress back to the frontend.
- **Export Limitation in `qeeg.rs`**:
  `export_qeeg_artifact` only exports a single file from a single item (`item: u64, file_name: String`) via a native save file dialog. There is currently no IPC handler for bulk multi-participant export or research ZIP archive packaging.

### 2.3 Frontend Interface (`apps/desktop/src/screens/`)
- **Batch EEG Wizard (`BatchScreen.tsx`)**:
  Step 1 (Source) -> Step 2 (Overview) -> Step 3 (Participants) -> Step 4 (Configure) -> Step 5 (Review & Start).
  Step 4 only configures cleaning filters and rejection criteria. There is no toggle or configuration for QEEG Brain Mapping.
  Step 5 completes preprocessing, but does not provide a direct action to run Batch QEEG.
- **QEEG Screen (`QeegScreen.tsx`)**:
  When `source` is a `batch` or `workspace`, `load()` catalogs all records (`records: RecordRow[]`). However, the UI selection state only permits selecting one `activeRecordId` at a time. The toolbar lacks multi-participant checkboxes, bulk montage review, and batch results explorer.
  When `result.items.length > 1`, the screen simply renders a raw vertical list of items with individual "View results" buttons, without a search/filter table, batch summary metrics, or bulk export buttons.

---

## 3. Architecture & Seams for Sprint 14

### 3.1 Entry Point Architecture
1. **Entry A — Single Recording**:
   `Single Import -> Preprocessing & QC -> Open Brain Mapping -> Generate QEEG -> Export`. Fully intact.
2. **Entry B — New Batch**:
   `Batch EEG -> Step 4 (Configure)`: Add `Generate QEEG Brain Maps` toggle with options (Channel selection preset, Band preset, Power metrics).
   On batch completion, provide direct CTAs: `View Batch Brain Maps` and `Export All QEEG`.
3. **Entry C — Completed Batch / Research Workspace**:
   `QEEG Brain Mapping -> Open Completed Batch -> Select Participants (Bulk checkboxes: All, None, Eligible) -> Apply Standard 10–20 to Compatible -> Generate Batch QEEG -> Bulk Export`.

### 3.2 Bulk Export & Cohort Aggregation Engine
Add a Python scientific worker endpoint (`batch_export` or action `bulk_export` in `qeeg.py`):
1. **Directory Structure**:
   `Research_Output/<Study_Name>/QEEG/run-<id>/`
   - `participants/<sub_id>/<ses_id>/<rec_id>/`: Individual maps (`scalp.png`, `scalp.svg`, `scalp.pdf`), tables (`band_power.csv`, `band_power.parquet`), `figure_manifest.json`, `methods.json`.
   - `cohort/`: `cohort_band_power.csv`, `cohort_band_power.parquet`, `descriptive_statistics.csv`, `grand_average_topomap.png`.
   - Root: `batch_qeeg_manifest.json`, `batch_qeeg_config.json`, `batch_summary.csv`, and `batch_report.pdf` (multi-page PDF via Matplotlib `PdfPages`).
2. **Research ZIP Packaging**:
   Option to bundle the entire output tree into a single `.zip` file for distribution.
3. **Rust IPC Command**:
   `export_bulk_qeeg(run_id, destination_dir, options)` and `export_qeeg_zip(run_id, zip_path)`.

---

## 4. Risks & Mitigations
- **Memory Spikes during Batch Figures**:
  *Risk*: Rendering 32+ Matplotlib figures concurrently could exhaust memory.
  *Mitigation*: Bounded sequential item processing with explicit figure closure (`plt.close('all')`) inside each item.
- **Channel Mismatch Across Participants**:
  *Risk*: Different participants may have slightly different channel counts or unmapped auxiliary leads.
  *Mitigation*: Common compatible channel intersection or per-recording eligibility validation; skip unmapped channels cleanly.
- **Passband Ceiling for Gamma**:
  *Risk*: Batch recordings cleaned at 1–40 Hz will mark 30–45 Hz Gamma as unavailable.
  *Mitigation*: Default to `limited_gamma` (30–40 Hz) or `eeg32` clinical preset when passband ceiling $\le 40$ Hz, reporting availability transparently.
