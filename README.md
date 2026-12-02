# EEG Research Workstation

[![DevSecOps Guard & CI Verification](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml/badge.svg)](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml)
[![Build & Publish Windows Release](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml/badge.svg)](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml)

**Offline EEG signal processing, quantitative EEG (QEEG), statistical analysis, and research visualization software for Windows 11 x64.**

Developed by **Adrian Syah Abidin**. Designed to support EEG research activities at the **Hypnotic Guided Imagery and Transpersonal Research Studio (HGI Studio)**, Faculty of Psychology, **Universitas Gadjah Mada (UGM)**, Yogyakarta, Indonesia.

> **Research scope notice:** `RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS`. All outputs are intended exclusively for academic research and educational use on previously recorded EEG data. References to HGI Studio and Universitas Gadjah Mada describe the intended laboratory environment and do not imply official institutional ownership, commissioning, clinical certification, or formal endorsement by UGM.

---

## Download & installation

[![Download for Windows](https://img.shields.io/badge/Download_for_Windows-v0.9.0_Installer_(.exe)-E5484D?style=for-the-badge&logo=windows)](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-setup.exe)

**Direct download links (`v0.9.0`):**

| Package | Best for | Download |
| --- | --- | --- |
| Windows Installer (`.exe`) | Standard desktop install with Start Menu and Desktop shortcuts | [**`EEG-Research-Workstation-v0.9.0-win64-setup.exe`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-setup.exe) |
| Offline Portable (`.zip`) | USB drives or lab workstations without running an installer | [**`EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip) |
| SHA-256 Checksums | Verifying file integrity after download | [**`SHA256SUMS.txt`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/SHA256SUMS.txt) |

View release notes in [`CHANGELOG.md`](CHANGELOG.md) or browse all releases on [**GitHub Releases**](https://github.com/Adrian463588/eeg-research-workstation/releases).

### Quick start: Download → Install → Launch → Ready to Use

No terminal commands, Python installation, or manual dependency configuration are needed:

1. **Download:** Click **Download for Windows** above to save `EEG-Research-Workstation-v0.9.0-win64-setup.exe`.
2. **Install:** Double-click the downloaded `.exe` file and follow the setup wizard (`Next -> Install`). The installer sets up the desktop application, the offline Python 3.12 scientific runtime (MNE, SciPy, PyTorch, ONNX Runtime), the bundled PDF User Manual, and Microsoft Edge WebView2 (if not already present on Windows).
3. **Launch:** Open **EEG Research Workstation** from the Desktop or Windows Start Menu shortcut.
4. **Ready to Use:** Import a single EEG recording (`Import EEG`) or scan a multi-participant study folder (`Batch EEG`) completely offline.

### Offline portable option (`.zip`)

For fully offline lab machines that already have Microsoft Edge WebView2 x64 Runtime installed (included by default on Windows 11):

1. Download and extract **`EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip`** to a local writable folder (for example `D:\Tools\EEG-Workstation`).
2. Double-click **`Run-EEG-Workstation.bat`** (or **`eeg-research-workstation.exe`**) to launch immediately without internet access.

### System requirements

- **Operating system:** Windows 11 x64 (or Windows 10 x64 `2009+`)
- **Hardware:** x64 CPU (NVIDIA CUDA is optional and not required)
- **WebView2 runtime:** Pre-installed on Windows 11; handled automatically by the `.exe` installer when absent on Windows 10

---

## Contents

1. [Download & installation](#download--installation)
2. [Academic and research context](#academic-and-research-context)
3. [Developer and acknowledgments](#developer-and-acknowledgments)
4. [Research objectives](#research-objectives)
5. [Key features](#key-features)
6. [Supported EEG file formats](#supported-eeg-file-formats)
7. [Application screenshots](#application-screenshots)
8. [Research workflow](#research-workflow)
9. [User manual and documentation](#user-manual-and-documentation)
10. [Scientific limitations](#scientific-limitations)
11. [Data privacy and security](#data-privacy-and-security)
12. [Architecture and developer verification](#architecture-and-developer-verification)
13. [License and citation](#license-and-citation)

---

## Academic and research context

EEG Research Workstation is a local-first Windows desktop application for post-acquisition electroencephalography (EEG) analysis, built around experimental psychology and psychophysiology study workflows such as recordings exported from 32-channel EEG32 systems.

| Context field | Details |
| --- | --- |
| Research group | Hypnotic Guided Imagery and Transpersonal Research Studio (HGI Studio) |
| Faculty | Faculty of Psychology |
| Institution | Universitas Gadjah Mada (UGM) |
| Location | Yogyakarta, Indonesia |
| Research domain | Experimental psychology, neuroscience, clinical hypnosis research, and quantitative EEG |
| Application scope | Offline post-acquisition EEG research (Windows 11 x64) |

HGI Studio at the Faculty of Psychology UGM conducts research and workshops on integrating clinical hypnosis and neuroscience, including EEG-based observation in psychological studies ([Faculty of Psychology UGM Workshop Report](https://psikologi.ugm.ac.id/integrasi-clinical-hypnosis-dan-neuroscience-eksplorasi-dan-aplikasi-dalam-workshop-hgi-studio/), [UGM Official News](https://ugm.ac.id/id/berita/adakan-lokakarya-fakultas-psikologi-bahas-integrasi-hipnoterapi-klinis-dan-neurosains/)). This software addresses repetitive manual preparation in multi-participant EEG studies. Core steps include verifying EDF/BDF headers, disambiguating paired exports, cleaning and epoching signals with human quality-control sign-off, and aligning Excel condition timestamps. It also supports participant-level statistical tests without pseudoreplication, sensor-space QEEG topographies, and traceable exports for journal papers, undergraduate theses, master's theses, and doctoral dissertations.

---

## Developer and acknowledgments

| Name | Role |
| --- | --- |
| Adrian Syah Abidin | Project Creator and Software Developer |
| Angeline Freshbi Chesa Halim | Intended Laboratory User / Laboratory Assistant |
| Edwin Gandawijaya, M.Psi., Psikolog | Psychologist / Intended Research User |

Adrian Syah Abidin designed, wrote, and maintains the software codebase. Angeline Freshbi Chesa Halim and Edwin Gandawijaya, M.Psi., Psikolog are acknowledged as intended laboratory and psychological research users within HGI Studio, Faculty of Psychology, Universitas Gadjah Mada. Attribution here identifies the intended research users and studio context and does not imply software authorship, code contribution, technical supervision, or formal institutional approval.

---

## Research objectives

- Unify single-recording exploration and multi-participant batch processing inside one offline Windows desktop application.
- Reduce repetitive manual file conversion, EDF/BDF header checks, cleaning steps, and spreadsheet compilation.
- Preserve immutable raw recordings with SHA-256 checksums and append-only quality-control and timeline review logs.
- Enforce statistical and machine-learning safeguards, including participant-level aggregation and subject-disjoint cross-validation splits prior to epoch windowing.
- Generate Welch Power Spectral Density (PSD) estimates and geometry-validated QEEG scalp maps alongside numerical channel tables.
- Produce pseudonymized, reproducible datasets and publication-ready figures (`PNG`, `SVG`, `PDF`, `CSV`, `XLSX`, `Parquet`).

---

## Key features

### Implemented capabilities

- **Single and batch EEG ingestion (`Import EEG`, `Batch EEG`):** Imports individual recordings or scans study folders, `.zip`, and `.rar` archives through a 5-step batch workflow (`Source`, `Overview`, `Participants`, `Configure`, `Review & Start`). Every source file is copied read-only with SHA-256 verification.
- **EEG32 validation and EDF/BDF disambiguation:** Checks binary headers and record counts prior to analysis. Complete files and clean whole-record header count mismatches import directly with clear duration notices, mid-record truncated files require separate partial approval, and unreadable or header-only files remain blocked. Batch scans provide one-click `.bdf` / `.edf` pair selection.
- **Multichannel signal inspection (`Overview`, `Signal Explorer`):** Displays smooth decimated `µV` waveforms (`5 s`, `10 s`, `20 s`), gain controls, montage switches (`As recorded`, `Average Reference`, `Bipolar Longitudinal`), flatline/clipping checks, bad-channel flags, and event annotations.
- **Reversible MNE preprocessing (`Preprocessing`):** Runs a configurable 7-step cleaning stack (Auto QC scan, bad-channel interpolation, `50 Hz` notch filter, zero-phase `1-40 Hz` or `1-45 Hz` band-pass filter, Common Average Reference, EOG-gated FastICA, and epoch windowing) with Before-vs-After visual trace comparisons and Clean EEG ZIP exports.
- **Feature exploration, correlations, and guarded statistics (`Feature Explorer`, `Statistics & EDA`):** Computes Welch PSD (`µV²/Hz` and `%/Hz`), canonical band power, frontal alpha asymmetry (`faa_f4_f3`), EEG time-domain features, channel histograms, `N×N` Pearson and Spearman correlation matrices (`496` unique pairs for 32 channels), and participant-level hypothesis tests (`t`-tests, Mann-Whitney, Wilcoxon, one-way/Welch/repeated-measures ANOVA, MixedLM, Tukey HSD, Holm/FDR-BH/Bonferroni correction) returning `NOT_ESTIMABLE` when label or balance prerequisites are unmet.
- **Excel timeline mapping and human QC sign-off (`Research Workbench`):** Links multi-sheet Excel workbooks (`Time Frame - *.xlsx`) for sample-position condition alignment alongside flat CSV/XLSX metadata tables. Requires explicit human reviewer approval in `QC Review` before unlocking cohort inferential tests and cleaned interval exports.
- **QEEG Brain Mapping and Interactive Explorer (`QEEG Brain Mapping`):** Reviews standard `10-20` / `10-10` scalp coordinates independently from stored reference labels (such as `Fp1-A1`) while keeping unmapped leads (such as `Add_lead1..16`) out of scalp interpolation. Supports anatomical region filters (`Frontal`, `Central`, `Temporal`, `Parietal`, `Occipital`), adaptive spatial modes (`Full Scalp >= 8` channels, `Regional 4-7` channels, discrete `Sensor-Level < 4` channels), `Limited Gamma (30-40 Hz)`, `EEG32` 6-band sub-bands, paired condition comparisons, an interactive time-linked PSD/STFT/overlay explorer with bounded `Brain Movie` playback (`<= 24` windows), and batch multi-participant QEEG with channel-wise cohort grand averages and multi-page PDF reports.
- **Subject-disjoint machine learning and ONNX safeguards (`Datasets & Labels`, `Model Training`, `Model Results`):** Imports bulk CSV/Excel binary, multiclass, or regression targets with mismatch/duplicate audit, enforces leakage-free per-fold imputation/scaling and subject-disjoint splits (`LeaveOneGroupOut` / `StratifiedGroupKFold` / `GroupKFold`) before overlapping windowing (`0` shared subjects), trains offline CPU baselines (`SVM-RBF`, `Random Forest`, `Shrinkage LDA`, `Logistic Regression`, `Ridge`, `SVR-RBF`, `CleanEEGNet` with early stopping), displays Epoch-level and Participant-level metrics (`Macro F1`, `ROC-AUC`, `Brier`, `ECE`, `MAE`, `RMSE`, `R²`), verifies ONNX numerical parity (`<= 1e-5`), and triggers `ABSTAIN` on QC failure or channel mismatch.
- **Evidence-grounded AI Research Assistant (`AI Research Assistant`, `Settings`):** Connects strictly to local Ollama (`127.0.0.1:11434`) or explicitly consented opt-in cloud models (Win32 DPAPI encrypted API key), reading immutable SHA-256 `EvidencePacket` records (`[EV-*]` references) with prompt-injection scrubbing and post-generation numeric/non-diagnostic validation.

### Conditionally gated and deferred features

| Capability | Current status | Prerequisite or constraint |
| --- | --- | --- |
| Normative QEEG Z-scores | Blocked (`BLOCKED — VALIDATED REFERENCE REQUIRED`) | Requires a compatible validated normative EEG reference database (not included). |
| Gamma band (`30-45 Hz`) QEEG | Conditionally restricted | Flagged as limited bandwidth on `1-40 Hz` cleaned data; select `Limited Gamma (30-40 Hz)` or re-clean with the `1-45 Hz` preset. |
| Supervised ML and ANOVA | Guarded (`NOT_ESTIMABLE` / blocked) | Requires approved condition or timeline labels and `>= 2` valid groups/conditions. |
| Live EEG device streaming (`P2`) | Deferred (not active in UI) | Live headset/SDK acquisition is not enabled; post-acquisition file workflows only. |
| CUDA GPU training | Optional | CPU execution is the default offline path across preprocessing, training, and inference. |

---

## Supported EEG file formats

| Extension / Container | Ingestion mode | Handling and validation rules |
| --- | --- | --- |
| `.edf`, `.edf+` | Single and Batch | Native 16-bit EDF header and binary record check (`VALID`, `HEADER_COUNT_MISMATCH`, reviewed `RECOVERABLE_PARTIAL`, or blocked `CORRUPT_UNSUPPORTED`). |
| `.bdf` | Single and Batch | Native 24-bit BioSemi BDF header and record check; recommended choice when resolving paired EEG32 EDF/BDF folders. |
| `.vhdr` (+ `.eeg`, `.vmrk`) | Single | BrainVision header with sidecar `.eeg` and `.vmrk` integrity verification. |
| `.set` (+ `.fdt`) | Single | EEGLAB dataset import with accompanying `.fdt` binary validation when present. |
| `.fif` | Single and Batch | MNE Functional Image File continuous or epoched recording container. |
| `.csv`, `.tsv`, `.xlsx` (time-series) | Single (Wizard) | 50-row preview and explicit column mapping for timestamp/index, EEG channels, voltage unit (`µV`, `mV`, `V`), and sampling rate (`Hz`). |
| `.xlsx` (multi-sheet `Time Frame`) | Batch (`Research Workbench`) | Imported under `Timeline` for sample-position and condition alignment. |
| `.zip`, `.rar` | Batch / Archive | Unpacked safely with member bounds checks; nested archives and vendor companion files (`.dhf`, `.gtr`, `.ifo`) are skipped automatically. |
| Unknown binary / header-only files | Rejected | Blocked cleanly without modifying the workspace database. |

---

## Application screenshots

All captures show verified desktop screens using synthetic or pseudonymized fixtures (`sub-0001`, `synthetic.edf`, `D:/Study/Control_Post`) with zero real participant records.

<table>
  <tr>
    <td width="50%">
      <strong>Workflow Selector &amp; Empty Workspace</strong><br />
      <img src="docs/manual/screenshots/01-welcome-empty.png" alt="Welcome Workflow Selector and Empty State" />
    </td>
    <td width="50%">
      <strong>Overview · Single-Recording Preview</strong><br />
      <img src="docs/manual/screenshots/02-single-workflow.png" alt="Single Recording Session Overview" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Batch EEG · Step 3 Participant Review</strong><br />
      <img src="design/exports/after-batch-step3.png" alt="Batch EEG Step 3 Participant Review and EDF/BDF Disambiguation" />
    </td>
    <td width="50%">
      <strong>Research Workbench · Active Workspace &amp; Checklist</strong><br />
      <img src="docs/manual/screenshots/05-research-workbench.png" alt="Research Workbench Overview and Readiness Checklist" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Interactive QEEG Explorer · Spectrogram &amp; Topomaps</strong><br />
      <img src="design/exports/s12-native-overlay-spectrogram.png" alt="Interactive QEEG Explorer with STFT Spectrogram, Welch PSD, and Topomaps" />
    </td>
    <td width="50%">
      <strong>QEEG · Band-Power Scalp Topographies</strong><br />
      <img src="design/exports/s12-native-topomap.png" alt="QEEG Multi-Band Scalp Topomaps Generated from Synthetic 16-Channel EEG" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Model Results · ONNX Parity &amp; Non-Diagnostic Guard</strong><br />
      <img src="docs/manual/screenshots/07-statistics-models.png" alt="Results Screen with Non-Diagnostic Banner and ONNX Parity Metrics" />
    </td>
    <td width="50%">
      <strong>Offline Help Center &amp; Bundled PDF Manual</strong><br />
      <img src="docs/manual/screenshots/08-help-hub.png" alt="Offline Help Center and Bundled PDF User Manual Dialog" />
    </td>
  </tr>
</table>

---

## Research workflow

The workstation processes post-acquisition EEG recordings (live acquisition is deferred). Two entry paths lead into exploratory analysis, statistical testing, QEEG brain mapping, optional subject-disjoint machine learning, grounded AI interpretation, and local exports.

```mermaid
flowchart TD
    Source(["Post-Acquisition EEG32 / EEG Recording<br/>(Live acquisition deferred)"]) --> Entry{"Analysis Mode"}

    Entry -->|"Single file"| SingleImp["Import EEG & Validation<br/>EDF/BDF/VHDR/SET/FIF/CSV + SHA-256 Lock"]
    Entry -->|"Folder / ZIP / RAR"| Batch1["Batch EEG Steps 1-3<br/>Scan, Overview, EDF/BDF Pair Choice & Exclude"]

    SingleImp -->|"Validated / Reviewed Partial"| SingleExp["Overview & Signal Explorer<br/>Montage, Bad Channels & Event Markers"]
    SingleExp --> SinglePrep["Preprocessing<br/>7-Step MNE Clean & Epochs"]
    SinglePrep --> SingleQC{"Human QC & Channel Review"}

    Batch1 --> BatchRun["Batch EEG Steps 4-5<br/>MNE Auto-Cleaning + Optional Batch QEEG"]
    BatchRun --> RW["Research Workbench<br/>Human QC Review + Optional Excel Time Frame / CSV Labels"]

    SingleQC --> Features["Feature Explorer<br/>Welch PSD & EEG Features"]
    SingleQC --> Stats["Statistics & EDA<br/>32x32 Correlations & Guarded Tests"]
    SingleQC --> QEEG["QEEG Brain Mapping<br/>Montage Review, Region Select & 3 Spatial Modes"]

    RW -->|"QC Included"| CohortStats["Cohort EDA & Participant-Level ANOVA<br/>(NOT_ESTIMABLE if labels/balance absent)"]
    RW -->|"QC Included"| QEEG
    QEEG --> NormGate{"Normative Z-Scores"}
    NormGate -->|"No validated external reference DB"| NormBlocked["BLOCKED — VALIDATED REFERENCE REQUIRED"]

    RW -->|"Verified Condition / Timeline Labels"| Datasets["Datasets & Labels<br/>CSV/XLSX Audit + Participant-Disjoint Split"]
    SingleQC -->|"Verified Labels"| Datasets
    Datasets --> Models["Model Training<br/>Classification / Regression / CleanEEGNet"]
    Models --> Results["Model Results & ONNX Parity<br/>Epoch & Participant Metrics + Parity ≤ 1e-5"]

    Features --> AI["AI Research Assistant<br/>EvidencePacket [EV-*] + Ollama Local / Opt-In Cloud"]
    Stats --> AI
    QEEG --> AI
    Results --> AI

    Features --> Exports["Scientific Research Exports<br/>PNG, SVG, PDF, CSV, XLSX, Parquet, ZIP + SHA-256 Manifests"]
    Stats --> Exports
    CohortStats --> Exports
    QEEG --> Exports
    Results --> Exports
```

### Single recording processing

1. Open `Import EEG`, select a local recording (or map columns and units for `.csv`/`.xlsx`), review file details, and click `Validate & Import`.
2. Inspect signals, montages, bad channels, and event markers in `Overview` and `Signal Explorer`.
3. Configure filters (`50 Hz` notch, `1-40 Hz` or `1-45 Hz` band-pass), CAR, FastICA, and epoch length in `Preprocessing`, then run `Run Auto-Cleaning`.
4. View Welch PSD and extracted features in `Feature Explorer`, run descriptive stats and `32×32` correlations in `Statistics & EDA`, inspect topographies in `QEEG Brain Mapping`, or launch `Interpret results` in `AI Research Assistant`.

### Batch research processing

1. Open `Batch EEG`, select a local cohort folder, `.zip`, or `.rar`, and scan headers read-only (`Step 1` and `Step 2`).
2. In `Step 3`, resolve paired `.bdf` / `.edf` recordings (`Choose BDF` or `Choose EDF`) and exclude unwanted folders.
3. Choose an output directory, cleaning preset, and optional batch QEEG generation in `Step 4`, approve settings in `Step 5`, and start batch processing (`Resume saved batch` supports checkpoint recovery).
4. Click `Continue Research` after completion to open the linked workspace in `Research Workbench`, approve recordings in `QC Review`, and optionally attach condition labels via multi-sheet `Timeline` workbooks or flat CSV/XLSX tables.

### QEEG brain mapping

1. Load an active cleaned recording, completed batch, or `Research Workbench` session.
2. Review electrode locations under a standard `10-20` or `10-10` template, enter a reviewer name, keep unmapped auxiliary leads excluded from scalp interpolation, and approve the montage.
3. Optionally select anatomical regions or open `Interactive QEEG Explorer` to inspect synchronized waveforms, Welch PSD, STFT spectrograms, Raw-vs-Cleaned overlays, and Brain Movies (`<= 24` windows).
4. Generate maps across standard 5-band, `Limited Gamma (30-40 Hz)`, 4-band, or `EEG32` 6-band presets, or batch-process multiple participants in `Batch Results Explorer`.

### Scientific data export

Exports preserve pipeline settings, included/excluded channels, software versions, non-diagnostic banners, and SHA-256 manifests:
- **Single & Interactive QEEG:** `PNG`, `SVG`, `PDF`, `CSV`, `Parquet`, and interval spectra bundles.
- **Batch QEEG Bulk Export:** Structured `participants/<sub_id>/<ses_id>/<rec_id>/` outputs, `cohort_band_power.csv`, `descriptive_statistics.csv`, cohort grand-average topographies, `batch_summary.csv`, `batch_qeeg_manifest.json`, multi-page `batch_report.pdf`, and optional `.zip` archives.
- **Workbench & ML Reports:** Pseudonymized (`P001`, `S001`, `R001`) evidence packs (`tables.xlsx`, `events.tsv`, `retained_features.parquet`), `32×32` correlation/EDA HTML and PDF reports, Clean EEG ZIPs, and verified ONNX model bundles.

---

## User manual and documentation

- **In-App Offline Help & Manual (`F1`):** Press `F1` or click `Help & Manual` inside the application, or read [`docs/manual/USER_MANUAL.md`](docs/manual/USER_MANUAL.md) and [`docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`](docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf).
- **Release History:** [`CHANGELOG.md`](CHANGELOG.md)
- **Verification & Governance Documents:** [`AGENTS.md`](AGENTS.md), [`specs/constitution.md`](specs/constitution.md), [`docs/setup/packaging-offline.md`](docs/setup/packaging-offline.md), [`docs/EEG32_IMPORT_FINAL_VERIFICATION.md`](docs/EEG32_IMPORT_FINAL_VERIFICATION.md), [`docs/SPRINT_14_FINAL_VERIFICATION.md`](docs/SPRINT_14_FINAL_VERIFICATION.md)

---

## Scientific limitations

1. **Academic research scope only:** This software is not a cleared or clinically validated medical device and must not guide clinical diagnosis or treatment.
2. **Post-acquisition operation:** Analysis runs strictly on stored EEG files exported from recording hardware; live acquisition is disabled.
3. **Sensor-space QEEG interpretation:** Topographic maps interpolate Welch spectral power across reviewed scalp sensor locations (`standard_1020` / `standard_1005` head projection) and do not perform cortical source localization or inverse tomography.
4. **Reference database requirement for Z-scores:** Normative Z-score computation stays blocked unless paired with an external validated reference database.
5. **Filter passband constraints:** When preprocessing applies a `1-40 Hz` band-pass filter, full `30-45 Hz` Gamma power cannot be assumed valid across `40-45 Hz` (`LIMITED_BANDWIDTH`); researchers should select `Limited Gamma (30-40 Hz)` or re-clean with the `1-45 Hz` preset.
6. **Hypothesis testing guards:** Correlation matrices reflect linear or monotonic sensor-space associations rather than directed neural connectivity, and statistical inference requires explicit condition labels and balanced participant observations (`NOT_ESTIMABLE` otherwise). Scientific conclusions remain the responsibility of qualified researchers.

---

## Data privacy and security

Security and local data sovereignty controls are defined in [`SECURITY.md`](SECURITY.md) and [`specs/constitution.md`](specs/constitution.md):

- **Zero external network calls:** Signal processing, statistics, model training, and ONNX inference operate 100% locally without cloud telemetry.
- **Immutable raw recordings:** Imported EEG files are stored as read-only copies verified by SHA-256 (`data/raw/`), with QC and timeline sign-offs recorded in an append-only local SQLite ledger (`database/research.sqlite`).
- **Repository hygiene:** Raw/cleaned EEG files (`.edf`, `.bdf`, `.fif`, `.vhdr`, `.set`, `.parquet`), participant records, local databases, `.venv`, credentials, build outputs (`target/`), and upstream study references (`reference/`) are blocked from Git commits via `.gitignore`, `.githooks/pre-commit`, and [`scripts/check-git-hygiene.sh`](scripts/check-git-hygiene.sh).
- **Runtime isolation & pseudonymization:** File access blocks `..` directory traversal and UNC network shares; research exports replace identifiers with pseudonyms (`P001`, `S001`, `R001`).

---

## Architecture and developer verification

EEG Research Workstation uses a three-layer modular monolith (`Tauri v2` + `React 19` + `TypeScript 5.8` + `Tailwind CSS 4.1` UI; `Rust` control plane with `rusqlite` SQLite WAL 19-table ledger; isolated `Python 3.12` worker with `MNE`, `SciPy`, `statsmodels`, `scikit-learn`, `PyTorch`, `Braindecode`, and `ONNX Runtime`).

```mermaid
flowchart TD
    subgraph Layer1["Desktop UI (apps/desktop)"]
        UI["React 19 + TypeScript + Tailwind<br/>13 Navigation Routes"] <--> IPC["Tauri v2 IPC & Progress Events"]
    end

    subgraph Layer2["Rust Control Plane (crates/core & apps/desktop/src-tauri)"]
        JM["Async JobManager"] --- SB["Path Sandbox & SHA-256 Lock"]
        SB --- DB["SQLite WAL Ledger (19 Tables)"]
        DB --- SC["JSONL SidecarRunner"]
    end

    subgraph Layer3["Python 3.12 Worker (python/eeg_worker)"]
        MNE["MNE + edfio + rarfile"] ~~~ SCI["SciPy + statsmodels + Matplotlib"]
        SCI ~~~ ML["scikit-learn + PyTorch + ONNX Runtime"]
    end

    Layer1 <--> Layer2
    Layer2 <--> Layer3
```

### Local build & verification (contributors)

```powershell
# 1. Sync Python 3.12 environment and install frontend dependencies
uv sync --project python/eeg_worker --locked
npm --prefix apps/desktop ci
powershell -ExecutionPolicy Bypass -File .\scripts\install-git-hooks.ps1

# 2. Run verification suites (Python lint & tests, TypeScript & Vitest, Rust workspace)
.\python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501
.\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -q --tb=short
npm --prefix apps/desktop run typecheck
npm --prefix apps/desktop test
cargo test --workspace --locked

# 3. Build self-contained Windows NSIS installer, offline portable ZIP, and SHA256SUMS.txt
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython
```

---

## License and citation

This repository is licensed under the **GNU General Public License v3.0 (`GPL-3.0-only`)**. See [`LICENSE`](LICENSE) for the complete legal text. Under GPL v3, anyone may study, modify, and redistribute the software provided derivative works remain licensed under GPL v3 without turning proprietary.

The author maintains and publishes this project specifically for individual learning, academic education, and non-commercial, non-diagnostic scientific research. Institutional partnerships or alternative licensing inquiries may be directed to the repository owner ([`@Adrian463588`](https://github.com/Adrian463588)).

### Citation

If you use EEG Research Workstation in an academic study, thesis, or publication, cite the software as:

```bibtex
@software{abidin2026eegworkstation,
  author       = {Abidin, Adrian Syah},
  title        = {{EEG Research Workstation}: Offline Post-Acquisition EEG Signal Processing, Quantitative EEG, and Statistical Analysis Desktop Application},
  year         = {2026},
  version      = {0.9.0},
  url          = {https://github.com/Adrian463588/eeg-research-workstation},
  note         = {Windows 11 x64 offline research software designed to support EEG research at HGI Studio, Faculty of Psychology, Universitas Gadjah Mada}
}
```
