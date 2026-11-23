# Architecture & Implementation Plan — Batch EEG Import Redesign

## 1. Component Architecture (SOLID / DRY / KISS)

| File | Responsibility |
| --- | --- |
| `apps/desktop/src/components/batch/batchTypes.ts` | Pure state types (`ReviewRow`, `BatchReview`, `StudyOverview`, `BatchResult`, `BatchWizardStep`, `BatchBlocker`), row status evaluators, blocker computer (`computeBatchBlockers`), and immutable override-preserving bulk helpers (`applyBulkFormat`, `applyBulkGroupVisit`). |
| `apps/desktop/src/components/batch/BatchStepper.tsx` | Sticky horizontal 5-step progress indicator (`aria-current="step"`, keyboard arrow navigation, dynamic step badges `Complete` / `Needs review` / `Locked`). |
| `apps/desktop/src/components/batch/BatchStepPanels.tsx` | Cleanly separated step views (`BatchSourceStep`, `BatchOverviewStep`, `BatchMappingTableStep`, `BatchConfigStep`, `BatchReviewStartStep`) plus the `BatchCompletedPanel` preserving Sprint 10 `Continue Research` & skipped/failed filtering. |
| `apps/desktop/src/screens/BatchScreen.tsx` | Orchestrator holding wizard state (`activeStep`, `advancedOpen`, `undoStack`, `selectedIds`, `focusTarget`), job tracking (`run`, `measureStudy`, `scan`), `find_linked_research_workspaces` continuity lookup, and `onStateChange` Sprint 10 onboarding bridge. |
| `apps/desktop/src/lib/onboarding.ts` | Align copy of `batch-step-2-run` with `Start Batch Processing` while keeping target anchors (`batch-choose-bdf`, `batch-run-approved`, `batch-continue-research`) identical. |

## 2. Design Token Adherence (`design/tokens.json`)
- **Surfaces:** `#0B0C0F` canvas, `#111216` subtle wells/table headers, `#17191E` cards, `#202229` inputs/secondary buttons, `#272A34` hover.
- **Accents & Status:** `#C63338` / `#D63E43` / `#A8292E` primary CTA; `#F25F63` `2px` focus ring; `#45B692` success, `#E0AF5A` review/warning, `#F36C70` error.
- **Spacing & Typography:** `4px` scale, `min-h-11` (`44px`) primary interactive targets, `.tnum` tabular numerals on counts/durations, `--motion-hover` (`120ms`) / `--motion-press` (`90ms`), `prefers-reduced-motion` compliant.

## 3. Data Flow & Unchanged Scientific Boundaries
`React (BatchScreen + BatchStepPanels)` -> `Tauri IPC (scan_batch_sources, start_research_job, start_batch_job, cancel_job, pick_batch_paths, open_batch_result, find_linked_research_workspaces)` -> `Rust JobManager` -> `Python/MNE Worker`. Zero edits to Python/Rust signal processing or SQLite schemas.

## 4. State Preservation & Override Mechanics
- Every manual change to `row.selected` marks `customSource: true`; every manual change to `row.study_group` or `row.visit` marks `customMeta: true`.
- Before bulk mutations (`applyBulkFormat`, `applyBulkGroupVisit`, or group exclude), current `review.groups` snapshot pushes onto `undoStack` (capped at 10 steps).
- `step` switches preserve scroll position per table/page and never wipe `review`, `study`, `output`, `preset`, or custom rows.
