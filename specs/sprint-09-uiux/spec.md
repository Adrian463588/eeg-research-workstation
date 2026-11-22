# Sprint 09 Specification — UI/UX Hardening, Micro-Interactions, Accessibility & E2E Verification

> **Governing Constitution:** `specs/constitution.md` (`Offline-First`, `INV-01` Raw Immutability, `INV-04` Subject-Disjoint Splits, `INV-05` ONNX Parity, `INV-07` Non-Diagnostic Research Scope).
> **PRD Source:** `PRD_SPRINT_09_UIUX_HARDENING_MICRO_INTERACTIONS.md`.

## 1. Functional & Quality Requirements (`UX09-001` – `UX09-025`)

| ID | Priority | Requirement | Acceptance Criteria (Given-When-Then) |
|---|---|---|---|
| UX09-001 | P0 | Full UI audit | Every active screen (`Import`, `Batch`, `Overview`, `Signal Explorer`, `Preprocessing`, `Feature Explorer`, `Statistics & EDA`, `Research Workbench`, `Timeline`, `Datasets`, `Models`, `Results`, `Settings`) and shared primitive is inventoried with root cause and owner in `interaction-inventory.md`. |
| UX09-002 | P0 | Button states | Given any interactive `<button>`, it defines perceptible `hover`, visible `:focus-visible`, `active` press feedback, `disabled` opacity/cursor + reason hint, and `loading` (`aria-busy="true"`, inline spinner, width stability) without triggering duplicate submission. |
| UX09-003 | P0 | Skeleton loading | Given initial Tauri boot or async data load (`Overview`, `Import` probe, `Batch` scan, `Signal Explorer`, `Feature Explorer` PSD/Parquet, `Statistics`, `Research Workbench`, `Settings` diagnostics), structured geometric skeletons render after a brief delay (`120 ms` where applicable) and never flash on instant non-Tauri renders. |
| UX09-004 | P0 | Progress feedback | Given a queued/running Rust/Python job, `trackJobProgress` and `JobProgress` map `IDLE / QUEUED / RUNNING / COMPLETED / FAILED / CANCELLED / REVIEW_REQUIRED` truthfully: `indeterminate` (`pct = null`) when `queued` or `0/1` units, determinate `%` only when `completed_units > 0` or `total_units > 1`. Zero fabricated `2%` or `68%`. |
| UX09-005 | P0 | Error states | Given any IPC, probe, preprocessing, training, export, or validation failure, an accessible error notice (`role="alert"`) explains the human cause and provides a concrete Retry / Remediation action without leaving a permanent spinner. |
| UX09-006 | P0 | Empty states | Given no active recording, no cohort records, or an empty table filter, the UI differentiates empty dataset vs no matching filter and displays a clear next action (`Import Recording`, `Open Batch EEG`, `Clear Filter`). |
| UX09-007 | P0 | Navigation consistency | Given route changes, top header displays semantic `<nav aria-label="Breadcrumb">`, working Back history (`Alt+ArrowLeft`), active route persistence, and clickable Active Job Pill when background work runs across screens. |
| UX09-008 | P0 | Click efficiency | High-friction transitions (Import -> Batch handoff, Batch -> Research, Models leaderboard row -> Results ONNX, Recent Workspaces 1-click reopen, Overview Recommended Next Step) are reduced without bypassing scientific review or security confirmations. |
| UX09-009 | P0 | Form validation | Tabular CSV mapping, modal forms (`Annotation`, `PSS Cutoff`, `Report Export`), statistical parameters (`Alpha`, `Window`, `Ref Mean`), and timeline dictionaries expose inline `aria-invalid` + `aria-describedby` errors and guard invalid submission. |
| UX09-010 | P0 | Duplicate-action prevention | Rapid double-clicking any async CTA (`Probe`, `Import`, `Generate Sample`, `Scan`, `Run Batch`, `Preprocess`, `Extract Features`, `Run EDA/Stats`, `Train Model`, `Export Report`, `Diagnostics`, `Backup DB`) dispatches at most ONE backend IPC call per execution via synchronous ref guards + disabled state. |
| UX09-011 | P0 | Responsive layouts | At `1280x720`, `1440x900`, `1920x1080`, and Windows `100% / 125% / 150%` scaling, `scrollWidth <= clientWidth` (zero unintended horizontal page overflow) and zero text/button clipping. |
| UX09-012 | P0 | Accessibility | WCAG 2.2 AA contrast (`#FFFFFF` on `#C63338` >= `5.3:1`; `#8E939E` on `#202229` >= `5.1:1`), keyboard-only navigation across nav/tabs/tables/heatmap/modals, focus trap & restoration in `ModalFrame`, and 0 critical/serious `axe-core` violations. |
| UX09-013 | P0 | Long-running jobs | Cancel waits for worker confirmation (`Canceling...` state, never clearing `activeJobId` early), handles `CANCELLED` cleanly with Retry, preserves prior valid results with clear badge, and keeps background jobs visible across route switches. |
| UX09-014 | P0 | Real data consistency | Restarting the Windows app reloads persisted SQLite recordings, processing outcomes, statistics runs, models, and recent workspaces accurately. |
| UX09-015 | P0 | Regression protection | All 71 Python scientific tests (`ruff` + `pytest`), 12+ Rust core tests, and all existing 9 `app.test.tsx` tests pass without altering scientific calculations. |
| UX09-016 | P1 | Tooltips | `InfoTooltip` explains scientific controls (QC gates, ICA, Welch PSD, Hjorth, FAA, LOSO, ECE, `NOT_ESTIMABLE`) via hover & keyboard focus (`Escape` dismissible). |
| UX09-017 | P1 | Toast notifications | Non-blocking deduplicated toast notifications (`ToastProvider`) confirm persisted saves/exports/copies without colliding with singular `role="status"` test queries. |
| UX09-018 | P1 | Motion design | Compositor-friendly `90-200 ms` transitions in `index.css` strictly disabled under `@media (prefers-reduced-motion: reduce)`. |
| UX09-019 | P1 | Table usability | `VirtualizedDataTable` supports search filter, sorting (`aria-sort`), row virtualization (`rows.length > 50`), keyboard row selection, and empty vs no-match distinction. |
| UX09-020 | P1 | Workflow shortcuts | Recent Research/Batch workspace reopen, Overview pipeline stepper click-through, and Overview Recommended Next Step CTA reduce navigation overhead. |
| UX09-021 | P1 | Visual hierarchy | Dark obsidian (`#0B0C0F` / `#17191E`) + crimson (`#C63338` / `#E5484D`) identity preserved in FigCraft `design/tokens.json` and `index.css` without AI-slop clutter. |
| UX09-022 | P1 | Chart interactions | `SignalWaveformSvg` channel hover highlight, `PsdChart` hover frequency readout, and `32x32` Correlation Heatmap cell focus/keyboard navigation + legend scale. |
| UX09-023 | P0 | Native desktop testing | Compiled Windows x64 `eeg-research-workstation.exe` verified offline via WebView2 CDP across real EDF/BDF/ZIP/RAR/MNE/SciPy/ML/ONNX/Export/Cancel/Restart flows + `axe-core`. |
| UX09-024 | P0 | Release verification | Version bumped to `0.5.0`, `CHANGELOG.md` updated, DevSecOps hygiene checks pass, committed to branch, merged via PR, CI verified, tagged `v0.5.0`, and remote release artifacts verified. |
| UX09-025 | P0 | No fake interactions | Every visible interactive button/control triggers a real handler, IPC command, or documented disabled-reason state. |
