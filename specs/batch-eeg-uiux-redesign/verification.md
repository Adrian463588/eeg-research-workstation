# Verification & Traceability Matrix — Batch EEG Import UI/UX Redesign

> Updated strictly after executing each gate. All checks re-run cleanly after final edits.

| Requirement | Component / File | Verified UI State | Test / Command | Status |
| --- | --- | --- | --- | --- |
| `BR-001`..`BR-016` Spec Kit | `specs/batch-eeg-uiux-redesign/*` | All 8 SDD artifacts complete and updated with post-run evidence | File inspection | **PASS** |
| FigCraft Design-First | `design/EEG-Research-Workstation.figcraft`, `design/exports/batch-redesign-step*.png` | 5 auto-layout frames (`1939`, `1963`, `1982`, `1994`, `2003`) exported & inspected | `figcraft` MCP + `read_file` | **PASS** |
| Compact Mapping Table & Override Guards | `batchTypes.ts`, `BatchStepPanels.tsx`, `BatchScreen.tsx` | 8-column `<table>`, `25/page` + `Show all`, search/filter, `Custom` override preservation, `Undo` | `npm --prefix apps/desktop test` (`batch-redesign.test.tsx` 4/4) | **PASS** |
| 5-Step Flow, Blockers & Micro-Interactions | `BatchStepper.tsx`, `BatchStepPanels.tsx`, `BatchScreen.tsx` | Step locking, Overview skeletons, blocker jump links + focus, duplicate-submit guard, Cancel/Retry | `npm --prefix apps/desktop test` (`batch-redesign.test.tsx` + `app.test.tsx` 9/9) | **PASS** |
| TypeScript & Production Build | `apps/desktop/src/**` | Zero type errors; clean Vite bundle (`dist/assets/*`) | `npm --prefix apps/desktop run typecheck` + `build` | **PASS** |
| Accessibility & Responsive Desktop | All Batch components + `OnboardingPrimitives.tsx` | Keyboard nav, `1280×720`/`1440×900`/`1920×1080`, `125%`/`150%`, Chromium `axe-core` WCAG 2.2 AA (`color-contrast` enabled) -> `0` critical/serious | `npm --prefix apps/desktop run test:e2e` (`14/14` passed) | **PASS** |
| Existing Sprint 09/10 Continuity | `app.test.tsx`, `sprint09-uiux.test.tsx`, `sprint10-onboarding.test.tsx`, `sprint10-onboarding.spec.ts` | `Continue Research`, `DockableTaskChecklist`, `AnchoredSpotlightPopover`, `HELP_TOPICS.batch` | `npm --prefix apps/desktop test` (`29/29`) + `test:e2e` (`14/14`) | **PASS** |
| Visual Inspection (`after-batch-step1..5.png`) | `design/exports/after-batch-step1..5.png` | Steps 1–5 inspected; `Visit` `<select>` clipping fixed (`w-32 min-w-[124px]`) & re-verified on `after-batch-step3.png` | `read_file` PNG inspection | **PASS** |
| Rust & Python Regression | `crates/core`, `python/eeg_worker/*` | Zero scientific/schema changes | `cargo test --workspace --locked` (`15/15`), `ruff check` (clean), `pytest tests/` (`77/77`) | **PASS** |
| Windows Desktop Real `POST KONTROL` Check | `target/release/eeg-research-workstation.exe` | Read-only scan (`30 / 30 valid`, `32 ch`, `327.4 min`, `24 companion`, `1 nested archive`) -> Step 3 `25` rows/page -> EDF override preservation -> `Undo` -> Step 4 collapsed Advanced -> Step 5 blocker jump; `0` console/page errors, `0` horizontal overflow | Native Windows WebView2 (`Edg/157.0.4341.60`) CDP | **PASS** |
