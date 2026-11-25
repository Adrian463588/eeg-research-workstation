# EEG Research Workstation

[![DevSecOps Guard & CI Verification](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml/badge.svg)](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml)
[![Build & Publish Windows Release](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml/badge.svg)](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml)

**Offline EEG signal processing, quantitative EEG (QEEG), statistical analysis, and research visualization software for Windows 11 x64.**

Developed by **Adrian Syah Abidin**. Designed to support EEG research activities at the **Hypnotic Guided Imagery and Transpersonal Research Studio (HGI Studio)**, Faculty of Psychology, **Universitas Gadjah Mada (UGM)**, Yogyakarta, Indonesia.

> **Research scope notice:** `RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS`. All outputs are intended exclusively for academic research and educational use on previously recorded EEG data. References to HGI Studio and Universitas Gadjah Mada describe the intended laboratory environment and do not imply official institutional ownership, commissioning, clinical certification, or formal endorsement by UGM.

---

## Contents

1. [Academic and research context](#academic-and-research-context)
2. [Developer and acknowledgments](#developer-and-acknowledgments)
3. [Research objectives](#research-objectives)
4. [Key features](#key-features)
5. [Supported EEG file formats](#supported-eeg-file-formats)
6. [Application screenshots](#application-screenshots)
7. [Research workflow](#research-workflow)
8. [System architecture](#system-architecture)
9. [Technology stack](#technology-stack)
10. [Installation and latest Windows release](#installation-and-latest-windows-release)
11. [User manual and documentation](#user-manual-and-documentation)
12. [Scientific limitations](#scientific-limitations)
13. [Data privacy and security](#data-privacy-and-security)
14. [Testing and reproducibility](#testing-and-reproducibility)
15. [License and citation](#license-and-citation)

---

## Academic and research context

EEG Research Workstation is a local-first Windows desktop application for post-acquisition electroencephalography (EEG) analysis, built specifically around experimental psychology and psychophysiology study workflows such as recordings exported from 32-channel EEG32 systems.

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
- Reduce repetitive manual file conversion, EDF/BDF header checks, cleaning scripts, and spreadsheet compilation.
- Preserve immutable raw files with SHA-256 checksums and append-only quality-control and timeline review logs.
- Enforce statistical and machine-learning safeguards, including participant-level aggregation and subject-disjoint cross-validation splits prior to epoch windowing.
- Generate Welch Power Spectral Density (PSD) estimates and geometry-validated QEEG scalp maps alongside numerical channel tables.
- Produce pseudonymized, reproducible datasets and publication-ready figures (`PNG`, `SVG`, `PDF`, `CSV`, `XLSX`, `Parquet`).

---

## Key features

Capabilities below reflect verified implementation on the `main` branch (`v0.8.0` codebase) and separate completed features from gated or deferred modules.

### Implemented capabilities

- **Single and batch EEG ingestion (`01 Import`, `Batch EEG`):** Imports single recordings (`.edf`, `.bdf`, `.vhdr`, `.set`, `.fif`, mapped `.csv`/`.tsv`/`.xlsx`, `.rar`) or scans study folders, `.zip`, and `.rar` archives in a 5-step batch workflow (`Source`, `Overview`, `Participants`, `Configure`, `Review & Start`). Every ingested source is copied read-only into local workspace storage with SHA-256 verification.
- **EEG32 recording validation and EDF/BDF disambiguation:** Inspects binary headers and record counts before MNE loading (`python/eeg_worker/importer.py`). Complete files (`VALID`) and clean whole-record count mismatches with zero trailing bytes (`HEADER_COUNT_MISMATCH`) import directly with clear duration metadata; mid-record truncations (`RECOVERABLE_PARTIAL`) require explicit researcher review and separate storage; unparseable or header-only files (`CORRUPT_UNSUPPORTED`) remain blocked. Batch reviews provide one-click `.bdf` / `.edf` pair selection.
- **Multichannel signal inspection and quality control (`02 Overview`, `03 Signal Explorer`):** Displays decimated min-max `µV` waveforms across `5 s`, `10 s`, and `20 s` windows, gain controls, montage switches (`As recorded`, `Average Reference`, `Bipolar Longitudinal`), flatline/clipping/NaN checks, per-channel bad flags, and SQLite event annotations.
- **Reversible MNE preprocessing (`04 Preprocessing`):** Runs a configurable 7-step MNE pipeline (`Auto QC Scan`, spherical spline interpolation when coordinates exist, `50 Hz` notch filter, zero-phase Hamming FIR band-pass `1-40 Hz` default or `1-45 Hz` `gamma_45` preset, Common Average Reference when derivations allow, EOG-gated FastICA, and epoch windowing to `[epochs, channels, samples]`), with Before-vs-After trace comparisons and Clean EEG Package ZIP exports.
- **Exploratory analysis, correlations, and guarded statistics (`05 Feature Explorer`, `06 Statistics & EDA`):** Computes cached Welch PSD (`µV²/Hz` and `%/Hz`), canonical band power, frontal alpha asymmetry (`faa_f4_f3`), and EEG time-domain metrics (`mean`, `sd`, `var`, `rms`, `ptp`, `line_length`, `zcr`, Hjorth parameters). Computes channel distributions, `N×N` Pearson and Spearman correlation matrices (`496` unique pairs for 32 channels, marking zero-variance channels and non-causal sensor-space limits), and participant-level inferential tests (`statistics.py`: one-sample `t`, Welch `t`, paired `t`, Mann-Whitney, Wilcoxon, one-way/Welch/repeated-measures ANOVA, MixedLM, Tukey HSD, Holm/FDR-BH/Bonferroni correction) returning `NOT_ESTIMABLE` when group balance, level count, or variance rules fail.
- **Excel timeline mapping and human QC sign-off (`Research Workbench`):** Reads multi-sheet Excel workbooks (`Time Frame - *.xlsx`) for participant/sample-position condition alignment alongside flat CSV/XLSX condition metadata tables. Requires explicit human reviewer sign-off in `QC Review` before unlocking cohort inferential statistics and cleaned condition exports.
- **QEEG Brain Mapping and Interactive Explorer (`QEEG Brain Mapping`):** Separates standard `10-20` / `10-10` scalp position review from stored electrical reference labels (such as `Fp1-A1`) and excludes unmapped leads (such as `Add_lead1..16`) from scalp interpolation while retaining their numeric power tables. Supports selective channel subsets and anatomical presets (`Frontal`, `Central`, `Temporal`, `Parietal`, `Occipital`), three spatial modes (`Full Scalp >= 8` channels, `Regional 4-7` channels, discrete `Sensor-Level < 4` channels), passband-aware `Limited Gamma` (`30-40 Hz`), `EEG32` 6-band sub-bands (`Delta`, `Theta`, `Alpha1`, `Alpha2`, `Beta1`, `Beta2`), paired condition/session maps, an interactive signal/STFT/PSD/overlay explorer with bounded `Brain Movie` playback (`<= 24` measured windows), and batch multi-participant QEEG execution with channel-wise cohort grand averages and multi-page `batch_report.pdf` bundles.
- **Subject-disjoint machine learning and ONNX verification (`07 Datasets & Labels`, `08 Models`, `09 Results`):** Attaches verified protocol or Perceived Stress Scale (PSS) labels, enforces `LeaveOneGroupOut` / `GroupKFold` splits grouped by `participant_id` before overlapping windowing (`0` shared subjects), trains offline CPU baselines (`SVM-RBF`, `Random Forest`, `Shrinkage LDA`, `Logistic Regression`, PyTorch `CleanEEGNet`), verifies ONNX Runtime numerical parity (`max_abs_diff <= 1e-5`), and triggers `ABSTAIN` on QC failure or channel-order mismatch.

### Conditionally gated and deferred features

| Capability | Current status | Prerequisite or constraint |
| --- | --- | --- |
| Normative QEEG Z-scores | Blocked (`BLOCKED — VALIDATED REFERENCE REQUIRED`) | Requires a compatible validated normative EEG reference database (not included). |
| Gamma band (`30-45 Hz`) QEEG | Conditionally restricted | Flagged as limited bandwidth on `1-40 Hz` cleaned data; use `Limited Gamma (30-40 Hz)` or `gamma_45` preprocessing. |
| Supervised ML and ANOVA | Guarded (`NOT_ESTIMABLE` / blocked) | Requires approved condition or timeline labels and `>= 2` valid groups/conditions. |
| Live EEG device streaming (`P2`) | Deferred (not active in UI) | `DeferredHardwareAdapter` exists in `crates/core/src/acquisition.rs`; live headset hardware/SDK acquisition is not enabled. |
| CUDA GPU training | Optional (`--prefer-cuda`) | CPU execution is the verified default path across preprocessing, PyTorch training, and ONNX Runtime. |

---

## Supported EEG file formats

| Extension / Container | Ingestion mode | Handling and validation rules |
| --- | --- | --- |
| `.edf`, `.edf+` | Single and Batch | Native 16-bit EDF header and binary record check (`VALID`, `HEADER_COUNT_MISMATCH`, reviewed `RECOVERABLE_PARTIAL`, or blocked `CORRUPT_UNSUPPORTED`). |
| `.bdf` | Single and Batch | Native 24-bit BioSemi BDF header and record check; prioritized option during paired EEG32 EDF/BDF batch disambiguation. |
| `.vhdr` (+ `.eeg`, `.vmrk`) | Single | BrainVision header with sidecar `.eeg` and `.vmrk` integrity check. |
| `.set` (+ `.fdt`) | Single | EEGLAB dataset import via MNE with accompanying `.fdt` check when external binary floats are present. |
| `.fif` | Single and Batch | MNE Functional Image File continuous or epoched tensor container. |
| `.csv`, `.tsv`, `.xlsx` (time-series) | Single (Wizard) | 50-row preview and explicit column mapping for timestamp/index, EEG channels, voltage unit (`µV`, `mV`, `V`), and sampling rate (`Hz`). |
| `.xlsx` (multi-sheet `Time Frame`) | Batch (`Research Workbench`) | Imported under `Timeline` for sample-position and condition alignment (not loaded as raw time series). |
| `.zip`, `.rar` | Batch / Archive | Unpacked via safe member bounds checks (`WinRAR UnRAR.exe` or Windows `tar.exe` for supported RAR archives); nested archives and `.dhf`/`.gtr`/`.ifo` vendor companions skipped safely. |
| Unknown binary / header-only files | Rejected | Blocked without writing to SQLite; users are prompted to export a supported format. |

---

## Application screenshots

All captures below show verified desktop views using synthetic or pseudonymized fixtures (`sub-0001`, `synthetic.edf`, `D:/Study/Control_Post`) with zero real participant records.

<table>
  <tr>
    <td width="50%">
      <strong>Workflow Selector &amp; Empty Workspace</strong><br />
      <img src="docs/manual/screenshots/01-welcome-empty.png" alt="Welcome Workflow Selector and Empty State" />
    </td>
    <td width="50%">
      <strong>02 Overview · Single-Recording Preview</strong><br />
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
      <strong>09 Results · ONNX Parity &amp; Non-Diagnostic Guard</strong><br />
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

The workstation operates strictly post-acquisition (live hardware streaming is deferred). Two entry paths converge on quality-controlled exploratory analysis, statistical testing, QEEG brain mapping, optional subject-disjoint ML, and local research exports.

```mermaid
flowchart TD
    Source(["Post-Acquisition EEG32 / EEG Recording<br/>(Live acquisition P2 deferred)"]) --> Entry{"Analysis Mode"}

    Entry -->|"Single file"| SingleImp["01 Import & Validation<br/>EDF/BDF/VHDR/SET/FIF/CSV + SHA-256 Read-Only Lock"]
    Entry -->|"Folder / ZIP / RAR"| Batch1["Batch EEG Steps 1-3<br/>Scan, Overview, EDF/BDF Pair Choice & Exclude"]

    SingleImp -->|"VALID / HEADER_COUNT_MISMATCH / Reviewed Partial"| SingleExp["02 Overview & 03 Signal Explorer<br/>Montage, Bad Channels & Event Markers"]
    SingleExp --> SinglePrep["04 Preprocessing<br/>7-Step MNE Clean & Epochs"]
    SinglePrep --> SingleQC{"Human QC & Channel Review"}

    Batch1 --> BatchRun["Batch EEG Steps 4-5<br/>MNE Auto-Cleaning + Optional Batch QEEG"]
    BatchRun --> RW["Research Workbench<br/>Human QC Review + Optional Excel Time Frame / CSV Labels"]

    SingleQC --> Features["05 Feature Explorer<br/>Welch PSD & EEG Features"]
    SingleQC --> Stats["06 Statistics & EDA<br/>32x32 Correlations & Guarded Tests"]
    SingleQC --> QEEG["QEEG Brain Mapping<br/>Montage Review, Region Select & 3 Spatial Modes"]

    RW -->|"QC Included"| CohortStats["Cohort EDA & Participant-Level ANOVA<br/>(NOT_ESTIMABLE if labels/balance absent)"]
    RW -->|"QC Included"| QEEG
    QEEG --> NormGate{"Normative Z-Scores"}
    NormGate -->|"No validated external reference DB"| NormBlocked["BLOCKED — VALIDATED REFERENCE REQUIRED"]

    RW -->|"Verified Condition / Timeline Labels"| Datasets["07 Datasets & Labels<br/>Participant-Disjoint LOSO / GroupKFold Split"]
    SingleQC -->|"Verified Labels"| Datasets
    Datasets --> Models["08 Models Workbench<br/>SVM / RF / LDA / CleanEEGNet (CPU Baseline)"]
    Models --> Results["09 Results & ONNX Parity<br/>max_abs_diff ≤ 1e-5 & ABSTAIN Guard"]

    Features --> Exports["Scientific Research Exports<br/>PNG, SVG, PDF, CSV, XLSX, Parquet, ZIP + SHA-256 Manifests"]
    Stats --> Exports
    CohortStats --> Exports
    QEEG --> Exports
    Results --> Exports
```

### Single recording processing

1. Open `01 Import`, select a local recording (or map columns/units for `.csv`/`.xlsx`), review header integrity, and run `Validate & Import`.
2. Inspect channels and protocol markers in `02 Overview` and `03 Signal Explorer`.
3. Configure filters (`50 Hz` notch, `1-40 Hz` or `1-45 Hz` `gamma_45` band-pass), CAR, EOG-gated FastICA, and epoch length in `04 Preprocessing`, then execute `Run Auto-Cleaning`.
4. Review Welch PSD and tabular EEG features in `05 Feature Explorer`, inspect channel distributions and `32×32` correlations in `06 Statistics & EDA`, or transition directly to `QEEG Brain Mapping`.

### Batch research processing

1. Open `Batch EEG`, point to a local cohort directory, `.zip`, or `.rar`, and scan headers read-only (`Step 1` and `Step 2`).
2. In `Step 3`, resolve paired `.bdf` / `.edf` acquisitions (`Choose BDF` or `Choose EDF`), exclude unwanted folders, and verify `Ready` / `Header Notice` status indicators.
3. Set an external output directory, choose preprocessing presets or batch QEEG options in `Step 4`, approve settings in `Step 5`, and execute background batch processing (`Resume saved batch` supports checkpoint recovery).
4. Click `Continue Research` on completion to open the SHA-256-linked workspace in `Research Workbench`, approve passing recordings in `QC Review`, and optionally attach condition labels via multi-sheet `Timeline` (`Time Frame - *.xlsx`) or flat `Metadata` CSV/XLSX.

### QEEG brain mapping

1. Choose an active cleaned recording, a completed batch, or a `Research Workbench` session.
2. Open electrode mapping review, assign a standard `10-20` or `10-10` template if digitized head coordinates are incomplete, record the reviewer name, keep unmapped `Add_lead` channels excluded from scalp interpolation, and approve the mapping.
3. Optionally select anatomical regions (`Frontal`, `Central`, `Temporal`, `Parietal`, `Occipital`) or open `Interactive QEEG Explorer` to inspect time-linked STFT spectrograms, Welch PSD curves, Raw-vs-Cleaned overlays, dual cursors, and bounded Brain Movies (`<= 24` windows).
4. Generate maps across `5-band`, passband-safe `Limited Gamma (30-40 Hz)`, `4-band`, or `EEG32 6-band` presets, or batch-process all eligible participants via `Batch Results Explorer`.

### Scientific data export

Export bundles record exact pipeline settings, channel inclusions/exclusions, software versions, non-diagnostic banners, and SHA-256 digests (`manifest.json` / `SHA256SUMS.txt`):

- **Per-recording & Interactive QEEG:** `PNG`, `SVG`, `PDF`, `CSV`, `Parquet`, and interval spectral bundles.
- **Batch QEEG Bulk Export (`ExportModal`):** Structured `participants/<sub_id>/<ses_id>/<rec_id>/` directories, `cohort_band_power.csv`, `descriptive_statistics.csv`, channel-wise cohort grand-average topomaps, `batch_summary.csv`, `batch_qeeg_manifest.json`, multi-page `batch_report.pdf`, and optional `.zip` archives.
- **Workbench & Modeling Reports:** Pseudonymized (`P001`, `S001`, `R001`) evidence packs (`tables.xlsx`, `events.tsv`, `retained_features.parquet`), `32×32` correlation/EDA HTML and PDF reports, Clean EEG ZIPs, and verified ONNX model bundles (`model.onnx` + `pipeline_manifest.json`).

---

## System architecture

The desktop workstation follows a local modular-monolith architecture split into three isolated layers over typed local IPC (`<= 64 KB` JSON control messages; signal tensors and tables pass via disk paths in `FIF`, `EDF`, `Parquet`, `CSV`, and `NPY`):

```mermaid
flowchart TD
    subgraph Layer1["Desktop UI (apps/desktop)"]
        UI["React 19 + TypeScript 5.8 + Tailwind CSS v4<br/>13 Navigation Routes"] <--> IPC["Tauri v2 IPC & Progress Events"]
    end

    subgraph Layer2["Rust Control Plane (crates/core & apps/desktop/src-tauri)"]
        JM["Async JobManager & Watchdog"] --- SB["Path Canonicalization Sandbox<br/>SHA-256 Read-Only Lock"]
        SB --- DB["SQLite WAL Ledger (19 Tables)"]
        DB --- SC["Direct JSONL SidecarRunner (Zero Shell)"]
    end

    subgraph Layer3["Python 3.12 Scientific Worker (python/eeg_worker)"]
        MNE["MNE + edfio + rarfile<br/>Validation, Batch & Clean"] ~~~ SCI["SciPy + statsmodels + Matplotlib<br/>Welch PSD, EDA, ANOVA & QEEG"]
        SCI ~~~ ML["scikit-learn + PyTorch + ONNX Runtime<br/>LOSO Training, Parity ≤ 1e-5 & ABSTAIN"]
    end

    Layer1 <--> Layer2
    Layer2 <--> Layer3
```

### Repository layout

```text
EEGPROJECT/
├── .githooks/                    # Local pre-commit guard blocking private data, secrets, and reference/
├── .github/workflows/            # devsecops.yml (CI hygiene, Ruff, Pytest, Vitest, Cargo) & release.yml
├── apps/desktop/
│   ├── src/                      # React 19 screens, Batch 5-step wizard, QEEG explorer/modals, Vitest suite
│   └── src-tauri/                # Tauri v2 desktop host, Windows bundle config, IPC commands (lib.rs, qeeg.rs)
├── crates/core/
│   ├── migrations/               # SQLite WAL schemas (001_init.sql 12 tables, 002_statistics_eda.sql 7 tables)
│   ├── src/                      # storage, sidecar, jobs, inference guardrails, deferred P2 acquisition
│   └── tests/                    # Rust core integration, sandbox, and streaming tests
├── python/eeg_worker/            # uv-locked Python 3.12 scientific worker (cli.py, importer.py, qeeg*.py, etc.)
├── design/                       # FigCraft master assets, tokens.json, and rendered exports
├── docs/                         # User manual (Markdown + PDF), packaging guide, audits, verification reports
├── scripts/                      # install-latest.ps1, package-windows.ps1, run-workstation.ps1, hygiene check
├── specs/                        # Spec Kit & BMAD specifications, invariants, and test evidence
├── tests/                        # Pytest verification suite (import integrity, DSP parity, LOSO, ONNX, QEEG)
├── AGENTS.md                     # Engineering governance and verification gates
├── CHANGELOG.md                  # Release history
├── LICENSE                       # GNU General Public License v3.0
└── SECURITY.md                   # Security and research data isolation policy
```

---

## Technology stack

| Layer | Technologies (`Cargo.toml`, `package.json`, `python/eeg_worker/pyproject.toml`, `uv.lock`) |
| --- | --- |
| Desktop shell | `Tauri v2` (`tauri-cli 2.12.6`), Rust (`edition = "2024"`, `rustc 1.100.0` MSVC) |
| Frontend UI | `React 19.2`, `TypeScript 5.8`, `Tailwind CSS 4.1`, `Vite 7.1`, `Lucide React` |
| Persistence | `rusqlite` SQLite WAL ledger (`19` tables across `001_init.sql` and `002_statistics_eda.sql`) |
| Scientific Python (`3.12.13`) | `mne 1.13.2`, `edfio 0.4.18`, `pyedflib 0.1.42`, `numpy 2.5.5`, `scipy 1.18.1`, `pandas 3.1.1`, `pyarrow 26.0.1`, `statsmodels`, `matplotlib`, `openpyxl`, `rarfile 4.2` |
| Machine learning & ONNX | `scikit-learn 1.9.1`, `torch 2.15.0`, `braindecode 2.0.0`, `onnx 1.23.2`, `onnxruntime 1.32.0`, `skl2onnx 1.20.0` |
| Testing & linting | `Vitest 4.1` + `axe-core` (WCAG 2.2 AA), `Pytest 9.2`, `Ruff 0.17.5`, `cargo test` |

---

## Installation and latest Windows release

> **Version and release status (verified via GitHub CLI):**
> - **Current codebase version (`main`):** `0.8.0` ([`apps/desktop/package.json`](apps/desktop/package.json), [`CHANGELOG.md`](CHANGELOG.md)).
> - **Latest published GitHub Release:** [`v0.6.0`](https://github.com/Adrian463588/eeg-research-workstation/releases/tag/v0.6.0) (*Guided Research & Offline Manual*, published `2026-11-22`). Tag `v0.8.0` has not yet been pushed to publish a `v0.8.0` GitHub Release binary; Windows x64 `v0.8.0` build artifacts (`EEG-Research-Workstation-v0.8.0-win64-setup.exe`, `EEG-Research-Workstation-v0.8.0-win64-portable.zip`, `SHA256SUMS.txt`) are verified locally under `target/release/bundle/`.

### System requirements

- **Operating system:** Windows 11 x64 (or Windows 10 x64 `2009+`)
- **Runtime prerequisite:** Microsoft Edge WebView2 x64 Runtime (`tauri.conf.json` sets `webviewInstallMode.type = "skip"` so offline builds never pull installers from Microsoft CDNs at build time)
- **Hardware:** x64 CPU (default baseline execution; NVIDIA CUDA is optional and not required)

### Option 1: Download published release (`v0.6.0` on GitHub Releases)

1. Open [**GitHub Releases (`latest`)**](https://github.com/Adrian463588/eeg-research-workstation/releases/latest) or go directly to release [`v0.6.0`](https://github.com/Adrian463588/eeg-research-workstation/releases/tag/v0.6.0):
   - [**`EEG-Research-Workstation-v0.6.0-win64-offline-portable.zip`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.6.0/EEG-Research-Workstation-v0.6.0-win64-offline-portable.zip) (`~400 MB`, includes compiled desktop executable, bundled Python `3.12` scientific runtime, and offline PDF manual; extract to a local folder and launch `Run-EEG-Workstation.bat`).
   - [**`EEG-Research-Workstation-v0.6.0-win64-setup.exe`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.6.0/EEG-Research-Workstation-v0.6.0-win64-setup.exe) (`~4.5 MB`, Windows NSIS installer; requires running `run-workstation.ps1` inside the installation directory on first setup to provision the Python environment).
   - [**`SHA256SUMS.txt`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.6.0/SHA256SUMS.txt) (`SHA-256` verification manifest).

### Option 2: Collaborator PowerShell installer (`gh` CLI)

For repository collaborators authenticated with GitHub CLI (`gh auth login`), [`scripts/install-latest.ps1`](scripts/install-latest.ps1) downloads the latest published release, verifies `SHA256SUMS.txt`, extracts to `%LOCALAPPDATA%\EEG-Research-Workstation`, creates a Desktop shortcut, and runs the workstation:

```powershell
gh repo clone Adrian463588/eeg-research-workstation
cd eeg-research-workstation
powershell -ExecutionPolicy Bypass -File .\scripts\install-latest.ps1
```

### Option 3: Build `v0.8.0` Windows packages locally from `main`

To run directly from source or package the current `v0.8.0` release locally (`target/release/bundle/`):

```powershell
# 1. Sync Python 3.12 scientific dependencies
uv sync --project python/eeg_worker --locked

# 2. Install desktop frontend packages and activate pre-commit hygiene hooks
npm --prefix apps/desktop ci
powershell -ExecutionPolicy Bypass -File .\scripts\install-git-hooks.ps1

# 3. Build Windows NSIS installer and offline portable ZIP (with bundled Python)
powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython
```

### Known release limitations

- The packaged `v0.8.0` desktop runtime has been exercised natively on Windows (`docs/EEG32_IMPORT_FINAL_VERIFICATION.md`, `docs/SPRINT_14_FINAL_VERIFICATION.md`), while an isolated clean-VM GUI install check of the NSIS `.exe` installer remains marked `NOT RUN`.
- Machines without Microsoft Edge WebView2 Runtime must install Microsoft's x64 WebView2 redistributable separately when deploying in air-gapped environments (see [`docs/setup/packaging-offline.md`](docs/setup/packaging-offline.md)).

---

## User manual and documentation

- **Bundled User Manual:** Available inside the application via `Help & Manual` (`F1`) or directly at [`docs/manual/USER_MANUAL.md`](docs/manual/USER_MANUAL.md) and [`docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`](docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf) *(covers `v0.6.0` base workflows; Sprint 11-14 additions appear in `CHANGELOG.md` and the verification reports below)*.
- **Changelog & Release History:** [`CHANGELOG.md`](CHANGELOG.md)
- **Engineering & Architecture Specs:** [`AGENTS.md`](AGENTS.md), [`specs/constitution.md`](specs/constitution.md), [`design.md`](design.md), [`docs/setup/packaging-offline.md`](docs/setup/packaging-offline.md), [`docs/setup/toolchain-audit.md`](docs/setup/toolchain-audit.md)
- **Verification Reports:** [`docs/EEG32_IMPORT_FINAL_VERIFICATION.md`](docs/EEG32_IMPORT_FINAL_VERIFICATION.md), [`docs/SPRINT_13_QEEG_FINAL_VERIFICATION.md`](docs/SPRINT_13_QEEG_FINAL_VERIFICATION.md), [`docs/SPRINT_14_FINAL_VERIFICATION.md`](docs/SPRINT_14_FINAL_VERIFICATION.md)

---

## Scientific limitations

1. **Academic research scope only:** This software is not a cleared or clinically validated medical device and must not guide clinical diagnosis or treatment.
2. **Post-acquisition operation:** Analysis runs strictly on stored EEG files exported from recording hardware; live acquisition (`P2`) is not active.
3. **Sensor-space QEEG interpretation:** Topographic maps interpolate Welch spectral power across reviewed scalp sensor locations (`standard_1020` / `standard_1005` head projection) and do not perform cortical source localization or inverse tomography.
4. **Reference database requirement for Z-scores:** Normative Z-score computation stays blocked unless paired with an external validated reference database.
5. **Filter passband constraints:** When preprocessing applies a `1-40 Hz` band-pass filter, full `30-45 Hz` Gamma power cannot be assumed valid across `40-45 Hz` (`LIMITED_BANDWIDTH`); researchers should select `Limited Gamma (30-40 Hz)` or re-clean with the `1-45 Hz` (`gamma_45`) preset.
6. **Hypothesis testing guards:** Correlation matrices reflect linear or monotonic sensor-space associations rather than directed neural connectivity, and statistical inference requires explicit condition labels and adequate balanced observations (`NOT_ESTIMABLE` otherwise). Scientific conclusions remain the responsibility of qualified researchers.

---

## Data privacy and security

Security and local data sovereignty controls are defined in [`SECURITY.md`](SECURITY.md) and [`specs/constitution.md`](specs/constitution.md):

- **Zero external network calls:** Analysis, preprocessing, statistical tests, model training, and ONNX inference operate locally without cloud services or external telemetry.
- **Immutable source handling:** Imported files remain untouched read-only copies indexed by SHA-256 (`data/raw/`), with QC and timeline decisions tracked in an append-only SQLite ledger (`database/research.sqlite`).
- **Repository isolation:** Raw/cleaned EEG files (`.edf`, `.bdf`, `.fif`, `.vhdr`, `.set`, `.parquet`), participant records, `.venv`, credentials, build outputs (`target/`), and upstream study references (`reference/`) are blocked by `.gitignore`, `.githooks/pre-commit`, and [`scripts/check-git-hygiene.sh`](scripts/check-git-hygiene.sh). Tracked reference SHAs reside separately in [`docs/setup/reference-manifest.md`](docs/setup/reference-manifest.md).
- **Runtime sandboxing & pseudonymization:** Rust path validation (`crates/core/src/storage.rs`) blocks `..` directory traversal and UNC network shares (`\\server\share`); `SidecarRunner` enforces `< 64 KB` JSON payloads without shell interpolation; research exports replace identifiers with pseudonyms (`P001`, `S001`, `R001`).

---

## Testing and reproducibility

Automated verification suites run both locally and in GitHub Actions (`.github/workflows/devsecops.yml`). Verified against `main` commit `b9a0b82` (application source unchanged by documentation updates):

```powershell
# Python static lint (exit code 0)
.\python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501

# Python unit, scientific parity, import integrity, and QEEG tests (110 passed)
.\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -q --tb=short

# Frontend TypeScript check & Vitest + axe-core accessibility suite (46 passed across 9 files)
npm --prefix apps/desktop run typecheck
npm --prefix apps/desktop test

# Rust workspace contract, SQLite WAL, and sidecar streaming tests (16 passed)
cargo test --workspace --locked
```

Deterministic training seeds (`seed=42`), locked package manifests (`python/eeg_worker/uv.lock`, `apps/desktop/package-lock.json`, `Cargo.lock`), ONNX numerical parity assertions (`<= 1e-5`), and SHA-256 JSON manifests preserve computational reproducibility across offline Windows installations.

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
  version      = {0.8.0},
  url          = {https://github.com/Adrian463588/eeg-research-workstation},
  note         = {Windows 11 x64 offline research software designed to support EEG research at HGI Studio, Faculty of Psychology, Universitas Gadjah Mada}
}
```
