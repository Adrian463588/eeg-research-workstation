# Sprint 09 Acceptance Test Matrix

| Test ID | Layer | Description | Covered Requirements |
|---|---|---|---|
| ST9-01 | Rust Unit (`cargo test`) | `open_local_folder` path canonicalization, file->parent resolution, UNC & traversal rejection | UX09-008, UX09-025 |
| ST9-02 | Vitest + RTL (`app.test.tsx`) | All 9 existing Sprint 04–08 frontend integration & anti-dummy tests pass unaltered | UX09-015 |
| ST9-03 | Vitest + RTL (`sprint09-uiux.test.tsx`) | Duplicate-click race prevention across Preprocessing, Features, Statistics, Datasets, Models, Results Export, Settings, Batch, Research | UX09-002, UX09-010 |
| ST9-04 | Vitest + RTL (`sprint09-uiux.test.tsx`) | Truthful `QUEUED` indeterminate (no `2%`), `RUNNING` %, `CANCELING` waits for worker confirmation -> `CANCELLED` + Retry, `FAILED` + Retry | UX09-004, UX09-005, UX09-013 |
| ST9-05 | Vitest + RTL (`sprint09-uiux.test.tsx`) | Tauri `bootLoading` renders `OverviewSkeleton` instead of flashing `EmptyState`; boot error renders recovery UI | UX09-003, UX09-005 |
| ST9-06 | Vitest + RTL (`sprint09-uiux.test.tsx`) | Tab-switch cache preserves Statistics & Feature PSD without redundant IPC; Breadcrumb + Back button + Active Job Pill work | UX09-007, UX09-013 |
| ST9-07 | Vitest + RTL (`sprint09-uiux.test.tsx`) | `ModalFrame` focus trap, focus restoration, Escape close, prop resync on reopen, inline validation errors | UX09-009, UX09-012 |
| ST9-08 | Vitest + RTL (`sprint09-uiux.test.tsx`) | `VirtualizedDataTable` bounded DOM for 200 rows, column sort, empty vs no-match states, keyboard row selection | UX09-006, UX09-019 |
| ST9-09 | Vitest + `axe-core` | Automated WCAG 2.2 AA audit on rendered screens (0 critical/serious violations) | UX09-012 |
| ST9-10 | Playwright CLI (`e2e/sprint09-uiux.spec.ts`) | Real Chromium layout/overflow check (`1280x720`, `1440x900`, `1920x1080`, `100%/125%/150%` DPR), real computed `color-contrast` via `axe-core`, keyboard-only navigation, reduced motion, click latency | UX09-011, UX09-012, UX09-018 |
| ST9-11 | Python (`ruff` + `pytest`) | Full 71-test scientific & security hygiene suite passes unchanged | UX09-015 |
| ST9-12 | Windows Native Tauri E2E (`data/qa-sprint09/`) | Compiled `.exe` with offline WebView2 CDP: EDF import, Signal Explorer, Preprocessing cancel+retry, Features, 32ch EDA & `NOT_ESTIMABLE` + CSV/XLSX/PDF/HTML export, Batch scan (73 headers / RAR), Datasets/ML/ONNX/Export, Settings backup, live `axe-core`, responsive screenshots, restart recovery | UX09-014, UX09-023 |
