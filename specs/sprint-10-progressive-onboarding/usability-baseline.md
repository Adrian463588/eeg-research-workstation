# Sprint 10 Usability Baseline & Post-Fix Target Metrics

> Baseline measured on `v0.5.0` from actual UI journeys and user-submitted `POST KONTROL` screenshots; post-fix measurements will be recorded in Gate G5 after native WebView2 verification.

| Task | Baseline (v0.5.0) Clicks | Baseline Manual Inputs | Baseline Backtracking / Errors | Target (v0.6.0) Clicks | Target Manual Inputs | Elimination / Simplification Strategy |
|---|---|---|---|---|---|---|
| **U1. First-run single or batch entry (`EmptyState`)** | 2–3 clicks (no goal/help context) | 0 | Trial-and-error between `01 Import` vs `Batch EEG` | 1–2 clicks | 0 | Goal selector + upgraded `EmptyState` (`Import EEG Recording`, `Import Research Batch`, `Offline Help`). |
| **U2. Batch source setup (`POST KONTROL` EDF/BDF + optional fields)** | 5+ clicks + trial-and-error on `Study group/Visit` & disabled `Run` | 1–3 | Checking `Approve` early before resolving pairs; confusion on `Verified condition mapping` | 4 clicks | 0–1 (folder browse only) | `Required`/`Optional` badges + explicit EDF/BDF 1-click explanation + Excel `Time Frame` clarification. |
| **U3. Find skipped / failed recordings after `COMPLETED`** | 2–3 clicks (manual filter pill hunt + scroll) | 0–1 (search typing) | Unnoticed skipped participants (`3 skipped`) | 1 click (`Inspect 3 skipped`) | 0 | Direct callout button sets `SKIPPED`/`FAILED` filter and focuses list. |
| **U4. `Batch COMPLETED -> Continue Research` (no workspace yet)** | 5+ clicks + manual `Research destination` path browsing | 1–2 paths | Re-entering paths or hesitating over blank `Existing` vs `Create` fields | **2 clicks** (`Continue Research` -> `Create Research Workspace`) | **0 typed paths** (`default_destination` pre-filled) | Preserve `batch_path` + auto-suggest sibling `../Research` folder. |
| **U5. `Batch COMPLETED / Recent Study -> Reopen Existing Research Workspace`** | 4–6 clicks + browsing `research-*` folder manually + risk of creating duplicate workspace | 1–2 paths | **Observed in user screenshots:** user stopped at `Overview` unsure whether workspace was open or needed `Create`/`Open` | **1 click** (`Continue Research` auto-reopens linked valid workspace!) | **0 paths** | Rust `find_linked_research_workspaces` verifies SHA-256 & reopens single valid match automatically. |
| **U6. Navigate Batch -> QC Review -> EDA/Statistics -> Export** | 5–6 clicks (manual tab hunting; stuck if `QC Review` unapproved) | 2 (`Reviewer` + `Reason`) | Clicking `Statistics` / `Export` and seeing generic disabled state | Conditional 1-click banner (`Review QC` -> `Explore Features` / `Run Statistics`) | 2 (scientifically preserved QC sign-off) | Conditional next-step CTA + prerequisite reason directly inside tabs & checklist. |
| **U7. Access documentation / troubleshoot offline** | Unavailable offline (external README only) | N/A | Required external chat guidance | **1–2 clicks** (`Help & Manual` or `F1` -> `Open PDF User Manual`) | 0 | Offline Help Hub + bundled verified PDF manual. |

---

## Measured Post-Fix Verification (v0.6.0)

| Check / Environment | Measured Result | Evidence |
|---|---|---|
| **U1 First-run EmptyState & Goal Selector** | **1 click** (`Process a Single EEG Recording` -> `01 Import` or `Process Multiple Participants` -> `Batch EEG`), `0` manual inputs; `Maybe Later` dismisses cleanly | Vitest `sprint10-onboarding.test.tsx` (#1 & #11), Playwright `sprint10-onboarding.spec.ts` |
| **U2–U5 Real `POST KONTROL` Batch -> Research Continuity (`find_linked_research_workspaces`)** | **1 click (`Continue Research`)** auto-discovers `research-f9943e713b2c` (`VALID`, `batch_hash_match: true`, `0` typed paths) against real `POST KONTROL\Output\batch-20261122T025022Z-40680838` | Native Windows WebView2 CDP E2E (`target/release/eeg-research-workstation.exe`, `bootMs = 11 ms`, `0` console errors) |
| **U3–U5 Skipped filter, Multi-workspace & Recovery (`MISSING/STALE/CORRUPT`)** | `Inspect 3 skipped recordings` = **1 click**; Multi-workspace chooser & `Locate Existing Workspace` unlocked (`browse()` bug fixed & verified) | Vitest `sprint10-onboarding.test.tsx` (#3–#8), Playwright `sprint10-onboarding.spec.ts` |
| **U7 Offline Help Hub (`F1`) & Bundled PDF Manual** | `Help & Manual` / `F1` = **1 action** -> `Offline Help Center` + verified PDF (`1,270,662` bytes, SHA-256 `96650F97B49C44B2A38574049A63FFF24A39671D9749584DFE0931D838B13EAA`) | Native WebView2 CDP E2E (`get_user_manual_info`) & PdfCraft MCP (15/15 pages inspected) |
| **WCAG 2.2 AA & Layout Responsive Bounds (`1280x720`, `1440x900`, `1920x1080`)** | **0 horizontal overflow**, Spotlight strictly within viewport bounds, `0` critical/serious `axe-core` violations (with color-contrast enabled) | Playwright `sprint10-onboarding.spec.ts` (4 tests) + `sprint09-uiux.spec.ts` (3 tests) |
