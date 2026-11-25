# Tasks: Sprint 14 — Batch QEEG Brain Mapping & Bulk Research Export

## Task List

- [ ] **Task 1: Python Worker Bulk Export & Cohort Aggregation Engine**
  - Owner: Biomedical Python Engineer
  - Files: `python/eeg_worker/qeeg.py`, `python/eeg_worker/qeeg_figures.py`
  - Scope: Add `bulk_export` action in `qeeg.py` supporting folder tree generation, multi-page PDF (`PdfPages`), summary CSV, grand-average topomap, and ZIP packaging.
  - Test: `tests/test_sprint14_batch_qeeg.py`

- [ ] **Task 2: Rust Tauri IPC `export_batch_qeeg` Command**
  - Owner: Senior Rust/Tauri Engineer
  - Files: `apps/desktop/src-tauri/src/qeeg.rs`, `apps/desktop/src-tauri/src/lib.rs`
  - Scope: Register `export_batch_qeeg` IPC handler with path sandboxing, destination selection, and execution via `make_runner`.
  - Test: `cargo test --workspace`

- [ ] **Task 3: BatchScreen Step 4 & 5 QEEG Configuration**
  - Owner: UI/UX & React Engineer
  - Files: `apps/desktop/src/screens/BatchScreen.tsx`
  - Scope: Add QEEG toggle and presets in Step 4; render summary in Step 5; provide post-run `View Batch Brain Maps` navigation CTA.
  - Test: `apps/desktop/src/__tests__/batch-qeeg-integration.test.tsx`

- [ ] **Task 4: Batch Results Explorer & Multi-Participant QeegScreen**
  - Owner: UI/UX & React Engineer
  - Files: `apps/desktop/src/components/qeeg/BatchResultsExplorer.tsx`, `apps/desktop/src/screens/QeegScreen.tsx`
  - Scope: Multi-participant selection controls, search/status filter, participant table with 1-click preview triggers, and Export All modal.
  - Test: `apps/desktop/src/__tests__/batch-qeeg-integration.test.tsx`

- [ ] **Task 5: End-to-End Scientific & Accessibility Verification**
  - Owner: QA Automation Lead
  - Scope: Execute Pytest, Vitest, axe-core WCAG checks, and compile Windows release bundle.
  - Deliverable: `docs/SPRINT_14_FINAL_VERIFICATION.md` in `target/28_...`.
