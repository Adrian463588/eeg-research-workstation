# UX Problem & Micro-Interaction Audit

## 1. Ten Defects Audited from Pre-Redesign Screenshots (`v0.5.0` / `v0.6.0` Initial `BatchScreen`)

| # | Observed Problem in Attached Screenshots | Impact on Researchers | Redesign Resolution |
| --- | --- | --- | --- |
| **1** | Too many participant forms displayed vertically (30 stacked multi-line blocks, each ~160–220px tall). | Forces endless vertical scrolling (~6,000px) to inspect or check rows. | Replaced by compact `<table>` in Step 3 (`~44px` rows, `25/page` pagination). |
| **2** | Repeated `Participant`, `Recording source`, `Study group`, `Measurement visit`, `Exclude` fields per card. | Visual fatigue and repeated label scanning (150 fields on screen at once). | Shared single table header row with concise row cells & inline status badges. |
| **3** | Source selection sits far away above the stacked participant list without clear stage boundary. | Confusion over whether scan finished or whether configuration is ready. | Separated Step 1 (Source & Scan) -> Step 2 (Overview) -> Step 3 (Mapping Table). |
| **4** | `Choose BDF/EDF for unresolved pairs` lacks inline explanation of pair ambiguity and override safety. | Hesitation on 24-bit `.BDF` vs 16-bit `.EDF`; fear of losing manual overrides. | Added dismissible ambiguity callout, tooltip, Undo stack, and `Custom` override guard. |
| **5** | Research overview prints a dense plain-text string (`A1 · 1 | A12 · 1 | ...`) across 30 folders. | Hard to check missing folders, channels, duration, and Excel workbooks. | Replaced with 4 structured `.tnum` KPI cards + collapsible folder breakdown. |
| **6** | Output directory, epoching, Excel mapping, and Study test buried ~5,000px below the table. | Users lose context scrolling back and forth to fix blockers. | Dedicated Step 4 (`Configuration`) + Step 5 (`Review & Start`) with sticky Stepper. |
| **7** | Mandatory (`Output folder`) mixed with optional (`Study group`, `Condition mapping`, `Study test`, `Epoch`). | Researchers think empty optional fields caused `Run` to remain disabled. | Essential Step 4 shows only `Output folder`, `Cleaning preset`, and `Readiness`; Advanced settings collapsed. |
| **8** | Disabled `Run approved batch` bar says `"30 unresolved pairs · Select output"` without clickable fix links. | Forces manual hunting across 6,000px to locate unresolved rows or output field. | Every blocker on Step 5 renders an interactive fix button jumping straight to the target step/filter/control. |
| **9** | Inconsistent native `<button class={button}>` vs shared `ActionButton` states (missing spinner/reasons). | Unclear disabled reasons and inconsistent press/focus affordances. | Standardized on `ActionButton`, accessible table inputs, focus rings (`#F25F63`), and tooltips. |
| **10** | Scanning & Overview lack dedicated content-shaped skeleton states paired with job progress. | Sudden layout jumps when 30 acquisitions render after scan. | Dedicated Step 1 `TableSkeleton` + Step 2 Overview card skeletons & real `JobProgress`. |

## 2. Shared Component Micro-Interaction Matrix

| Component | Default | Hover | Focus-Visible | Pressed | Loading | Disabled | Success / Error |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ActionButton` | Token bg/border | `ws-btn` `#D63E43`/`#272A34` (`120ms`) | `2px solid #F25F63` (`2px` offset) | `scale(0.985)` (`90ms`), `#A8292E` | `Loader2` spinner + `aria-busy` | `disabledReason` tooltip + muted ink | Toast / `QCNotice` after IPC ack |
| `Input` / `Select` | `#202229` + `#434754` | Border highlight | `#F25F63` outline | N/A | Disabled during `busy` | `opacity-50 cursor-not-allowed` | `#F36C70` error ring + hint |
| `Checkbox` | Accent crimson / border | Cursor pointer + bg row | `#F25F63` outline | Immediate toggle | Disabled during `busy` | `cursor-not-allowed` | Clear checked state |
| `BatchStepper` (Tabs) | `#17191E` / `#30333C` | `#272A34` + `#62687A` | `#F25F63` outline | Scale feedback | `Complete` / `Needs review` badge | Locked before scan | `#45B692` check / `#E0AF5A` alert |
| `Table rows` | `#17191E` divide `#30333C` | `#1E2129` | Focus ring inside cell | Row checkbox / select | `TableSkeleton` | Dimmed when `Excluded` | Semantic status pill |
| `Tooltip` (`InfoTooltip`) | `#8E939E` `?` icon | `#272A34` + `#F5F5F6` | Opens tooltip + focus ring | Toggle open/close | Static local text | N/A | Dismisses on `Escape` / blur |
| `Dialog` (`ModalFrame`) | Portal `--z-modal` | Close btn hover | Focus trapped inside modal | Closing animation | Spinner inside action | Disabled submit until valid | Inline validation / status |
| `Progress` (`JobProgress`) | `QUEUED` indeterminate | Cancel hover | Focusable `Cancel` | Canceling spinner state | Determinate bar `%` or slide | `Canceling...` disabled | Green `COMPLETED` / Red `FAILED` |
| `Toast` | Bottom-right `--z-toast` | Close hover | Focusable close `x` | Dismisses immediately | N/A | N/A | Semantic border/icon |
