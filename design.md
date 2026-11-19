# DESIGN.md — EEG Research Workstation (UI/UX & FigCraft Specification)

> Canonical UI/UX design specification updated from `DESIGNLAYOUTING/design(5).md` and synchronized with `AGENTS.md`, `DESIGNLAYOUTING/PRD(6).md` (`BRD.md`), `DESIGNLAYOUTING/architecture(2).md`, `specs/requirements.md`, and `d:\SEMESTER13\EEGPROJECT\reference/`.

---

## 1. FigCraft MCP Setup & Current Audit Status

This design system is authored in **ArtCraft FigCraft MCP** (`D:\ArtCraft\FigCraft\figcraft-cli.exe` v`0.18.1`) before frontend code implementation (`Gate G1`).

| Artifact / Asset | Location | Status | Notes |
| --- | --- | --- | --- |
| FigCraft Audit Log | `docs/design/figcraft-audit.md` | Active | Verified `figcraft-cli 0.18.1`, headless MCP connection, `Inter` & `Cascadia Mono` font registry |
| Design Tokens | `design/tokens.json` | Active | Linked to FigCraft local variables + CSS/Tailwind handoff |
| Native Editable Design | `design/EEG-Research-Workstation.figcraft` | Active | 5 pages: `00 Foundations`, `01 Components`, `02 Desktop Flows`, `03 States & Empty`, `04 Handoff` |
| Visual QA Exports | `design/exports/*.png` | Active | Rendered per screen + states (`1440×900` primary, `1280×720` responsive check) |
| Spec Kit UI Spec | `specs/003-ui-layout-design.md` | Active | BDD Given-When-Then contracts for every screen, button, and operational state |
| BMAD/OpenSpec Gate | `openspec/specs/03-ui-layout-design.md` | Active | Gate `G1` review contract prior to Gate 3 implementation |

---

## 2. Visual Direction, Palette & Design Tokens

The visual baseline preserves a dark clinical workstation aesthetic anchored on cool obsidian surfaces and high-contrast crimson action states (aligned with `DESIGNLAYOUTING/eeg-workstation-overview.svg`).

| Token | Value | Purpose | Contrast vs `#17191E` / `#0B0C0F` |
| --- | --- | --- | --- |
| `color.bg.canvas` | `#0B0C0F` | Application shell canvas behind primary panels | — |
| `color.bg.sidebar` | `#111216` | Fixed left navigation rail (`224 px`) | — |
| `color.bg.surface` | `#17191E` | Primary content cards, plot panels, drawers | — |
| `color.bg.surface.raised` | `#202229` | Toolbar groups, table headers, interactive controls | — |
| `color.border.default` | `#30333C` | Hairline `1 px` cards, tables, and control borders | Subtle structural separation |
| `color.text.primary` | `#F5F5F6` | Headings, primary data readouts, active labels | `> 15:1` (AAA) |
| `color.text.secondary` | `#A5A8B1` | Field labels, timestamps, metadata, axes captions | `~ 7.5:1` (AA+) |
| `color.text.muted` | `#80848E` | Helper hints, units, passive placeholders | `~ 4.8:1` (AA on `#17191E`) |
| `color.accent.primary` | `#E5484D` | Active nav rail bar, primary screen CTA, recording/flag highlight | High-visibility interactive accent |
| `color.accent.hover` | `#F25F63` | Primary CTA hover & active border ring | — |
| `color.accent.subtle` | `#302024` | Active sidebar item fill & selected step highlight | — |
| `color.status.success` | `#45B692` | Good channel quality, QC pass, Subject Split Pass, ONNX Parity Pass | `> 6.5:1` |
| `color.status.success.bg` | `#182B26` | Success chip / verified guardrail fill | — |
| `color.status.warning` | `#E0AF5A` | Caution: artifact spike, imbalance notice, abstention condition | `> 8.0:1` |
| `color.status.warning.bg` | `#2E2618` | Warning badge fill | — |
| `color.status.error` | `#F36C70` | Corrupt file error, missing metadata, parity fail | `> 5.8:1` |
| `color.status.error.bg` | `#351B1E` | Error banner / failure state background | — |
| `color.wave.fp1` | `#7DC8F0` | Primary frontal left trace (`Fp1` / PSD Channel 1) | Distinct luminance |
| `color.wave.fp2` | `#B89BFA` | Frontal right trace (`Fp2` / PSD Channel 2) | Distinct hue + luminance |
| `color.wave.f3` | `#79CCAA` | Frontal mid-left trace (`F3` / Cleaned overlay) | Distinct hue + luminance |
| `color.wave.f4` | `#F2C579` | Frontal mid-right trace (`F4` / Condition Series B) | Distinct hue + luminance |

### Typography & Spatial Grid
- **UI Font**: `Inter` (`Regular`, `SemiBold`, `Bold`); fallback `Segoe UI`.
- **Telemetry / Numeric Readouts**: `Inter` with OpenType tabular figures (`tnum`) + `Cascadia Mono` for file paths, hashes, channel arrays, and command manifests.
- **Type Scale**: `11 px` (badges/timestamps), `12 px` (labels/table cells/nav), `14 px` (body/buttons/card titles), `18–20 px` (screen titles & KPI values).
- **Spacing & Radii**: Strict `4 px` scale (`4, 8, 12, 16, 20, 24 px`). Card padding `16 px`, grid gutter `16 px`, border radius `10–12 px` on cards/panels, `8 px` on buttons/inputs/nav items.
- **Anti-AI-Slop Constraints**:
  - Single visual focal element per view (waveform plot, before/after filter plot, PSD chart, split verifier, training curves, or confusion matrix).
  - Exactly **one primary red CTA (`#E5484D`)** per screen in top-right header or action bar; secondary actions remain crisp outlined/dark raised controls (`#202229` + `#30333C`).
  - Zero decorative marketing hero banners, zero purple/blue gradient cards, zero fake patient names (`sub-001`..`sub-024` synthetic pseudonyms only), zero clinical/medical diagnosis claims (permanent **`Research classification (not diagnostic)`** banner on prediction/result surfaces).
  - Explicit scientific units (`µV`, `Hz`, `s`, `µV²/Hz`) required on all plots and metric tables. No invented metrics (`DSDNN`, `RMSD`, or EEG `SDNN`); time-domain HRV belongs strictly to an ECG/RR view when present.

---

## 3. End-to-End Platform Workflow (Raw File -> Time-Series -> Cleaning -> EDA -> ML -> ONNX)

The application consolidates the entire offline EEG research pipeline into **9 sequential workspace views** inside one unified single-window desktop shell (`224 px` left rail + `64 px` top session bar):

```text
[01 Import (Raw EDF/BDF/FIF/CSV/Excel)]
      │  Format probe + CSV column/unit/sfreq wizard + SHA-256 immutable ingest
      ▼
[02 Overview] ──► [03 Signal Explorer (Time-Series Viewer)]
      │              Synced decimated µV waveform, montage/bad-ch toggles, event markers
      ▼
[04 Preprocessing (Automated Cleaning & Time-Series Builder)]
      │  QC scan -> Band-pass -> Notch 50/60Hz -> CAR/Mastoid -> ICA/EOG -> Epochs [E, C, T]
      ▼
[05 Feature Explorer (EDA & Spectral/Time-Domain Dashboard)]
      │  Welch PSD, Band Power, Ratios, Time-Domain Stats, Condition Comparisons -> Parquet
      ▼
[06 Datasets & Labels]
      │  Protocol/VAS/PSS label mapping + Strict Subject-Disjoint / LOSO Split Verification
      ▼
[07 Models Workbench (Python ML & Deep Learning)]
      │  Track A (SVM/RF/LDA/GBM on features) vs Track B (EEGNet/CNN on time series)
      ▼
[08 Results, ONNX Export, Parity & Offline Inference]
      │  LOSO Metrics + max_abs_diff <= 1e-5 ONNX Check + Local ABSTAIN Inference + PDF/CSV Report
      ▼
[09 Settings & Local Diagnostics]
   Workspace dirs, Python .venv, CPU/CUDA RTX 2060 probe, Privacy/SQLite backup
```

---

## 4. Reference Repository UI/UX Mapping (`d:\SEMESTER13\EEGPROJECT\reference\`)

| Screen / Pattern | Inspected Reference(s) | Adopted Architectural / UI Lesson | Licensing / Guardrail Boundary |
| --- | --- | --- | --- |
| Desktop Shell & Navigation | `R04 skill`, `R06 Chords-LSL-Visualizer` | Fixed left dark rail, compact status header, non-blocking local-first navigation (`Tauri v2`) | Structure/ergonomics adapted only; clean-room components |
| Multichannel Viewer, Channel Inspector, Signal Quality | `R03 EEG-EDF-Visualizer`, `R10 mne-qt-browser` | Synchronized time-series canvas, channel checkboxes, explicit flatline/clipping/NaN/RMS quality checks, non-diagnostic disclaimer | Pattern reference (`EEG-EDF-Visualizer` clarifies research-only UI) |
| Undoable Pipeline History & Info Matrix | `R02 mnelab` (`MIT`) | Stepwise ordered preprocessing stack, montage/channel metadata summary, undoable run state | Aligns directly with `mne-python` (`R07`) backend commands |
| Filter Preview, CAR & PDF Reports | `R12 EEG-Toolbox` | Before/After waveform comparison, spectral band overlay, offline PDF export flow | Concept & DSP flow inspection |
| Stress LOSO Evaluation & Confusion Matrix | `R13 EEG-Stress-Classification`, `R15 EEGNet-PyTorch` | Subject-grouped CV metrics table, confusion matrix, EEGNet shape contract `[epochs, ch, samples]` | `INV-04` leakage-free split strictly enforced; proprietary `R01`/`R14` inspect-only |

---

## 5. Desktop Shell & Breakpoints

- **Reference Canvas Frame**: `1440 × 900 px` (`224 px` left rail, `1216 px` main workspace, `64 px` top session bar, `16 px` outer padding & gutter).
- **Minimum Verified Desktop Frame**: `1280 × 720 px` (left rail collapses smoothly or keeps `208 px`, 4 KPI cards wrap `2×2` cleanly without horizontal scrollbar or truncated numeric values).
- **Navigation Sections** (`NavItem` groups):
  - *Workspace*: `01 Import`, `02 Overview`, `03 Signal Explorer`, `04 Preprocessing`, `05 Feature Explorer`
  - *Research & AI*: `06 Datasets & Labels`, `07 Models`, `08 Results`
  - *System*: `09 Settings`

---

## 6. Screen-by-Screen Specification & Interactive Controls

### 01 / Import (`FR-001`–`FR-003`, `FR-01`)
- **Purpose**: Ingest raw EEG files (`.edf`, `.edf+`, `.bdf`, `.vhdr`+`.eeg`+`.vmrk`, `.set`+`.fdt`, `.fif`, `.csv`/`.tsv`, `.xlsx`) into read-only workspace storage and convert tabular CSV/row files into typed continuous EEG time-series.
- **Layout Regions**:
  1. Top Header: Title `Import EEG Recording`, format compatibility summary, primary CTA `Validate & Import`, secondary `Browse Local Files`.
  2. Left Column (`60%`): Multi-format Drag & Dropzone + Active File Inspection Card (`file name`, `SHA-256 checksum preview`, `detected container/header signature`, `sidecar file link check e.g. .vmrk/.eeg/.fdt`).
  3. Right Column (`40%`): **CSV / Excel Time-Series Mapping Wizard** (`Timestamp / Sample Index Column`, `EEG Channel Columns`, `Amplitude Unit (µV / mV / V)`, `Sampling Rate (Hz)`, `Header Rows`, `Participant Pseudonym`, `Consent Ref`, `Protocol Stage`).
  4. Bottom Strip: Recent Imports & Supported Adapter Matrix (`EDF+`, `BDF`, `BrainVision`, `EEGLAB`, `FIF`, `Mapped CSV`, `Unknown Vendor -> Explicit Diagnostic Reject`).
- **Buttons & Controls**: `Browse Local Files`, `Auto-Detect Signature`, `Auto-Map CSV Columns`, `Copy to data/raw (Read-Only)` toggle, `Preview First 50 Rows`, `Validate & Import` (Primary CTA), `Clear Selection`.

### 02 / Overview (`FR-004`, `FR-005`, `FR-02`)
- **Purpose**: Session landing dashboard showing pipeline readiness, recording KPIs, live multichannel preview, channel quality bars, and protocol annotations.
- **Layout Regions**:
  1. Top Session Bar: Active file `sub-014_stress_01.edf`, status pill `QC reviewed` (`#45B692`), action buttons `Switch File`, `Export Summary`, Primary CTA `Open Signal Explorer`.
  2. Pipeline Stepper Bar: `1. Raw Ingested` -> `2. Time-Series Cached` -> `3. Auto-Clean Ready` -> `4. EDA Features` -> `5. Model Trained` -> `6. ONNX Verified`.
  3. KPI Strip (4 equal cards): `Recording length` (`12m 40s`), `Sampling rate` (`256 Hz`), `EEG channels` (`8 / 8 active`), `Flagged intervals` (`3 · 4.2s`).
  4. Center Left (`68%`): `Multichannel EEG Preview (µV)` with synthetic crisp waveforms for `Fp1`, `Fp2`, `F3`, `F4`, time axis (`0s..10s`), inline toolbar (`10 s window`, `Channels`, `Inspect Full Signal ->`).
  5. Center Right (`32%`): Top card `Channel quality` horizontal bars (`Fp1 98%`, `Fp2 96%`, `F3 84%`, `F4 91%`); Bottom card `Annotations timeline` (`00:15 Baseline`, `02:00 Task start`, `05:32 Eye blink`, `08:00 Recovery`).

### 03 / Signal Explorer (`FR-005`, `FR-006`, `FR-02`)
- **Purpose**: High-precision multi-channel time-series inspector (`µV`), montage switcher, bad-channel marker, and event annotator using decimated file/mmap windows.
- **Layout Regions**:
  1. Top Bar: Window transport (`|<`, `< 2s`, `10 s window`, `2s >`, `>|`), gain control (`50 µV/div`), montage select (`10–20 Standard`), quick buttons `Add Annotation`, `Spectral Peek`, Primary CTA `Open Preprocessing`.
  2. Center Canvas (`74%`): Full 8-channel continuous trace viewport (`Fp1`, `Fp2`, `F3`, `F4`, `C3`, `C4`, `O1`, `O2`) with `µV` gridlines, event boundary markers, flagged artifact interval highlight (`#E0AF5A` dashed overlay), and bottom synchronized `TimelineRuler` scrubber.
  3. Right Inspector Drawer (`26%`): `Channel & QC Inspector` table showing checkbox visibility toggle, `Good / Bad` toggle button per channel, live `RMS µV`, and `Flatline / Clipping` status.

### 04 / Preprocessing (`FR-007`, `FR-008`, `FR-03`)
- **Purpose**: Automated data cleaning and reproducible time-series epoch construction (`MNE-Python`) converting raw/continuous traces into clean `[epochs, channels, samples]` arrays.
- **Layout Regions**:
  1. Top Action Bar: Preset switcher (`Auto-Clean Research Default`, `Strict Stress QC`, `Custom`), `Save Template`, `Undo Step`, `Reset Defaults`, `Cancel Job`, Primary CTA `Run Auto-Cleaning`.
  2. Left Column (`46%`): **Ordered Reversible Cleaning Stack** (`PipelineStep` cards with Enable/Disable toggle & inline params):
     - `Step 1 · Auto QC Scan` (Flatline `< 0.1 µV`, Clipping `> 99%`, NaN/Inf check)
     - `Step 2 · Bad Channel Interpolation` (Spherical spline — `0 bad detected`)
     - `Step 3 · Band-Pass Filter` (`1.0 – 40.0 Hz` FIR zero-phase Hamming)
     - `Step 4 · Notch Filter` (`50 Hz` mains + `100 Hz` harmonic option)
     - `Step 5 · Re-Reference` (`Common Average Reference (CAR)`)
     - `Step 6 · ICA / EOG Artifact Reject` (`Auto flag EOG components + inspect`)
     - `Step 7 · Epoch Windowing & Resample` (`4.0 s window · 50% overlap · 256 Hz -> [342, 8, 1024]`)
  3. Right Column (`54%`): **Visual Before vs After Verification** (`Raw µV` dashed/muted vs `Cleaned µV` overlaid + `PSD 50 Hz Notch Attenuation` inset + `QC Retention Summary: 342 / 360 epochs retained (95.0%)`).

### 05 / Feature Explorer / EDA (`FR-009`, `FR-010`, `FR-04`)
- **Purpose**: Exploratory Data Analysis (EDA) dashboard for cleaned time series and extracted spectral/time-domain feature tensors (`[epochs, channels, features]`).
- **Layout Regions**:
  1. Top Header & Tab Strip: Tabs (`Spectral PSD & Bands`, `Time-Domain Stats`, `Band Ratios & Asymmetry`, `Condition EDA`, `Parquet Schema`), controls `Compare: Baseline vs Stressor`, `Units: Absolute µV²/Hz / Relative %`, `Recompute Features`, Primary CTA `Export Features (Parquet / CSV)`.
  2. Upper Row (`60% / 40%`):
     - Left: **Welch PSD Plot** (`0.5–45 Hz`) with shaded canonical bands (`Delta 0.5–4`, `Theta 4–8`, `Alpha 8–13`, `Beta 13–30`, `Gamma 30–45 Hz`) and Nyquist clamp badge (`<= 128 Hz`).
     - Right: **Condition EDA Chart** comparing Baseline vs Stressor across `Alpha Suppression`, `Theta/Beta Ratio`, and `Frontal Alpha Asymmetry (ln F4 - ln F3)`.
  3. Bottom Row: **Feature Vector Table (`FeatureTable`)** listing exact valid EEG metrics (`Mean µV`, `SD µV`, `RMS µV`, `Line Length`, `Zero-Crossing Rate`, `Hjorth Activity`, `Hjorth Mobility`, `Hjorth Complexity`, `Alpha Power`, `Theta/Beta`) with distribution min/median/max and explicit notice: *HRV/SDNN omitted (ECG/RR signal absent)*.

### 06 / Datasets & Labels (`FR-011`, `FR-012`, `FR-05`, `INV-04`)
- **Purpose**: Attach protocol condition labels and VAS/PSS questionnaire thresholds while enforcing leakage-free subject-disjoint splits prior to windowing.
- **Layout Regions**:
  1. Top Header: Dataset version (`ds_stress_v2.1 · 24 subjects`), buttons `Link VAS/PSS CSV`, `Validate Split Integrity`, Primary CTA `Build Dataset Snapshot`.
  2. Left Column (`55%`): `Participant & Label Mapping Table` (`sub-001`..`sub-024`, Consent Ref, Epochs, Protocol Labels `Baseline / Stressor / Recovery`, PSS threshold `<14 Low / >=14 High`, Class balance meter `48% Low / 52% High`).
  3. Right Column (`45%`): **Subject-Disjoint Split & Leakage Verifier (`INV-04`)**: selector `Leave-One-Subject-Out (LOSO)` / `GroupKFold (k=5)`, toggle `Split by subject_id BEFORE overlapping windowing (Locked ON)`, visual green badge `Leakage Audit: 0 shared subjects across Train/Val/Test`, SHA-256 snapshot digest.

### 07 / Models Workbench (`FR-013`, `FR-06`)
- **Purpose**: Configure, train, and compare Python Classical ML (`scikit-learn` on `[epochs, ch, features]`) and Deep Learning (`PyTorch / Braindecode` on `[epochs, ch, samples]`) models offline.
- **Layout Regions**:
  1. Top Header: Track selector (`All Experiments`, `Track A: Classical ML`, `Track B: Deep Learning`), compute indicator pill (`CPU Baseline Offline` / `Optional CUDA: RTX 2060`), buttons `New Experiment`, `Compare Selected`, `Cancel Training`, Primary CTA `Train Model`.
  2. Left Column (`42%`): **Model & Hyperparameter Configurator** (Track switcher, Algorithm picker `EEGNet-v4 / RBF-SVM / Random Forest / LDA`, Fixed Random Seed `42`, Batch Size `32`, Max Epochs `100`, Class Weight `Balanced`, Optimizer `AdamW lr=1e-3`).
  3. Right Column (`58%`): Top **Live Training Loss / Validation F1 Curve** (`Fold 4/24 · Epoch 62/100`) + **Experiment Leaderboard Table** comparing `SVM-RBF`, `Random Forest`, `LDA`, and `EEGNet-v4` on `LOSO Macro F1`, `Balanced Acc`, and `Inference Latency (ms)`.

### 08 / Results & ONNX Inference (`FR-014`–`FR-016`, `FR-07`, `FR-08`)
- **Purpose**: Evaluate subject-independent metrics, verify ONNX numerical parity (`<= 1e-5`), test offline ONNX inference with `ABSTAIN` guardrails, and export research reports.
- **Layout Regions**:
  1. Mandatory Guardrail Banner: **`RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS`** (`#E0AF5A` border + `INV-07` compliance lock).
  2. Top KPI Row: `LOSO Macro F1: 0.824`, `Balanced Accuracy: 83.1%`, `ECE Calibration: 0.041`, `ONNX Parity: PASS (3.2e-7 <= 1e-5)`.
  3. Center Split (`50% / 50%`):
     - Left: **Confusion Matrix (`3×3` / `2×2`) & Per-Subject Fold Performance Bars**.
     - Right: **ONNX Bundle, Parity & Local Inference Sandbox**: displays `model.onnx` (`opset 18 / dynamo=True`) + `pipeline_manifest.json` (`channel_order`, `sfreq`, `filters`, `scaler`), buttons `Run Parity Check`, `Export ONNX Bundle`, `Load Test Recording` -> shows prediction + **`ABSTAIN` Gate Trigger Rule** when QC fails or channels mismatch.
  4. Header CTA: Primary `Export Research Report (PDF / CSV / Parquet)`.

### 09 / Settings & Diagnostics (`FR-017`, `FR-09`, `NFR-01`–`NFR-06`)
- **Purpose**: Manage local directory boundaries, Python sidecar health, hardware compute mode, format adapter registry, and SQLite backup/privacy settings.
- **Layout Regions**:
  1. Top Header: Offline status badge `Zero External Network Calls Verified`, buttons `Backup SQLite DB`, `Export Diagnostic Bundle`, Primary CTA `Run Diagnostics`.
  2. Left Column (`50%`): **Workspace Directories & Privacy Controls** (`data/raw [Read-Only Lock]`, `data/processed`, `data/features`, `models/onnx`, `database/research.sqlite` + toggles `Require Consent Ref`, `Pseudonymize Exports`, `Auto-Audit Trail`).
  3. Right Column (`50%`): **Runtime & Hardware Diagnostics Matrix** (`Python .venv 3.12.13 + MNE 1.13.2`, `scikit-learn 1.9.1 + Braindecode 2.0.0`, `ONNX Runtime 1.32.0 CPU EP`, `CUDA RTX 2060 Optional Check`, `Microsoft Edge WebView2 157.0.4341.60`, `Adapter Registry Status`).

---

## 7. Reusable Component Inventory (`01 Components`)

1. `AppShell` — Persistent `224 px` left rail (`#111216`) + `64 px` top header + responsive content slot (`1440×900` / `1280×720`).
2. `NavItem` — Sidebar link with active crimson vertical rail (`#E5484D`) and `#302024` highlight state.
3. `SessionHeader` — Recording title, metadata subtitle, status badge, secondary controls, single Primary CTA button.
4. `MetricCard` — `176+ × 96 px` KPI block with `11–12 px` label, `20 px` tabular readout, explicit unit, and context sub-label.
5. `ChannelTag` — Electrode pill (`Fp1`, `Fp2`, `F3`, `F4`) with trace color dot and Good/Bad toggle state.
6. `SignalCanvas` — Oscilloscope-style trace container with `µV` grid, multi-channel vector waveforms, and artifact shading.
7. `TimelineRuler` — Scrubbable time bar (`mm:ss`) with zoom `- / +` and pan controls.
8. `EventMarker` — Color-coded protocol marker pin (`Baseline`, `Task`, `Blink`, `Recovery`).
9. `QCNotice` — Inline status banner (`Pass`, `Caution / Abstain`, `Error`) with remediation button.
10. `ParameterField` — Labeled numeric/select input (`40 px` height, `#202229` fill, unit suffix `Hz`/`s`/`µV`).
11. `PipelineStep` — Ordered preprocessing step row with drag/order number, toggle switch, summary badge, edit controls.
12. `JobProgress` — Non-blocking sidecar execution bar (`job_id`, `%`, ETA, explicit `Cancel Job` button).
13. `FeatureTable` — Tabular-numeric matrix with sticky header, units in column header, sort state, and export hook.
14. `ResultCard` — Metric/Confusion/ONNX Parity block carrying permanent non-diagnostic research badge.
15. `ConfirmationDialog` — Modal safeguard before irreversible raw overwrite refusal, destructive split clear, or cancel run.
16. `EmptyState` — Domain-accurate zero-data frame with clear next step (`Import EEG Recording`) without fake telemetry.

---

## 8. Operational State Coverage (`03 States & Empty`)

Every async screen transitions cleanly through the required state matrix (`idle`, `loading`, `content`, `empty`, `error`, `abstain/warning`):
1. **Empty Workspace State**: Shown on `02 Overview` / `03 Signal Explorer` before any recording is imported — explains supported formats (`.edf`, `.bdf`, `.vhdr`, `.set`, `.fif`, mapped `.csv`/`.xlsx`) and provides primary `Import Recording` CTA.
2. **Loading / Pipeline Job Running State**: Shown on `04 Preprocessing` / `07 Models` — displays live progress percentage, active step (`ICA / EOG Artifact Reject`), elapsed time, and active `Cancel Job` action.
3. **Import Error & Unknown Format Fallback State**: Shown on `01 Import` — displays explicit file validation failure (e.g., unsupported vendor binary or CSV missing `sfreq`/voltage unit), keeps SQLite untouched, and guides user to standard format export or CSV column mapping.
4. **QC Warning / Offline Inference `ABSTAIN` & Parity Failure State**: Shown on `08 Results` — explicitly suppresses predicted stress score (`status = ABSTAIN`) when signal amplitude fails QC thresholds or input channels violate `pipeline_manifest.json` `channel_order`, and blocks ONNX promotion if `max_abs_diff > 1e-5`.

---

## 9. PRD (`BRD`) & `AGENTS.md` Traceability Matrix

| Requirement ID | Domain Description | Target Screen(s) | Core Buttons / Controls | Verified Status in FigCraft |
| --- | --- | --- | --- | --- |
| `FR-001`..`FR-003` / `FR-01` | Standard EEG + CSV/Excel column mapping + SHA-256 read-only ingest | `01 / Import` | `Browse Local Files`, `Auto-Map CSV Columns`, `Validate & Import` | Designed (`02 Desktop Flows`) |
| `FR-004`..`FR-006` / `FR-02` | Overview KPIs, multichannel `µV` waveform viewer, channel inspector, annotations | `02 / Overview`, `03 / Signal Explorer` | `10 s window`, `Channels`, `Mark Bad`, `Add Annotation` | Designed (`02 Desktop Flows`) |
| `FR-007`..`FR-008` / `FR-03` | Automated QC, Band-pass/Notch/CAR/ICA, reversible time-series epoching | `04 / Preprocessing` | `Auto-Clean Default`, `Undo Step`, `Cancel Job`, `Run Auto-Cleaning` | Designed (`02 Desktop Flows` + `03 States`) |
| `FR-009`..`FR-010` / `FR-04` | EDA Welch PSD, band ratios, valid time-domain features, Parquet export | `05 / Feature Explorer` | `PSD / Time-Domain / Condition EDA` tabs, `Recompute Features`, `Export Features` | Designed (`02 Desktop Flows`) |
| `FR-011`..`FR-012` / `FR-05` | Protocol/VAS/PSS labels + Subject-disjoint / LOSO split (`INV-04`) | `06 / Datasets & Labels` | `Link VAS/PSS CSV`, `Validate Subject Split`, `Build Dataset Snapshot` | Designed (`02 Desktop Flows`) |
| `FR-013` / `FR-06` | Classical ML + EEGNet CPU/CUDA training workbench | `07 / Models` | `Track A / B` toggle, `CPU / CUDA`, `Cancel Training`, `Train Model` | Designed (`02 Desktop Flows`) |
| `FR-014`..`FR-016` / `FR-07`, `FR-08` | Non-diagnostic guardrail, LOSO results, ONNX parity (`<=1e-5`), `ABSTAIN`, PDF/CSV report | `08 / Results` | `Run Parity Check`, `Export ONNX Bundle`, `Test Local Recording`, `Export Research Report` | Designed (`02 Desktop Flows` + `03 States`) |
| `FR-017` / `FR-09`, `NFR-01`–`06` | Local paths, Python sidecar diagnostics, WebView2 check, privacy toggles | `09 / Settings` | `Verify Sidecar Imports`, `Backup SQLite DB`, `Run Diagnostics` | Designed (`02 Desktop Flows`) |

---

## 10. Pre-Code Gate Sign-Off Checklist (`G1`)

- [x] Canonical root `design.md` updated from `DESIGNLAYOUTING/design(5).md`, aligned with `AGENTS.md` and `DESIGNLAYOUTING/PRD(6).md` (`BRD`).
- [x] `docs/design/figcraft-audit.md` created recording `figcraft-cli 0.18.1` and verified font registry (`0` missing fonts).
- [x] Spec Kit (`specs/003-ui-layout-design.md`) and BMAD-OpenSpec (`openspec/specs/03-ui-layout-design.md`) UI contracts authored.
- [x] `design/tokens.json` (`1,972 B`) and `design/figcraft.variables.json` (`20,270 B`) created and synced with FigCraft variables.
- [x] All 5 FigCraft pages (`00 Foundations`, `01 Components`, `02 Desktop Flows`, `03 States & Empty`, `04 Handoff`) completed and saved in `design/EEG-Research-Workstation.figcraft` (`151,518 B`).
- [x] All 9 primary `1440×900` screens, responsive `1280×720` frame, `00 Foundations`, `01 Components`, `04 Handoff`, and 4 operational state frames (17 PNGs total in `design/exports/`) exported and visually verified via `read_file`.
- [x] User Gate 3 approval recorded before implementing React/Tauri frontend code under `apps/desktop/` (Unlocked on 2026-11-19 for Gate 3 Spec-Driven Implementation).
