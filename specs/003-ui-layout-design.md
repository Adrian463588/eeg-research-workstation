# Spec 003: End-to-End UI/UX Layout & FigCraft Design System

> **Status**: Gate G1 (Design-First Pre-Code Specification — `Spec Kit + BMAD-OpenSpec`)
> **Inputs**: `AGENTS.md`, `DESIGNLAYOUTING/PRD(6).md` (`BRD.md`), `DESIGNLAYOUTING/architecture(2).md`, `design.md`, `specs/requirements.md`, `specs/plan.md`, `d:\SEMESTER13\EEGPROJECT\reference/`.
> **Gate Constraint**: Product UI code under `apps/desktop/` remains paused until all FigCraft screens, component states, and PNG visual QA inspections pass.

---

## 1. End-to-End Flow Scope & Screen Inventory

| Screen ID | Route / Frame Name | Canvas Size | Pipeline Stage | Linked Requirements | Primary CTA |
| --- | --- | --- | --- | --- | --- |
| `UI-01` | `01 / Import` | `1440 × 900` | Raw EEG ingestion & CSV-to-TimeSeries wizard | `FR-001`–`FR-003`, `FR-01`, `INV-01` | `Validate & Import` |
| `UI-02` | `02 / Overview` | `1440 × 900` & `1280 × 720` | Session KPIs, pipeline stepper, live trace & QC bars | `FR-004`, `FR-005`, `FR-02`, `INV-02` | `Open Signal Explorer` |
| `UI-03` | `03 / Signal Explorer` | `1440 × 900` | Multichannel `µV` waveform, montage & event annotations | `FR-005`, `FR-006`, `FR-02`, `NFR-02` | `Open Preprocessing` |
| `UI-04` | `04 / Preprocessing` | `1440 × 900` | Automated data cleaning & `[epochs, ch, samples]` builder | `FR-007`, `FR-008`, `FR-03`, `INV-02` | `Run Auto-Cleaning` |
| `UI-05` | `05 / Feature Explorer` | `1440 × 900` | EDA dashboard (Welch PSD, band ratios, time-domain stats) | `FR-009`, `FR-010`, `FR-04` | `Export Features (Parquet)` |
| `UI-06` | `06 / Datasets & Labels` | `1440 × 900` | Protocol/VAS/PSS labels + subject-disjoint split (`INV-04`) | `FR-011`, `FR-012`, `FR-05`, `INV-04` | `Build Dataset Snapshot` |
| `UI-07` | `07 / Models` | `1440 × 900` | Classical ML & PyTorch/Braindecode EEGNet training workbench | `FR-013`, `FR-06`, `INV-08` | `Train Model` |
| `UI-08` | `08 / Results & ONNX` | `1440 × 900` | LOSO evaluation, ONNX parity (`<=1e-5`), local `ABSTAIN` inference, PDF export | `FR-014`–`FR-016`, `FR-07`, `FR-08`, `INV-05`–`07` | `Export Research Report` |
| `UI-09` | `09 / Settings` | `1440 × 900` | Local workspace paths, Python `.venv`, CPU/CUDA, WebView2 diagnostics | `FR-017`, `FR-09`, `NFR-01`, `NFR-04` | `Run Diagnostics` |

---

## 2. BDD Acceptance Scenarios (Per Screen & State)

### Scenario UI-S01: Raw Multi-Format Import & CSV Time-Series Conversion (`UI-01`)
- **Given** a researcher drops an `.edf`, `.bdf`, `.vhdr`, `.set`, `.fif`, or tabular `.csv`/`.xlsx` EEG file onto `01 / Import`
- **When** the header probe detects either a native neurophysiology container or an unmapped tabular CSV
- **Then** native files show verified container signature, SHA-256 digest, channel count, `sfreq` (`Hz`), and read-only lock toggle; CSV/Excel files enable the right-hand Mapping Wizard requiring explicit timestamp/sample index, EEG columns, voltage unit (`µV`/`mV`/`V`), and `sfreq` (`Hz`) before `Validate & Import` becomes active.

### Scenario UI-S02: Unknown Vendor Binary / Corrupt File Rejection (`State Frame S-ERR-01`)
- **Given** the user selects a proprietary binary or a `.csv` missing `sfreq` / voltage unit
- **When** validation executes
- **Then** the interface renders a high-contrast `QCNotice` error banner (`#F36C70` on `#351B1E`), explains exact missing metadata or unsupported binary header, disables `Validate & Import`, writes zero partial database rows, and suggests standard format export (`.edf` / mapped `.csv`).

### Scenario UI-S03: Overview Dashboard & Responsive Reflow (`UI-02`)
- **Given** an imported recording with verified time-series cache
- **When** viewed at `1440 × 900` or minimum desktop breakpoint `1280 × 720`
- **Then** the fixed left rail (`224 px` / `208 px`), 4 KPI cards (`Recording length`, `Sampling rate`, `EEG channels`, `Flagged intervals`), `Fp1`/`Fp2`/`F3`/`F4` waveform preview, channel quality bars, and annotations timeline remain free of text overlap, horizontal overflow, or clipped tabular numbers.

### Scenario UI-S04: Synchronized Multichannel Signal Explorer (`UI-03`)
- **Given** continuous multichannel data cached in `data/processed/cache/`
- **When** the user toggles channel checkboxes, marks a channel `Bad`, switches gain (`50 µV/div`), or scrubs `TimelineRuler`
- **Then** the signal canvas updates visible tracks with explicit `µV` scaling, highlights flagged intervals (`#E0AF5A`), displays live channel QC (`RMS µV`, flatline/clipping state), and exposes `Open Preprocessing`.

### Scenario UI-S05: Automated Cleaning & Reversible Time-Series Pipeline (`UI-04`) & Loading State (`S-LOAD-01`)
- **Given** the researcher selects `Auto-Clean Research Default` (QC scan, band-pass `1–40 Hz`, notch `50 Hz`, `CAR`, `ICA/EOG`, `4.0 s` / `50%` overlap epoching)
- **When** clicking `Run Auto-Cleaning`
- **Then** the UI transitions to `JobProgress` with live percentage, active MNE step indicator, and an accessible `Cancel Job` control (`S-LOAD-01`), followed by Before-vs-After trace overlay and retained epoch count (`[epochs, channels, samples]`).

### Scenario UI-S06: Exploratory Data Analysis (EDA) & Valid Scientific Metrics (`UI-05`)
- **Given** cleaned time-series epochs and extracted features
- **When** viewing `05 / Feature Explorer` across `Spectral PSD & Bands`, `Time-Domain Stats`, and `Condition EDA`
- **Then** Welch PSD renders with Delta/Theta/Alpha/Beta/Gamma shading and Nyquist clamp badge, Condition EDA compares Baseline vs Stressor, and `FeatureTable` displays only mathematically valid EEG features (`Mean`, `SD`, `RMS`, `Line Length`, `ZCR`, `Hjorth`, `Spectral Entropy`) while explicitly marking HRV/SDNN omitted when ECG/RR data is absent.

### Scenario UI-S07: Leakage-Free Subject-Disjoint Split Enforcement (`UI-06`, `INV-04`)
- **Given** multiple participants (`sub-001`..`sub-024`) with overlapping 4.0 s windows and protocol/PSS labels
- **When** the researcher configures `Leave-One-Subject-Out (LOSO)` or `GroupKFold`
- **Then** the UI locks `Split by subject_id BEFORE overlapping windowing` ON, runs a visual leakage audit displaying `0 shared subjects across splits`, and enables `Build Dataset Snapshot`.

### Scenario UI-S08: Dual-Track Python ML & Deep Learning Workbench (`UI-07`)
- **Given** a snapshot with `[epochs, channels, features]` and `[epochs, channels, samples]`
- **When** the researcher configures Track A (`SVM`, `Random Forest`, `LDA`) or Track B (`EEGNet-v4`) with `CPU Baseline (Offline)` or `Optional CUDA` and seed `42`
- **Then** training progress, fold validation Macro F1, and experiment comparison rows render without locking the UI (`Cancel Training` always available).

### Scenario UI-S09: Evaluation Dashboard, ONNX Parity, `ABSTAIN` Gate & Non-Diagnostic Guardrail (`UI-08`, `S-WARN-01`)
- **Given** a trained model exported to `.onnx` + `pipeline_manifest.json`
- **When** viewing `08 / Results & ONNX` or running local test inference on a corrupted/channel-mismatched recording
- **Then** a persistent amber guardrail banner states **`RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS`** (`INV-07`), ONNX parity displays `max_abs_diff <= 1e-5` pass/fail gate (`INV-06`), and low-quality/mismatched test inputs trigger **`status = ABSTAIN`** (`S-WARN-01`) instead of emitting misleading stress probabilities.

### Scenario UI-S10: Local Settings, Offline Verification & Empty Workspace (`UI-09`, `S-EMPTY-01`)
- **Given** an uninitialized workspace (`S-EMPTY-01`) or open `09 / Settings`
- **When** checking empty overview/explorer states or clicking `Run Diagnostics`
- **Then** empty states avoid synthetic placeholder metrics and route cleanly to `01 / Import`, while `09 / Settings` displays read-only `data/raw` verification, isolated Python `.venv` package status, CPU/CUDA availability, WebView2 readiness, and zero external network activity.

---

## 3. Anti-AI-Slop & Accessibility Acceptance Checklist

- Text contrast ratio `>= 4.5:1` (`#F5F5F6` / `#A5A8B1` / `#80848E` on `#17191E` and `#0B0C0F`).
- Interactive controls minimum `36–40 px` desktop click height (`>= 44 px` target hit area where specified in `design.md`), single primary crimson CTA `#E5484D` per screen.
- Tabular figures (`tnum` / `Cascadia Mono`) on all KPI readouts, timestamps, frequency ticks, and tables.
- Native semantic elements mapped for Stage 3 React implementation (`<nav>`, `<main>`, `<button>`, `<label>`, `<input>`, `<dialog>`, `<table>`, `aria-live="polite"` for `JobProgress` & `QCNotice`).
- Reference `reference/` compliance: UI layouts derived cleanly from verified architecture patterns (`R02 mnelab`, `R03 EEG-EDF-Visualizer`, `R04 skill`, `R06 Chords-LSL-Visualizer`, `R12 EEG-Toolbox`, `R13 EEG-Stress-Classification`); zero code copied from non-commercial/unlicensed repos (`R01`, `R14`).
