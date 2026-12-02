# Tasks: Sprint 15 — EEG AI Research Assistant & Competition Readiness

**Input**: `spec.md`, `plan.md` | **Method**: RED-GREEN-KEEP TDD + Spec Kit + OpenSpec + FigCraft

## Phase 1: WP1 Baseline & SDD Setup (Complete / Gate)
- [x] T001 Capture observed baseline tests, toolchain, Ollama runtime, and real EEG inventory in `revisions/Sprint_15/BASELINE.md`.
- [x] T002 Create unified `specs/sprint-15-ai-research-assistant/*`, `openspec/specs/14-sprint-15-ai-research-assistant.md`, and `.specify/feature.json`.
- [ ] T003 Author Sprint 15 screens in `design/EEG-Research-Workstation.figcraft`, export PNGs to `design/exports/`, and inspect visually.

## Phase 2: WP2 Production UI Cleanup, Navigation & Responsive Hardening (EP-01, EP-02)
- [ ] T004 [RED] Write/update frontend tests verifying zero synthetic UI controls, clean sidebar labels, removed header IPC/jargon strings, and `1024x768` compatibility.
- [ ] T005 [GREEN] Gate synthetic Tauri commands (`apps/desktop/src-tauri/src/lib.rs`) to `#[cfg(test)]` and remove synthetic callers/UI in `FeatureDatasetScreens.tsx`, `ModelsResultsSettingsScreens.tsx`, `ipc.ts`, `types/eeg.ts`.
- [ ] T006 [GREEN] Update `NAV_ITEMS` (`fixtures.ts`), `App.tsx`, `Help & Manual` sidebar entry, jargon cleanup across screens & `onboarding.ts`, and `tauri.conf.json` (`minWidth: 1024`, `minHeight: 680`).

## Phase 3: WP3 Flexible `Datasets & Labels` & Verified Scientific Pipeline (EP-03, EP-04)
- [ ] T007 [RED] Write Pytest + Vitest tests for CSV/Excel external label import (matched/unmatched/duplicates/missing audit + `label_audit.csv`), configurable binary/multiclass/regression targets, batch+single dataset snapshots, and SciPy reference fidelity (`A1`, `POST KONTROL`).
- [ ] T008 [GREEN] Implement `SPRINT15_SQL` (`dataset_label_imports`, `participant_targets`, `ai_sessions`, `ai_messages`) in `crates/core/src/storage.rs` + Rust IPC commands.
- [ ] T009 [GREEN] Implement `python/eeg_worker/labels_import.py`, upgrade `dataset.py` & `cli.py`, fix `research_store.py:183` ruff E731, and redesign `DatasetsLabelsScreen` in `FeatureDatasetScreens.tsx`.

## Phase 4: WP4 Leakage-Free ML/DL Training & Real `Model Results` (EP-05, EP-06)
- [ ] T010 [RED] Write Pytest + Vitest tests for train-only imputer/scaler `Pipeline`, regression estimators (`Ridge`, `SVR`, `RF`), full classification metrics (`Accuracy`, `Balanced Acc`, `Precision`, `Recall`, `F1`, `ROC-AUC`, `Brier`, `ECE`, `C x C` matrix, participant-level aggregation), `CleanEEGNet` early-stopping validation curve, and dishonest-prerequisite blocking.
- [ ] T011 [GREEN] Upgrade `trainer.py`, `onnx_export.py`, `infer.py` + `ModelsWorkbenchScreen` (`Model Training`) & `ResultsOnnxScreen` (`Model Results`) including metrics/predictions export.

## Phase 5: WP5 Ollama Local + Opt-in Cloud Runtime (EP-07, EP-08)
- [ ] T012 [RED] Write Pytest + Rust unit tests mocking Ollama HTTP (`/api/version`, `/api/tags`, `/api/ps`, `/api/show`, `/api/pull`, `/api/chat`), `:cloud` classification, RTX 2060 VRAM hardware recommendations, DPAPI secret roundtrip, zero silent fallback, and cloud malformed-JSON rejection.
- [ ] T013 [GREEN] Implement `python/eeg_worker/secrets.py`, `ollama_service.py`, Rust `apps/desktop/src-tauri/src/ai.rs`, and `SettingsScreen` AI Engine configuration panel + installer/pull/start modals.

## Phase 6: WP6 Read-Only Evidence Adapter & `AI Research Assistant` (EP-09, EP-10)
- [ ] T014 [RED] Write Pytest + Vitest tests for `EvidenceAdapter` (`EV-*` immutable refs, missing=`unavailable`, stale revision invalidation, untrusted note prompt-injection guard, post-generation numeric/reference validator, 1-retry repair) and `AssistantScreen` streaming/Stop/Retry/NewChat/Delete/Export + QEEG/EDA `Interpret results`.
- [ ] T015 [GREEN] Implement `python/eeg_worker/evidence_adapter.py`, `ai_assistant.py`, `AssistantScreen.tsx`, and 1-click `Interpret results` hooks in `QeegScreen`, `StatisticsEdaScreen`, `FeatureExplorerScreen`, `ModelsResultsScreen`.

## Phase 7: WP7 Real Evaluation, WCAG/E2E & Competition Release Package (EP-11 optional, EP-12)
- [ ] T016 Execute 20-question AI evaluation suite on real `POST KONTROL` QEEG/EDA/ML outputs with live local Ollama; record `revisions/Sprint_15/AI_EVALUATION.md` & `SCIENTIFIC_VALIDATION.md`.
- [ ] T017 Decide P1 exploratory anomaly detection (only if P0 all pass); run Playwright + `axe-core` across `1024x768`, `1280x720`, `1440x900`, `1920x1080` at `100%/125%/150%` scaling; attempt native Tauri WebDriver or document exact blocker (`tauri-driver`/`msedgedriver`).
- [ ] T018 Build native Windows release in `target/31_<date>_v0.9.0_sprint15/`, author `revisions/Sprint_15/{REQUIREMENTS_TRACEABILITY.md,UI_REVIEW.md,UAT.md,RELEASE_REPORT.md,DEMO_SCRIPT.md}`, update `CHANGELOG.md`/`README.md`, and run final verification across all 5 suites cleanly.
