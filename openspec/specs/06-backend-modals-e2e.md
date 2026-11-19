# OpenSpec / BMAD Extension: End-to-End Backend Persistence, Modals & Tauri IPC

- **Parent Spec**: [05-frontend-audit-t015-t016.md](./05-frontend-audit-t015-t016.md)
- **Authoritative Specs**: `AGENTS.md`, `DESIGNLAYOUTING/PRD(6).md`, `design.md` (§6–§7), `specs/plan.md`, `specs/verification.md`

## Deliverables

1. **Full SQLite Persistence (`crates/core/src/storage.rs`)**:
   - `register_imported_recording`: atomically inserts/upserts `participants`, `sessions`, `recordings`, `channels`, `events`, and `audit_logs` inside a SQLite transaction.
   - `record_processing_run`: inserts `processing_runs` & `epochs` rows + audit log.
   - `record_feature_set`, `register_model`, `record_prediction`, and `backup_sqlite` (using SQLite online backup / consistent snapshot).
2. **Complete Tauri Commands (`apps/desktop/src-tauri/src/lib.rs`)**:
   - Wire `sidecar_health`, `probe_eeg_file`, `import_eeg_file`, `read_signal_window`, `compute_psd`, `run_preprocessing`, `extract_features`, `build_dataset`, `train_eeg_model`, `export_and_verify_onnx`, `infer_onnx_verify`, `export_report`, `workspace_diagnostics`, `backup_sqlite_db`, `export_diagnostic_bundle`, and `create_sample_recording` (writes a local synthetic EDF fixture inside `data/samples/` for one-click offline workstation validation).
3. **Interactive Modals & Full UI <-> Backend IPC (`apps/desktop/src/`)**:
   - `ConfirmationDialog` (`<dialog>`): confirms `Clear Session`, warns before loosening `INV-01` read-only raw lock, and confirms `Cancel Job` if destructive.
   - `AnnotationModal` (`<dialog>`): creates timestamped `Baseline`/`Task`/`Eye blink`/`Recovery` markers with onset & duration.
   - `VASPssThresholdModal` (`<dialog>`): edits protocol/PSS labeling threshold on `06 Datasets & Labels`.
   - `ReportExportModal` (`<dialog>`): configures study title & triggers `export_report` (`PDF`, `CSV`, `Parquet`).
   - All 9 screens call typed IPC adapters in `src/lib/ipc.ts` cleanly inside Tauri desktop mode, falling back safely to deterministic offline fixtures only in standalone browser preview.
