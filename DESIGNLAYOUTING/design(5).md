# DESIGN.md — EEG Research Workstation

Status: **Design specification / FigCraft implementation pending** · 18 November 2026  
Design tool: **ArtCraft FigCraft CLI + MCP** (not Figma CLI) · Target: Windows desktop, 1440×900 reference frame.

## 1. Design-first gate (mandatory)

Before creating the Tauri UI, check on the user's Windows PC:

```powershell
Get-Command figcraft-cli.exe -ErrorAction SilentlyContinue
Get-Command figcraft.exe -ErrorAction SilentlyContinue
& "$env:LOCALAPPDATA\Programs\ArtCraft\FigCraft\figcraft-cli.exe" --help
& "$env:LOCALAPPDATA\Programs\ArtCraft\FigCraft\figcraft-cli.exe" mcp
```

The example path is conditional: locate the actual executable first. The final command starts an MCP stdio server and should be registered in the agent's MCP configuration, **not run as an unattended one-off command**. Read current upstream instructions at `https://github.com/storytold/figcraft/blob/main/docs/mcp.md` and `https://craft.wiki/apps/figcraft/ai-agents/` before invoking tool calls. Do not invent tool names or command arguments. FigCraft is not available in the current design-authoring environment, so **no `.figcraft` file or render is claimed to exist**.

### FigCraft agent workflow

1. Inspect CLI version, MCP capabilities and installed fonts; record evidence in `docs/design/figcraft-audit.md`.
2. Create native `design/EEG-Research-Workstation.figcraft` with pages `00 Foundations`, `01 Components`, `02 Desktop Flows`, `03 States & Empty`, `04 Handoff`.
3. Create variables for colors, spacing, typography and components; use auto-layout; name every frame and layer semantically.
4. Build screen frames for Import, Overview, Signal Explorer, Preprocessing, Feature Explorer, Dataset/Labels, Models, Results, Settings.
5. Add realistic *synthetic* EEG waveforms and populated/empty/error/loading states; no fabricated patient identifiers or clinical conclusions.
6. Render PNG screenshots from FigCraft MCP; inspect at 100% and 125% Windows scaling, correct clipping, density, truncation and contrast. Repeat until review passes.
7. Wire prototype navigation and primary actions; export snapshots and design tokens. User approves screen designs **before** frontend implementation.
8. If FigCraft is unavailable or incompatible, stop the FigCraft gate; produce a documented wireframe fallback only with explicit user consent.

## 2. Visual direction — clinical instrument, black / red

Intent: precise, calm, data-dense professional electrophysiology workstation. Red is a selective accent, **not** a universal warning nor dominant chart color. Avoid futuristic neon, gradients, glossy cards, oversized badges, emojis, decorative brains, generic AI chatter, excessive whitespace and fake metrics.

| Token | Hex | Usage |
| --- | --- | --- |
| `canvas` | `#0B0C0F` | Window background |
| `sidebar` | `#111216` | Left navigation |
| `surface` | `#17191E` | Cards and panels |
| `surface-raised` | `#202229` | Popovers, hover |
| `border` | `#30333C` | Delineation |
| `text-primary` | `#F5F5F6` | High contrast text |
| `text-secondary` | `#A5A8B1` | Secondary labels |
| `accent-red` | `#E5484D` | Active item, primary CTA, selection |
| `accent-red-hover` | `#F25F63` | Hover |
| `success` | `#45B692` | Data quality valid |
| `caution` | `#E0AF5A` | Caution |
| `error` | `#F36C70` | Errors (with text/icon) |
| `wave-fp1` | `#7DC8F0` | Fp1 signal |
| `wave-fp2` | `#B89BFA` | Fp2 signal |
| `wave-f3` | `#79CCAA` | F3 signal |
| `wave-f4` | `#F2C579` | F4 signal |

Typography: Inter or Segoe UI; base 14px, labels 12px, page titles 24px, card headings 15–16px. Numeric plots use tabular figures. Radius 10–12px, border 1px, spacing scale 4/8/12/16/24/32px. Never rely on color alone; accessibility target WCAG 2.2 AA for normal UI text and visible keyboard focus.

## 3. Desktop frame and layout contract

- Main reference desktop: `1440×900`, minimum supported `1280×720`, resizable; at high DPI no important controls cut off.
- Left navigation: 224px fixed; top context bar: 64px; content max width flexible; right inspector: 296px only where relevant.
- Cards use consistent 16px internal padding and 16px grid gutter, no fake glass effects.
- Data graphs prioritize canvas/WebGL rendering, channel virtualization and synchronized time rulers; do not draw 24+ EEG channels in tiny dashboard sparkline cards.
- User sees import → data integrity checks → signal overview; deeper preprocessing is explicit and reversible.

### Layout 01 — Overview after import

```text
┌───────────────┬─────────────────────────────────────────────────────────────────────┐
│ WORKSTATION   │ Session / Research ID       Data quality · Valid       Export       │
│               ├─────────────────────────────────────────────────────────────────────┤
│ Overview      │ Recording summary: duration │ sampling │ channels │ annotations   │
│ Recordings    ├─────────────────────────────────────────────────────────────────────┤
│ Signal        │                                                                     │
│ Preprocessing │  EEG multi-channel waveform, time ruler, zoom, channel toggles     │
│ Features      │                                                                     │
│ Datasets      ├───────────────────────────────────────────┬─────────────────────────┤
│ Models        │ Channel summary / amplitude / QC         │ Events and annotations  │
│ Results       │                                           │                         │
│ Settings      │                                           │                         │
└───────────────┴───────────────────────────────────────────┴─────────────────────────┘
```

This is only a schematic; native FigCraft file must use proper frames and auto-layout, not a text diagram.

### Required screen contracts

| Screen | Primary content | Primary CTA | Essential states |
| --- | --- | --- | --- |
| Import | Drag/drop, detected format, column/channel mapping, units, sample rate | `Validate & Import` | Unknown format, ambiguous mapping, multi-file import, corrupt file |
| Overview | Recording metadata, QC alerts, concise per-session insights | `Open Signal Explorer` | No data, partial channel mapping |
| Signal Explorer | Channel list; synchronized time-series graph; pan/zoom, vertical scale; event markers | `Create Epochs` | Low sample rate, clipping, dropped samples |
| Preprocessing | Ordered pipeline with filter and ICA parameter panels; before/after comparison | `Run Pipeline` | Running, failed, reversible, QC warning |
| Feature Explorer | Time-domain features per channel/window, PSD and ratios on separate tabs | `Export Features` | Unsupported feature, insufficient window, NaN |
| Datasets | Subject/session labels, review provenance, split by subject | `Prepare Dataset` | Missing labels, leakage warning |
| Models | Classical ML and DL experiment runs, metrics and configurations | `Train` | Insufficient subjects, CPU fallback, training progress |
| Results | Confusion matrix, calibration, model metadata, ONNX parity | `Export Report` | Unvalidated model, abstain on bad signal |
| Settings | Local storage, runtime, privacy, plugin formats, hardware acceleration | `Run Diagnostics` | No CUDA, missing sidecar |

### Interaction rules

- Preserve timeline and channel selection across Signal/Features tabs. Show `Fp1`, `Fp2`, `F3`, `F4` names exactly as imported/mapped; never silently infer montage.
- Plot x-axis seconds, y-axis µV (after verified unit conversion), scale bars and artifact overlays. Never hide excluded channels without indicators.
- Long jobs must show stage, elapsed duration, cancel and error details. No success toast until filesystem output and checks are verified.
- Tooltips define feature names/units; advanced calculations in collapsed details, not dashboard hero cards.
- Never display an automatic diagnosis; an AI result is labeled `Research classification (not diagnostic)`.

## 4. Components, prototype and visual QA

Reusable: `AppShell`, `NavItem`, `SessionHeader`, `MetricCard`, `ChannelTag`, `SignalCanvas`, `TimelineRuler`, `EventMarker`, `QCNotice`, `ParameterField`, `PipelineStep`, `JobProgress`, `FeatureTable`, `ResultCard`, `ConfirmationDialog`, `EmptyState`. All need disabled/focus/hover/error states where applicable.

Prototype flow: Import → channel mapping → summary → signal viewer → preprocessing preview → feature extraction → export. Model training is secondary workflow after dataset labeling and approval.

FigCraft acceptance checklist:

- [ ] CLI/MCP connected and version recorded.
- [ ] `.figcraft` native editable document saved.
- [ ] Foundations/colors/typography/spacing are variables, not ad hoc styles.
- [ ] Nine screens with realistic dummy data and complete operational states.
- [ ] Layout review at 1440×900 and 1280×720; no overlaps, clipping or horizontal overflow.
- [ ] Accessible contrast, focus order, readable plots, clear units, keyboard support documented.
- [ ] No diagnostic claims, AI-slop decorations or unneeded UI chips.
- [ ] PNG exports and FigCraft design review completed; user sign-off recorded.
