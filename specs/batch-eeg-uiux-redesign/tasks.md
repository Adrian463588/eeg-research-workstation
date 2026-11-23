# Task Breakdown — Batch EEG Import UI/UX Redesign

| Task ID | Phase | Description | Mapped Req(s) | Status |
| --- | --- | --- | --- | --- |
| **T-01** | Audit/Spec | Author 8 Spec Kit artifacts under `specs/batch-eeg-uiux-redesign/` | BR-001..BR-016 | **DONE** |
| **T-02** | FigCraft | Design 5 auto-layout frames (`Batch Redesign / Step 1..5`) in `design/EEG-Research-Workstation.figcraft`, export PNGs, visually verify | BR-001..BR-014 | **DONE** |
| **T-03** | Code (Core) | Implement `apps/desktop/src/components/batch/batchTypes.ts` with override-safe bulk helpers & structured blocker generator | BR-005..BR-009 | **DONE** |
| **T-04** | Code (UI) | Implement `apps/desktop/src/components/batch/BatchStepper.tsx` (sticky accessible 5-step stepper, WCAG contrast `#C63338`) | BR-001, BR-014 | **DONE** |
| **T-05** | Code (UI) | Implement `apps/desktop/src/components/batch/BatchStepPanels.tsx` (Steps 1–5 + Compact Mapping Table + Advanced Disclosure + Completed Results) | BR-002..BR-015 | **DONE** |
| **T-06** | Code (Screen) | Refactor `apps/desktop/src/screens/BatchScreen.tsx`, update `apps/desktop/src/lib/onboarding.ts`, and harden `OnboardingPrimitives.tsx` Spotlight (`MutationObserver`, `1280×720` height measurement, `#F36C70` WCAG AA contrast) | BR-001..BR-015 | **DONE** |
| **T-07** | Test (Unit) | Update `app.test.tsx` / `sprint10-onboarding.test.tsx` + create `batch-redesign.test.tsx` covering Steps 1–5, overrides/Undo, blockers, Cancel/Retry & `axe-core` | BR-001..BR-015 | **DONE** |
| **T-08** | Test (E2E) | Update `sprint10-onboarding.spec.ts` / `capture-manual-screenshots.mjs` + create `batch-redesign.spec.ts` across viewports (`1280×720`, `1440×900`, `1920×1080`) & DPI scales (`125%`, `150%`) | BR-001..BR-016 | **DONE** |
| **T-09** | Regression | Run Rust `cargo test --workspace --locked` (`15/15`), Python `ruff` + `pytest` (`77/77`), `cargo tauri build --no-bundle`, & read-only Native WebView2 CDP on `POST KONTROL` | BR-014..BR-016 | **DONE** |
| **T-10** | Evidence | Populate `usability-baseline.md`, `visual-regression.md`, `verification.md`, visually inspect `design/exports/after-batch-step1..5.png` | BR-016 | **DONE** |
