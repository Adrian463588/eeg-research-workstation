# Changelog

All notable changes to the offline **EEG Research Workstation** Windows desktop application are documented here.

## [0.5.0] - 2026-11-22

### Sprint 09 — UI/UX Hardening, Micro-Interactions, Accessibility & End-to-End Verification

- **Design System & FigCraft Assets**: Updated `design/tokens.json` and `design/EEG-Research-Workstation.figcraft` (41 design variables, `S09` state matrices, async skeleton states, and `1280x720` / `1440x900` desktop frames) preserving the obsidian `#0B0C0F` / crimson `#C63338`–`#E5484D` identity with accessible contrast ratios (`>= 4.8:1`).
- **Rust IPC Additions (`apps/desktop/src-tauri/src/lib.rs`)**: Added `list_jobs` and validated `open_local_folder` / `resolve_local_folder_target` commands so saved offline artifacts can be opened in Windows Explorer safely without accepting unsafe paths or protocols.
- **Truthful Async & Loading UX (`lib/ipc.ts`, `UiControls.tsx`, `WorkstationPrimitives.tsx`, all screens)**:
  - Unified backend status model (`IDLE / QUEUED / RUNNING / COMPLETED / FAILED / CANCELLED / REVIEW_REQUIRED`), indeterminate bars when `QUEUED` or `0/1` (eliminating fabricated `2%` progress), worker-confirmed `Canceling…` disabled states, and inline `Retry` recovery actions.
  - Added synchronous `inFlightRef` duplicate-submission guards across probe/import, preprocessing, feature extraction, statistics/ANOVA, batch runs, synthetic benchmarks, dataset snapshots, ML training, and ONNX inference/report export.
  - Added `OverviewSkeleton`, `TableSkeleton`, and `ChartSkeleton` with `role="status"` and reduced-motion support.
- **Micro-Interactions, Navigation & Session Efficiency (`App.tsx`, `ToastProvider.tsx`, `workspaceCache.ts`)**:
  - Added `<nav aria-label="Breadcrumb">`, `Back` button + `Alt+ArrowLeft` keyboard shortcut, header Active Job Pill click-to-jump, deduplicated accessible toast feedback (`ToastProvider`), drag-and-drop file/folder import (`tauri://drag-drop` + HTML5), recent Batch/Research workspace history, contextual `Batch` and `Results` transitions, and session-scoped `psdCache` / `statsCache` + `localStorage` route restoration.
- **Accessibility & Performance**:
  - Added `ModalFrame` focus trapping, `Escape` closing, trigger focus restoration, prop resynchronization, and `aria-invalid` / `aria-describedby` inline validation.
  - Fixed WCAG 2.2 AA violations identified by automated `axe-core` checks (`aria-prohibited-attr`, WCAG 2.5.3 `label-content-name-mismatch` on channel toggle buttons, and disabled Back/secondary button span contrast).
  - Virtualized large tables (`VirtualizedDataTable`) with sorting (`aria-sort`), empty-vs-no-match differentiation, keyboard row activation, memoized `SignalWaveformSvg` / `CorrelationHeatmapGrid`, and `@media (prefers-reduced-motion: reduce)`.
- **Scientific Preservation**: Zero modifications to scientific DSP, preprocessing, EDA, statistics, LOSO splitting, ML training, or ONNX parity math (`python/eeg_worker/*.py`); all 71 Pytest tests pass unchanged.

## [0.4.0] - 2026-11-21

- Integrated Sprint 08 reviewed EEG32 timeline alignment, experimental statistical designs (`one_sample_t`, `welch_t`, `paired_t`, `one_way_anova`, `welch_anova`, `rm_anova`), and reusable ONNX research workflows.

## [0.3.0] - 2026-11-20

- Added Sprint 06 Batch EEG multi-participant ingestion (`EDF/BDF/ZIP/RAR`), disambiguation review, Excel timestamp linking, and Sprint 07 post-acquisition Research Workbench.

## [0.2.0] - 2026-11-19

- Added Sprint 04–05 single-stroke EEG Signal Explorer, MNE Auto-Cleaning backend, Welch PSD / Parquet features, 32-channel EDA & correlation matrix with pseudoreplication guards, and LOSO / EEGNet / ONNX parity verification.

## [0.1.0] - 2026-11-18

- Initial Windows 11 x64 offline Tauri v2 + Rust + Python MNE workstation foundation.
