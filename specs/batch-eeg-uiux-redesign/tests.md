# Test Plan — Batch EEG Import UI/UX Redesign

Maps all 16 prompt test categories (`§12`) to deterministic executable suites:

| Scenario | Test File / Suite | Key Assertions |
| --- | --- | --- |
| **1. Source selection & scanning** | `batch-redesign.test.tsx`, `batch-redesign.spec.ts` | Empty browse guard, Enter submit, scanning skeleton (`Reading source inventory...`), auto-advance to Step 2 on valid scan, error recovery when 0 recordings found. |
| **2. Research Overview loading** | `batch-redesign.test.tsx` | Displays structured cards (`Valid Headers`, `EDF/BDF Pairs`, `Channels & Duration`, `Files & Workbooks`), collapsible folder summary, missing/invalid header list, skeleton + `JobProgress` while measuring. |
| **3. EDF/BDF bulk review** | `batch-redesign.test.tsx`, `app.test.tsx` | Contextual ambiguity notice shown only while `unresolvedCount > 0`; 1-click `Choose BDF/EDF for unresolved pairs` updates rows; `Undo` restores previous selection. |
| **4. Individual source overrides** | `batch-redesign.test.tsx` | Manually selecting `.EDF` on one row flags `Custom`; subsequent `Choose BDF` skips that overridden row unless `Overwrite manual edits` is explicitly checked. |
| **5. Participant table search/filter/edit** | `batch-redesign.test.tsx`, `batch-redesign.spec.ts` | Filters (`All`, `Unresolved pairs`, `Included`, `Excluded`, `Issues`), search across folder/stem/participant, `25/page` pagination + `Show all`, inline invalid pseudonym feedback. |
| **6. Bulk group/visit mapping** | `batch-redesign.test.tsx` | Assigns reviewed Group + Visit to checked rows or selected folder; preserves `customMeta` exception rows; incomplete pair shows inline error; zero automatic inference from folder names. |
| **7. Required vs optional inputs** | `batch-redesign.test.tsx` | `Required`, `Optional`, `Review Required` badges visible; single-group batches proceed cleanly with blank Group/Visit/Condition mapping. |
| **8. Processing configuration** | `batch-redesign.test.tsx` | Essential Step 4 hides epoch/overlap/CSV/test behind `Advanced Settings`; preset thresholds (`500 µV` vs `250 µV`) displayed; toggling `Advanced Settings` reveals and persists bounds validation. |
| **9. Disabled-button explanations** | `batch-redesign.test.tsx` | `Start Batch Processing` disabled with `disabledReason` and Step 5 blocker list; clicking a blocker CTA (`Choose output folder` / `Resolve ...`) navigates straight to the target step/filter/field. |
| **10. Final approval** | `batch-redesign.test.tsx`, `app.test.tsx` | Summary counts match reviewed table; approval checkbox unlocks `Start Batch Processing`. |
| **11. Hover/focus/pressed/loading states** | `batch-redesign.test.tsx`, `sprint09-uiux.test.tsx` | `ActionButton` exposes `disabled`, `aria-busy`, spinner (`Loader2`), tooltip Escape/blur, toast confirmation only after backend completion. |
| **12. Keyboard-only navigation** | `batch-redesign.test.tsx`, `batch-redesign.spec.ts` | Tab/Shift+Tab, ArrowLeft/Right across `BatchStepper`, Space/Enter toggles & checkboxes without focus traps; `axe-core` `0` critical/serious violations. |
| **13. Responsive layouts & DPI scaling** | `batch-redesign.spec.ts` | `1280×720`, `1440×900`, `1920×1080`, `125%` (`deviceScaleFactor: 1.25`), `150%` (`1.5`): zero horizontal overflow, sticky stepper never covers content, table scrolls horizontally inside container if needed. |
| **14. Empty, error, invalid & partial data** | `batch-redesign.test.tsx` | Scan error recovery, batch job failure `Retry Batch`, cancel mid-run recovery, `COMPLETED` with `SKIPPED`/`FAILED` -> `Inspect N skipped/failed`. |
| **15. No duplicate submissions** | `batch-redesign.test.tsx` | Double-clicking `Scan Recordings` or `Start Batch Processing` triggers IPC strictly once (`inFlightRef`). |
| **16. Backend integration & scientific parity** | `cargo test --workspace --locked`, `pytest`, Native WebView2 CDP | All Rust (15) and Python (71) tests pass unchanged; real `POST KONTROL` folder scans cleanly into Step 2 & Step 3 in compiled `.exe`. |
