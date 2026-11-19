# OpenSpec / BMAD Gate 3 Contract: Controlled Implementation

- **Parent Contracts**: [01-eeg-workstation-sdd.md](./01-eeg-workstation-sdd.md), [03-ui-layout-design.md](./03-ui-layout-design.md)
- **Authoritative Specs**: `specs/constitution.md`, `specs/requirements.md`, `specs/plan.md`, `specs/tasks.md`, `specs/verification.md`, `design.md`, `DESIGNLAYOUTING/PRD(6).md`, `AGENTS.md`
- **Approved Date**: 2026-11-19 (User approved Gate G1 FigCraft layout and authorized Gate 3 SDD implementation)
- **Methodology**: Spec Kit + BMAD (`Architect`, `Analyst`, `Developer`, `QA / Safety`) with strict `RED -> GREEN -> KEEP` TDD.

## Gate 3 Scope & Boundaries

1. **In Scope (MVP + P1 Offline Desktop Workstation)**:
   - `T001`–`T003`: Rust workspace + `crates/core` (SQLite 12-table migrations, path traversal sandbox, SHA-256 checksums, Python sidecar JSONL supervisor) + Tauri v2 shell (`apps/desktop/src-tauri/`).
   - `T004`–`T008`: Python scientific worker (`python/eeg_worker/`) covering multi-format EEG ingest (`.edf`/`.bdf`/`.vhdr`/`.set`/`.fif` + strict mapped `.csv`/`.tsv`/`.xlsx`), decimated waveform windowing & Welch PSD, reversible MNE preprocessing & QC, and valid time-domain/spectral feature extraction to Parquet (`[epochs, channels, features]`, zero invented `DSDNN`/`RMSD`/EEG-`SDNN`).
   - `T006` + FigCraft Parity UI: Complete 9-screen React 19 + TypeScript + Tailwind CSS frontend (`01 Import` through `09 Settings`) + all 4 operational states (`Empty`, `Loading + Cancel`, `Import Error`, `ABSTAIN / Parity Block`) matching `design/tokens.json` and `design/EEG-Research-Workstation.figcraft`.
   - `T009`–`T014`: Subject-disjoint dataset builder (`INV-04`, split by `participant_id` before overlapping windows), Classical ML (`SVM`, `RF`, `LDA`) & PyTorch `EEGNet` (`[epochs, channels, samples]`), ONNX export + parity check (`max_abs_diff <= 1e-5`, `INV-05`, `INV-06`), Rust/sidecar offline inference with `ABSTAIN` gate (`INV-07`), and CSV/Parquet/PDF research report export.
2. **Scoped Boundaries / Deferred Items**:
   - `T015`: Tauri bundle configuration prepared; standalone offline VM `.exe` installer QA requires dedicated target VM pass.
   - `T016`: P2 live hardware streaming (`BrainFlow` / LSL) remains deferred behind an optional adapter trait (`specs/tasks.md` / `AGENTS.md`) until target headset hardware is confirmed.

## Mandatory TDD Verification Gates

- Python scientific invariants (`pytest` + `ruff check`): `INV-01`..`INV-08`, `FR-01`..`FR-08`.
- Rust core & IPC (`cargo test`): SQLite schema migrations, `..`/UNC path traversal rejection, raw SHA-256 verification, sidecar roundtrip, `ABSTAIN` guardrail.
- React UI & a11y (`npm test`, `npm run typecheck`, `npm run build`, headless visual verification at `1440×900` & `1280×720`): all 9 FigCraft screens, operational states, WCAG 2.2 AA semantics, non-diagnostic disclaimer (`INV-07`).
