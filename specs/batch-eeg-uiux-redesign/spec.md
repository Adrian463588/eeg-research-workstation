# Specification — Batch EEG Import UI/UX Redesign

**Feature ID:** `batch-eeg-uiux-redesign`  
**Version Target:** `0.6.x` (non-breaking UI redesign over verified `v0.6.0` Rust/Python IPC)  
**Primary Users:** Psychology, Psychophysiology & EEG Researchers  
**Design System:** Obsidian `#0B0C0F` / Surface `#17191E` / Restrained Crimson CTA `#C63338`–`#E5484D` (`design/tokens.json`)

## 1. Problem Statement & Core Objectives
The existing `BatchScreen.tsx` stacks source selection, EDF/BDF disambiguation, folder-level study group assignment, 30+ vertically repeated multi-field participant cards (`~250px` each), output directory, epoch settings, Excel/CSV mapping, statistical test configuration, final approval, and completed results onto one scrolling page.

This redesign transforms Batch EEG Import into an uncluttered, nonintrusive **five-step guided workflow** that keeps all scientific and approval safeguards intact while dramatically cutting interaction cost and cognitive load:

1. **Step 1 — Select Research Source**: Local folder, EDF/BDF files, ZIP/RAR archives, or drag-and-drop -> single primary CTA **`Scan Recordings`**.
2. **Step 2 — Research Overview**: Structured 4-card summary (logical recordings & valid headers, EDF/BDF pairs, actual channels & total minutes, declared size / skipped companions / Excel workbooks) + collapsible folder inventory + missing/invalid header callout -> **`Review Recordings`**.
3. **Step 3 — Review Participants & Sources**: Compact editable table (`[Checkbox] | Participant | Source Folder | Recording | Source Format | Group | Visit | Status | Exclude`) with reviewed bulk EDF/BDF resolution, reviewed bulk group/visit assignment preserving individual manual overrides (`customSource`, `customMeta`), search, status filters, undo stack, and pagination (`25/page` + `Show all`).
4. **Step 4 — Processing Configuration**: Essential fields only (`Output folder` Required, `Cleaning preset` Optional + preset scientific limits, Processing Readiness strip) + collapsed progressive disclosure **`Advanced Settings`** (`Epoch duration`, `Epoch overlap`, `Verified condition mapping`, `Study test`).
5. **Step 5 — Review & Start**: Concise approved input summary + actionable blocker items (each linking directly to the exact step, table filter, or input field) + explicit **`Approve participant mappings, sources and processing settings`** gate -> single primary CTA **`Start Batch Processing`** (transitioning cleanly into live `JobProgress` & `COMPLETED` -> `Continue Research`).

## 2. Functional Requirements (`BR-001`..`BR-016`)

| ID | Priority | Requirement | Acceptance Criteria |
| --- | --- | --- | --- |
| **BR-001** | P0 | Five-step guided import flow | `BatchStepper` navigates Steps `1..5`, indicates `Complete` / `Needs review` / `Current` / `Locked`, never overlaps scrolled content. |
| **BR-002** | P0 | Unified source entry & auto-advance | Step 1 accepts folder, EDF/BDF, ZIP/RAR, drag-and-drop; `Scan Recordings` shows real scan skeleton and auto-advances to Step 2 when `groups.length > 0`. |
| **BR-003** | P0 | Structured Research Overview | Step 2 shows real header validation, EDF/BDF pair counts, channel count, total duration, skipped companions, workbooks, and folder counts in structured cards (no unreadable ID dump). |
| **BR-004** | P0 | Compact mapping table | Step 3 replaces repeating vertical forms with an accessible `<table>` displaying `Participant`, `Source Folder`, `Recording`, `Source Format`, `Group`, `Visit`, `Status`, and `Exclude`. |
| **BR-005** | P0 | Reviewed bulk EDF/BDF & override preservation | `Choose BDF/EDF for unresolved pairs` applies cleanly without overwriting rows marked `customSource: true` (unless explicitly confirmed via Overwrite); supports `Undo`. |
| **BR-006** | P0 | Reviewed bulk group/visit & zero inference | Never infers group/visit from folder names; applies to checked rows or selected folder while preserving `customMeta: true` exceptions unless Overwrite is checked. |
| **BR-007** | P0 | Row validation, search & pagination | Validates participant pseudonym (`^[a-z0-9][a-z0-9_-]{0,31}$`) and complete group+visit pairs inline; supports `All`, `Unresolved pairs`, `Included`, `Excluded`, `Issues`, search, and `25/page` pagination + `Show all`. |
| **BR-008** | P0 | Essential vs Advanced disclosure | Step 4 shows only Output Directory, Cleaning Preset (with numeric thresholds), and Readiness by default; `Advanced Settings` collapses epoch/overlap/condition mapping/study test. |
| **BR-009** | P0 | Actionable blocker navigation | Every unresolved requirement on Step 5 renders a direct fix action jumping to the exact Step, applying the relevant filter (`unresolved`/`issues`), and focusing the target field. |
| **BR-010** | P0 | Approval gate & single primary CTA | `Start Batch Processing` remains disabled with explicit `disabledReason` until `blockers.length === 0`; prevents duplicate submission (`inFlightRef`). |
| **BR-011** | P0 | Complete micro-interaction state matrix | Buttons, inputs, selects, checkboxes, stepper tabs, table rows, tooltips, progress bars, skeletons, and toasts implement `default -> hover -> focus-visible -> pressed -> loading -> disabled -> success/error`. |
| **BR-012** | P0 | Honest async & skeleton states | Uses `TableSkeleton` / card skeletons while scanning/measuring and `JobProgress` (indeterminate when `progressPct === null`) with working `Cancel` / `Retry` for backend jobs. |
| **BR-013** | P0 | Nonintrusive contextual guidance | Dismissible inline contextual callouts & `?` tooltips explain EDF/BDF pairs, Study Group, Visit, Output folder, and blocked batches without modal tours. |
| **BR-014** | P0 | Responsive Windows layout & WCAG 2.2 AA | Zero horizontal overflow at `1280×720`, `1440×900`, `1920×1080` and `100%/125%/150%` scaling; `0` critical/serious `axe-core` violations; keyboard-navigable. |
| **BR-015** | P0 | Existing Sprint 10 continuity & scientific parity | Preserves `COMPLETED` -> `Inspect skipped/failed` -> `find_linked_research_workspaces` -> `Continue Research`, `DockableTaskChecklist`, `AnchoredSpotlightPopover`, and zero changes to Python/Rust algorithms. |
| **BR-016** | P0 | Usability cost reduction | Measures baseline (`v0.6.0` pre-redesign) vs redesigned clicks, depth, edits, backtracking, invalid submissions, and completion time. |

## 3. State Matrix
`IDLE` -> `SCANNING` (scan inventory) -> `VALIDATING` (measuring headers / overview) -> `REVIEW_REQUIRED` (unresolved pairs / invalid rows / missing output / approval unchecked) -> `READY` -> `QUEUED` -> `RUNNING` -> `COMPLETED` / `COMPLETED_WITH_ERRORS` / `FAILED` / `CANCELLED`.
