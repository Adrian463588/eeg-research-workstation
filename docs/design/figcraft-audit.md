# FigCraft MCP Environment & Tooling Audit

> Gate: `G1` — Pre-Code UI/UX Prototyping Audit (`FigCraft-First Workflow`)
> Executed on Windows 11 x64 (`d:\SEMESTER13\EEGPROJECT`)

## 1. CLI & MCP Runtime Verification

| Check | Command / Source | Result | Status |
| --- | --- | --- | --- |
| Binary version | `& "D:\ArtCraft\FigCraft\figcraft-cli.exe" --version` | `figcraft-cli 0.18.1` | `PASS` |
| MCP server transport | `figcraft` MCP server (`D:\ArtCraft\FigCraft\figcraft-cli.exe mcp`) | Connected cleanly in session | `PASS` |
| Live document state | `figcraft.run_command("doc.list")` | `[{"active":true,"dirty":false,"id":1,"index":0,"name":"Untitled"}]` | `PASS` |
| Batch & variable APIs | `list_commands` (`page`, `variable`, `component`, `proto`) | Auto-layout, variable collections, components, instances, prototype flows supported | `PASS` |
| Native export & QA | `export`, `screenshot`, `save_file` tools | Headless PNG render + `.figcraft` save supported | `PASS` |

## 2. Verified Typographic Inventory (`text.fonts`)

Queried live from the Windows font registry inside FigCraft MCP (`text.fonts`):

| Role | Family | Verified Weights / Styles | Tabular Numerals |
| --- | --- | --- | --- |
| Primary UI Sans | `Inter` | `Regular`, `Italic`, `SemiBold`, `Bold` | `features: {"tnum": true}` |
| Fallback Windows Sans | `Segoe UI`, `Segoe UI Variable` | System default | Supported |
| Monospace / Telemetry | `Cascadia Mono` | `ExtraLight`, `Light`, `SemiLight`, `Regular`, `SemiBold`, `Bold` | Native fixed width |

> **Contract Note**: Because `Inter` exposes `Regular`, `Italic`, `SemiBold`, and `Bold` (no `Medium` face installed on this host), typographic hierarchy uses `Inter SemiBold` (`600`) and `Inter Bold` (`700`) paired with contrast and size stepping (`11px`, `12px`, `14px`, `18px`, `20px`) rather than unverified font weights.

## 3. Target FigCraft Document Architecture

- **Native Design File**: `design/EEG-Research-Workstation.figcraft`
- **Design Tokens File**: `design/tokens.json`
- **PNG Inspection Directory**: `design/exports/`
- **Pages**:
  1. `00 Foundations` — Color swatches, contrast verification pairs, type scale (`Inter` + `Cascadia Mono`), 4 px spacing tokens, radius tokens, EEG waveform series palette.
  2. `01 Components` — Reusable FigCraft components (`AppShell`, `NavItem`, `SessionHeader`, `MetricCard`, `ChannelTag`, `SignalCanvas`, `TimelineRuler`, `EventMarker`, `QCNotice`, `ParameterField`, `PipelineStep`, `JobProgress`, `FeatureTable`, `ResultCard`, `ConfirmationDialog`, `EmptyState`).
  3. `02 Desktop Flows` — 9 primary `1440×900` screens (`01 Import` through `09 Settings`) + `1280×720` responsive breakpoint verification frame + interactive prototype click-through flow (`proto.flow.add`, `proto.interaction.add`).
  4. `03 States & Empty` — Explicit state matrices (`Empty Workspace`, `Loading / Pipeline Progress + Cancel`, `Error / Unknown Format & Corrupt File`, `QC Warning / Offline Inference ABSTAIN + Parity Gate`).
  5. `04 Handoff` — Token bindings, implementation notes, state transitions, and trace table linking to `specs/003-ui-layout-design.md`.

## 4. Visual QA Status (`file.fontReport`: 0 missing fonts, 17 PNG renders inspected via `read_file`)

| Screen / Asset | Render Path | Bytes | Visual Inspection (`read_file`) | Overlap / Clipping Check | Contrast (`>=4.5:1`) | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `00 Foundations` | `design/exports/00-foundations.png` | `267,394` | Verified (re-rendered after fixing wrapper `fill:none` & card alignment) | `PASS` | `PASS` | `PASS` |
| `01 Components` | `design/exports/01-components.png` | `269,112` | Verified (16 components + `AppShell (Blueprint Bar)` registered) | `PASS` | `PASS` | `PASS` |
| `01 / Import` | `design/exports/01-import.png` | `329,948` | Verified (fixed sidebar text margin & single primary CTA) | `PASS` | `PASS` | `PASS` |
| `02 / Overview` | `design/exports/02-overview.png` | `288,862` | Verified (4 KPIs, `Fp1`–`F4` µV waves, quality bars, annotations) | `PASS` | `PASS` | `PASS` |
| `02R / Responsive 1280×720` | `design/exports/02-overview-1280x720.png` | `158,784` | Verified (zero horizontal overflow or clipped numerals) | `PASS` | `PASS` | `PASS` |
| `03 / Signal Explorer` | `design/exports/03-signal-explorer.png` | `302,304` | Verified (re-rendered after fixing drawer subtitle text wrap) | `PASS` | `PASS` | `PASS` |
| `04 / Preprocessing` | `design/exports/04-preprocessing.png` | `357,550` | Verified (7 cleaning steps, Raw vs Clean, 50 Hz notch overlay) | `PASS` | `PASS` | `PASS` |
| `05 / Feature Explorer` | `design/exports/05-feature-explorer.png` | `289,314` | Verified (Welch PSD, Condition EDA bars, valid EEG feature matrix) | `PASS` | `PASS` | `PASS` |
| `06 / Datasets & Labels` | `design/exports/06-datasets-labels.png` | `320,375` | Verified (`INV-04` subject-disjoint LOSO lock, balance bar) | `PASS` | `PASS` | `PASS` |
| `07 / Models` | `design/exports/07-models.png` | `291,693` | Verified (Track A/B switch, Loss/F1 curve, leaderboard) | `PASS` | `PASS` | `PASS` |
| `08 / Results & ONNX` | `design/exports/08-results-onnx.png` | `316,279` | Verified (`INV-07` non-diagnostic banner, CM, `3.2e-7` parity, `ABSTAIN`) | `PASS` | `PASS` | `PASS` |
| `09 / Settings` | `design/exports/09-settings.png` | `257,244` | Verified (local paths, `.venv` + Tauri/WebView2/ORT/RTX 2060 audit) | `PASS` | `PASS` | `PASS` |
| `S01 / Empty State` | `design/exports/s01-empty-workspace.png` | `94,733` | Verified (zero fake telemetry; routes to Import) | `PASS` | `PASS` | `PASS` |
| `S02 / Loading Job` | `design/exports/s02-loading-job.png` | `134,653` | Verified (async 68% FastICA progress + active Cancel Job CTA) | `PASS` | `PASS` | `PASS` |
| `S03 / Import Error` | `design/exports/s03-import-error.png` | `135,308` | Verified (proprietary binary + missing `sfreq`/unit block; 0 SQLite rows) | `PASS` | `PASS` | `PASS` |
| `S04 / ABSTAIN & Parity Fail` | `design/exports/s04-abstain-parity.png` | `151,929` | Verified (`ABSTAIN` suppression + `>1e-5` promotion block) | `PASS` | `PASS` | `PASS` |
| `04 Handoff` | `design/exports/04-handoff.png` | `184,834` | Verified (token/component/IPC/safety invariants summary) | `PASS` | `PASS` | `PASS` |

## 5. Saved Deliverables & Prototype Flow Check

- Native FigCraft file: `design/EEG-Research-Workstation.figcraft` (`151,518` bytes)
- Exported FigCraft local variables: `design/figcraft.variables.json` (`20,270` bytes) + W3C tokens `design/tokens.json` (`1,972` bytes)
- Prototype flow: `"End-to-End EEG Pipeline Flow"` starting at `01 / Import` (`node 341`) with click-navigate dissolve transitions (`200 ms`) across all 9 desktop screens.
- Gate `G1` Visual QA Result: **PASS** (Ready for Gate 3 frontend sign-off; no implementation started yet per `AGENTS.md`).

## 6. Sprint 09 UI/UX Hardening Extension (`v0.5.0`)

| Asset / Frame | Render Path | Bytes | Visual Inspection (`read_file`) | Overlap / Clipping Check | Contrast (`>=4.5:1`) | Status |
|---|---|---|---|---|---|---|
| `S09 / Component Interaction State Matrix` | `design/exports/s09-component-states.png` | `264,018` | Verified (re-rendered after fixing default `#000000` text fills and input box text fit) | `PASS` | `PASS` (`#C63338` `5.34:1`, `#8E939E` `5.14:1`) | `PASS` |
| `S09 / Async Job & Skeleton States` | `design/exports/s09-async-skeletons.png` | `175,637` | Verified (`QUEUED` indeterminate, `RUNNING`, `CANCELING->CANCELLED`, `FAILED`, `REVIEW_REQUIRED`, geometric skeletons) | `PASS` | `PASS` | `PASS` |
| `S09 / Hardened Workstation 1440×900` | `design/exports/s09-desktop-1440x900.png` | `265,809` | Verified (breadcrumbs, Back, Active Job Pill, Recommended Next Step, 4-channel vector waveforms) | `PASS` | `PASS` | `PASS` |
| `S09 / Hardened Workstation 1280×720` | `design/exports/s09-desktop-1280x720.png` | `106,391` | Verified (compact rail + zero horizontal clipping/overflow) | `PASS` | `PASS` | `PASS` |

- Updated native FigCraft file: `design/EEG-Research-Workstation.figcraft` (`168,869` bytes, 41 variables including `accent/cta`, `accent/cta-hover`, `accent/cta-active`, `focus/ring`, `motion/*`, and `text/muted` `#8E939E`).
- Updated W3C tokens (`design/tokens.json`) and FigCraft variable export (`design/figcraft.variables.json`).

