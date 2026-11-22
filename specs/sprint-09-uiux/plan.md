# Sprint 09 Implementation Plan — UI/UX Hardening, Micro-Interactions & E2E

## Architecture Boundary
Continue the offline modular monolith without modifying scientific Python DSP/ML logic (`python/eeg_worker/*.py`):
`React 19 + TS + Tailwind v4 -> Tauri v2 IPC -> Rust JobManager / Storage -> Python 3.12 Worker -> SQLite / Local Files`

## Delivery Gates
1. **G0 — Baseline & Specs (`specs/sprint-09-uiux/`)**: Audit inventory (`AUD-01`–`AUD-15`), contracts (`interaction-state.schema.json`, `async-job-ui.schema.json`), usability & performance baselines, tasks, tests, risks.
2. **G1 — FigCraft Design-First (`design/`)**: Update `design/tokens.json` with contrast-verified CTA (`#C63338` >= `5.3:1`) and muted text (`#8E939E` >= `5.1:1`) + motion tokens; update `design/EEG-Research-Workstation.figcraft` via FigCraft MCP with component interaction matrix, async job/skeleton states, and `1440x900` / `1280x720` verification frames; inspect exported PNGs.
3. **G2 — Core Primitives & Safe Rust UX IPC**:
   - `apps/desktop/src-tauri/src/lib.rs`: add `list_jobs` and `open_local_folder` (path-validated, no UNC/traversal/shell interpolation) + unit tests.
   - `apps/desktop/src/index.css` & `types/eeg.ts` & `lib/ipc.ts`: sync CSS tokens, reduced-motion rules, `OperationStatus` contract, fix `trackJobProgress` (zero fabricated `2%`, adaptive `500 ms` safety poll).
   - `components/UiControls.tsx`, `components/ToastProvider.tsx`, `components/WorkstationPrimitives.tsx`, `components/WorkstationModals.tsx`: `ActionButton`, `InfoTooltip`, `OperationStatusBadge`, skeletons, `VirtualizedDataTable`, `ExportArtifactPanel`, focus-trapped/restored modals with inline validation.
4. **G3 — Navigation, Cache & Screen Hardening**:
   - `lib/workspaceCache.ts` & `App.tsx`: boot loading state, Back history (`Alt+ArrowLeft`), breadcrumbs, Active Job Pill, Recent Studies, session-scoped PSD/EDA/signal caches.
   - All 12 screens hardened for duplicate-click prevention (`inFlightRef`), truthful job/cancel/retry lifecycle, skeletons, keyboard accessibility, and workflow shortcuts.
5. **G4 — Automated Component, A11y & Playwright CLI Verification**:
   - Vitest + RTL + `axe-core` suite (`sprint09-uiux.test.tsx`).
   - Playwright CLI Chromium regression (`e2e/sprint09-uiux.spec.ts`) across `1280x720`, `1440x900`, `1920x1080`, `100%/125%/150%` scaling, keyboard nav, reduced motion, and `axe-core` contrast/ARIA checks.
6. **G5 — Scientific Regression & Native Windows Tauri E2E**:
   - Full Ruff + Pytest + Cargo test + Clippy + Windows build (`eeg-research-workstation.exe`).
   - Isolated WebView2 CDP E2E (`data/qa-sprint09/`) verifying real EDF/BDF/ZIP/RAR/MNE/SciPy/ML/ONNX/Export/Cancel/Retry/Restart + live `axe-core` + before/after latency & usability metrics.
7. **G6 — Release `v0.5.0` & Remote Verification**:
   - Version bump (`0.5.0`), `CHANGELOG.md`, `README.md`, `.github/workflows/release.yml`, DevSecOps hygiene scan, branch PR, merge to `main`, CI watch, tag `v0.5.0`, remote release asset verification.
