# Implementation Plan: Sprint 14 — Batch QEEG Brain Mapping & Bulk Research Export

## 1. Architectural Strategy: Modular Monolith Extension
Rather than inventing a new batch processing engine, Sprint 14 extends the existing modular architecture:
1. **Scientific Engine (`python/eeg_worker/`)**:
   - `qeeg.py`: Enhance `execute()` to produce aggregated run-level metadata (`batch_summary.csv`, `cohort_band_power.csv`, multi-page `batch_report.pdf`, and `cohort/grand_average_topomap.png`). Add action `bulk_export` to assemble the structured output tree and optional ZIP archive.
   - `qeeg_spectral.py` & `qeeg_figures.py`: Keep intact as the canonical single/batch scientific computation services (100% numerical parity).
2. **Desktop Orchestration (`apps/desktop/src-tauri/`)**:
   - `src-tauri/src/qeeg.rs`: Add Tauri IPC command `export_batch_qeeg` to trigger structured export to a chosen folder or ZIP file, validating sandboxed paths and file permissions.
3. **Frontend UI Components (`apps/desktop/src/`)**:
   - `BatchScreen.tsx`: Add QEEG configuration options to Step 4 (Configure) and summary to Step 5 (Review & Start). On completion, link directly to Batch QEEG.
   - `QeegScreen.tsx`: Support multi-participant selection when `source === 'batch' | 'workspace'`. Integrate `BatchResultsExplorer.tsx` to display summary cards, participant table, and bulk export actions.
   - `BatchResultsExplorer.tsx`: Reusable component displaying participant table, search, status filters, 1-click preview triggers, and `Export All` modal.

---

## 2. Vertical Slices & Execution Order

### Slice 1: Python Worker Bulk Export & Cohort Aggregation
- Implement `bulk_export` in `qeeg.py`:
  - Iterates over generated items in `output / f"item-{index}"`.
  - Copies figures and tables into `participants/<sub_id>/<ses_id>/<rec_id>/`.
  - Generates `batch_summary.csv` and `batch_qeeg_manifest.json`.
  - Generates multi-page PDF `batch_report.pdf` using Matplotlib `PdfPages`.
  - Computes cohort descriptive statistics and grand-average topomap when $\ge 2$ participants share identical channel sets.
  - Bundles into a `.zip` archive when requested.
- Pytest verification: test batch export structure, CSV schema, and ZIP integrity.

### Slice 2: Rust Tauri IPC `export_batch_qeeg`
- Define `export_batch_qeeg(run_id, destination_dir, as_zip, formats)` in `qeeg.rs`.
- Enforce path validation, prevent symlink traversal, and call python worker `qeeg --request ...`.
- Cargo test verification.

### Slice 3: BatchScreen Step 4 & 5 Integration (Entry B)
- In `BatchScreen.tsx`, Step 4: add `"Enable QEEG Brain Mapping"` checkbox.
- When enabled, expose band preset and power metric choices.
- Pass QEEG settings into the batch submission payload.
- On batch completion, render `View Batch Brain Maps` CTA navigating to `QeegScreen` with pre-loaded batch source.

### Slice 4: QeegScreen Multi-Participant & Batch Results Explorer (Entry C)
- In `QeegScreen.tsx`, support multi-selection (`selections: Selection[]`).
- Create `BatchResultsExplorer.tsx` to render the results table, filter controls, map counts, and export triggers.
- Wire `openPreview(itemIndex)` to immediately render any participant's topomap in the main viewer stage.

### Slice 5: Verification, Benchmarking, and Packaging
- Execute Vitest, Pytest, and Cargo test suites.
- Package Windows installer and portable archive in `target/28_20261125_v0.8.0_sprint14-batch-qeeg/`.
- Generate SHA-256 checksums and commit to Git.
