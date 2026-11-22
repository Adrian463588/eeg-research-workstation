# Sprint 09 Atomic Task Breakdown

| Task ID | Gate | Deliverable / Files | Requirements | Verification |
|---|---|---|---|---|
| T9-001 | G0 | Author `specs/sprint-09-uiux/*` & schemas | UX09-001 | Files created & cross-referenced |
| T9-002 | G1 | Update `design/tokens.json`, `EEG-Research-Workstation.figcraft`, export & inspect 4 PNGs, update `docs/design/figcraft-audit.md` | UX09-021, UX09-012 | FigCraft inspect + `read_file` PNG visual QA |
| T9-003 | G2 | Rust `list_jobs` & `open_local_folder` + unit tests in `apps/desktop/src-tauri/src/lib.rs` | UX09-004, UX09-008 | `cargo test --workspace` |
| T9-004 | G2 | `index.css` tokens/transitions/reduced-motion + `types/eeg.ts` + `lib/ipc.ts` (`trackJobProgress` fix) | UX09-002, UX09-004, UX09-018 | `tsc --noEmit` + Vitest |
| T9-005 | G2 | `UiControls.tsx`, `ToastProvider.tsx`, `WorkstationPrimitives.tsx`, `WorkstationModals.tsx` | UX09-002, UX09-003, UX09-009, UX09-012, UX09-016, UX09-017, UX09-019 | `sprint09-uiux.test.tsx` + `axe-core` |
| T9-006 | G3 | `workspaceCache.ts` + `App.tsx` (bootLoading, breadcrumbs, Back, Active Job Pill, caches) | UX09-003, UX09-007, UX09-013, UX09-020 | `app.test.tsx` + `sprint09-uiux.test.tsx` |
| T9-007 | G3 | Harden `ImportOverviewScreens.tsx` & `BatchScreen.tsx` (DnD, handoff, checklist, filter/pagination, JobProgress) | UX09-001..010, UX09-019, UX09-020 | `app.test.tsx` + `sprint09-uiux.test.tsx` |
| T9-008 | G3 | Harden `SignalPreprocessScreens.tsx` & `FeatureDatasetScreens.tsx` (cache, cancel wait, sort/search, tooltips, Open Folder) | UX09-002..013, UX09-016, UX09-022 | `app.test.tsx` + `sprint09-uiux.test.tsx` |
| T9-009 | G3 | Harden `StatisticsEdaScreen.tsx`, `ResearchWorkbenchScreen.tsx`, `TimelineWorkbench.tsx`, `ModelsResultsSettingsScreens.tsx` | UX09-002..022, UX09-025 | `app.test.tsx` + `sprint09-uiux.test.tsx` |
| T9-010 | G4 | Install `axe-core` & `@playwright/test`; run RTL + `axe-core` + Playwright CLI multi-viewport/scaling/reduced-motion tests | UX09-011, UX09-012, UX09-015, UX09-018 | `npm test`, `npm run test:e2e` |
| T9-011 | G5 | Run Python Ruff/Pytest, Cargo test/Clippy, build Windows `.exe`, run real native WebView2 CDP E2E + restart + `axe-core` | UX09-014, UX09-015, UX09-023 | `data/qa-sprint09/native-proof.json` |
| T9-012 | G6 | Bump version `0.5.0`, `CHANGELOG.md`, `README.md`, `.github/workflows/release.yml`, Git hygiene, PR, CI, tag `v0.5.0`, verify release | UX09-024 | `gh pr checks`, `gh run`, `gh release view v0.5.0` |
