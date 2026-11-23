# Usability Baseline & Post-Redesign Measurements — Batch EEG Import

## Task Benchmark: `POST KONTROL` Multi-Participant Batch (`30 acquisitions · 30 EDF/BDF pairs · 0 custom group/visit`)

| Metric | Baseline (`v0.6.0` Long Form) | Post-Redesign (`Batch Wizard 5 Steps`) | Delta | Method / Evidence |
| --- | --- | --- | --- | --- |
| **Core clicks to `Start Batch Processing` (after selecting source & output)** | **12–16 clicks** (scan + scroll + BDF + excludes + scroll + output + checkbox + run + misclicks) | **8 deterministic clicks** (`Scan Recordings` → `Review Recordings` → `Choose BDF` → `Continue to Configuration` → `Choose output folder` → `Review & Start` → `Approve` → `Start Batch Processing`) | **-33% to -50% fewer clicks** | Verified in `batch-redesign.spec.ts` & `verify_live.mjs` |
| **Step 3 page scroll height (`30` paired rows)** | **~6,200 px** single-page stacked cards | **2,267 px** at `1440×900` (`25/page` paginated table) | **-3,933 px (-63% vertical height)** | Measured in Chromium `batch-redesign.spec.ts` (`step3ScrollHeight: 2267`) |
| **Manual field edits required (default cohort)** | **2+** (hesitation over `Study group` / `Visit` / `Epoch` / `Verified condition mapping`) | **0 typed mapping rows** (Source path/picker + Output folder picker only; `Advanced Settings` collapsed) | **Zero optional-field hesitation** | Verified across Steps 1–5 (`POST KONTROL`) |
| **Blocker resolution navigation** | Non-actionable muted disabled `Run approved batch` button | Direct jump button per blocker (jumps to Step 3 `Unresolved`, Step 4 `#batch-output-folder`, or expands Step 4 `Advanced Settings`) | **1-click direct focus recovery** | Verified in `batch-redesign.test.tsx`, `batch-redesign.spec.ts`, & WebView2 CDP |
| **Task completion & manual override preservation** | Bulk EDF/BDF overwrote per-row edits without Undo | **100% preserved** (`Custom` badge + `Undo` stack up to 20 snapshots + opt-in overwrite checkbox) | **Zero accidental overrides** | Verified in `batch-redesign.test.tsx` & live WebView2 CDP (`rec-0001.EDF` preserved while `29` set to `BDF`) |
