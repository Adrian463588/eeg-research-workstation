# EEG Research Workstation

[![DevSecOps Guard & CI Verification](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml/badge.svg)](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml) [![Build & Publish Windows Release](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml/badge.svg)](https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml) [![Latest Release](https://img.shields.io/github/v/release/Adrian463588/eeg-research-workstation?label=Release&color=E5484D)](https://github.com/Adrian463588/eeg-research-workstation/releases) [![Platform](https://img.shields.io/badge/Platform-Windows_11_x64-1F2328)](#download--installation) [![License](https://img.shields.io/badge/License-GPL--3.0-blue)](#license-and-citation)

**Offline EEG signal processing, quantitative EEG (QEEG) brain mapping, statistical analysis, subject-disjoint machine learning, and evidence-grounded local AI research assistance for Windows 11 x64.**

Developed by **Adrian Syah Abidin** to support EEG research at the **Hypnotic Guided Imagery and Transpersonal Research Studio (HGI Studio)**, Faculty of Psychology, **Universitas Gadjah Mada (UGM)**, Yogyakarta, Indonesia.

> **Research scope notice:** `RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS`. All outputs are intended exclusively for academic research and educational use on previously recorded EEG data. Mentions of HGI Studio and UGM describe the intended laboratory environment and do not imply institutional ownership, clinical certification, or formal endorsement.

## Download & installation

[![Download for Windows](https://img.shields.io/badge/Download_for_Windows-v0.9.0_Installer_(.exe)-E5484D?style=for-the-badge&logo=windows)](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-setup.exe) [![All Releases](https://img.shields.io/badge/GitHub_Releases-v0.9.0-2B3137?style=for-the-badge&logo=github)](https://github.com/Adrian463588/eeg-research-workstation/releases)

### Quick start (`1 -> 2 -> 3`, zero terminal setup)

1. **Download:** Save [`EEG-Research-Workstation-v0.9.0-win64-setup.exe`](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-setup.exe).
2. **Install:** Double-click the `.exe` and complete the setup wizard (`Next -> Install`). The installer packages the desktop app, isolated Python 3.12 scientific runtime (`MNE`, `SciPy`, `PyTorch`, `ONNX Runtime`), offline PDF User Manual, and Microsoft Edge WebView2 (if absent on Windows 10).
3. **Launch:** Open **EEG Research Workstation** from the Desktop or Start Menu shortcut and choose **Import EEG** (single file) or **Batch EEG** (study folder / `.zip` / `.rar`).

### Release packages (`v0.9.0`)

| Package | Best for | Direct download |
| --- | --- | --- |
| **Windows Installer (`.exe`)** | Recommended · Start Menu & Desktop shortcuts + automatic WebView2 check | [**Download `EEG-Research-Workstation-v0.9.0-win64-setup.exe`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-setup.exe) |
| **Offline Portable (`.zip`)** | USB drives or lab workstations without installer privileges (extract and run `Run-EEG-Workstation.bat`) | [**Download `EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip) |
| **SHA-256 Checksums** | Verify file integrity after download (`Get-FileHash`) | [**`SHA256SUMS.txt`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/SHA256SUMS.txt) |

- **System requirements:** Windows 11 x64 or Windows 10 x64 (`2009+`), x64 CPU (NVIDIA CUDA is optional and not required).
- **Optional local AI models:** For **AI Research Assistant**, install [Ollama](https://ollama.com/) locally (`127.0.0.1:11434`, e.g., `gemma4:e2b` or `gemma4:e4b`). All signal processing, QEEG, statistics, and ML workflows work 100% without Ollama.
- **Release notes:** See [`CHANGELOG.md`](CHANGELOG.md) or browse [**GitHub Releases**](https://github.com/Adrian463588/eeg-research-workstation/releases).

---

## Contents

1. [Download & installation](#download--installation)
2. [Menu screenshots](#menu-screenshots)
3. [Key features](#key-features)
4. [Supported EEG file formats](#supported-eeg-file-formats)
5. [Research workflow](#research-workflow)
6. [User manual and documentation](#user-manual-and-documentation)
7. [Academic context and acknowledgments](#academic-context-and-acknowledgments)
8. [Scientific limitations](#scientific-limitations)
9. [Data privacy and security](#data-privacy-and-security)
10. [Architecture and build from source](#architecture-and-build-from-source)
11. [License and citation](#license-and-citation)

---

## Menu screenshots

All captures show `v0.9.0` menus rendered using synthetic placeholder fixtures (`sub-001`..`sub-006`) with zero real participant records.

### Workspace menus (`Import EEG` -> `Statistics & EDA`)

<table>
  <tr>
    <td width="50%">
      <strong>Import EEG</strong> · Single-file integrity check &amp; SHA-256 lock<br />
      <img src="docs/screenshots/01-import-eeg.png" alt="Import EEG Menu" />
    </td>
    <td width="50%">
      <strong>Batch EEG</strong> · 5-step multi-participant scan &amp; EDF/BDF disambiguation<br />
      <img src="docs/screenshots/02-batch-eeg.png" alt="Batch EEG Menu" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Overview</strong> · Recording summary, channel inventory &amp; next-step guidance<br />
      <img src="docs/screenshots/03-overview.png" alt="Overview Menu" />
    </td>
    <td width="50%">
      <strong>Signal Explorer</strong> · Multichannel µV waveforms, montages &amp; annotations<br />
      <img src="docs/screenshots/04-signal-explorer.png" alt="Signal Explorer Menu" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Preprocessing</strong> · 7-step MNE cleaning &amp; Before-vs-After trace preview<br />
      <img src="docs/screenshots/05-preprocessing.png" alt="Preprocessing Menu" />
    </td>
    <td width="50%">
      <strong>Feature Explorer</strong> · Welch PSD curve, band summary &amp; Parquet export<br />
      <img src="docs/screenshots/06-feature-explorer.png" alt="Feature Explorer Menu" />
    </td>
  </tr>
  <tr>
    <td colspan="2">
      <strong>Statistics &amp; EDA</strong> · Interactive N×N channel correlation heatmap, descriptive EDA &amp; hypothesis tests<br />
      <img src="docs/screenshots/07-statistics-eda.png" alt="Statistics and EDA Menu" />
    </td>
  </tr>
</table>

### Research & AI menus (`Research Workbench` -> `AI Research Assistant`)

<table>
  <tr>
    <td width="50%">
      <strong>Research Workbench</strong> · Cohort overview, timeline alignment &amp; human QC sign-off<br />
      <img src="docs/screenshots/08-research-workbench.png" alt="Research Workbench Menu" />
    </td>
    <td width="50%">
      <strong>QEEG Brain Mapping</strong> · Montage review &amp; multi-band MNE scalp topographies<br />
      <img src="docs/screenshots/09-qeeg-brain-mapping.png" alt="QEEG Brain Mapping Menu" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Datasets &amp; Labels</strong> · CSV/Excel label audit &amp; participant-disjoint split guard<br />
      <img src="docs/screenshots/10-datasets-labels.png" alt="Datasets and Labels Menu" />
    </td>
    <td width="50%">
      <strong>Model Training</strong> · Offline ML &amp; CleanEEGNet configuration with leaderboard<br />
      <img src="docs/screenshots/11-model-training.png" alt="Model Training Menu" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Model Results</strong> · Held-out metrics, confusion matrix &amp; ONNX parity check<br />
      <img src="docs/screenshots/12-model-results.png" alt="Model Results Menu" />
    </td>
    <td width="50%">
      <strong>AI Research Assistant</strong> · Evidence-grounded local Ollama interpretation &amp; citations<br />
      <img src="docs/screenshots/13-ai-research-assistant.png" alt="AI Research Assistant Menu" />
    </td>
  </tr>
</table>

### System & Offline Help (`Settings` · `Help & Manual`)

<table>
  <tr>
    <td width="50%">
      <strong>Settings</strong> · Python runtime diagnostics, SQLite backup &amp; sandbox boundaries<br />
      <img src="docs/screenshots/14-settings.png" alt="Settings Menu" />
    </td>
    <td width="50%">
      <strong>Help &amp; Manual (F1)</strong> · Searchable offline workflows &amp; bundled PDF User Manual<br />
      <img src="docs/screenshots/15-help-manual.png" alt="Help and Manual Dialog" />
    </td>
  </tr>
</table>

---

## Key features

### Implemented capabilities

- **Single and batch EEG ingestion (`Import EEG`, `Batch EEG`):** Imports individual files or scans cohort folders, `.zip`, and `.rar` archives through a 5-step guided flow (`Source`, `Overview`, `Participants`, `Configure`, `Review & Start`). Source recordings are copied read-only with SHA-256 checksums.
- **Header integrity & EDF/BDF disambiguation:** Verifies binary headers and record counts before analysis (`VALID`, whole-record `HEADER_COUNT_MISMATCH` notices, reviewer-approved `RECOVERABLE_PARTIAL`, or blocked `CORRUPT_UNSUPPORTED`) with one-click `.bdf`/`.edf` batch selection.
- **Multichannel signal inspection (`Overview`, `Signal Explorer`):** Smooth decimated `µV` waveforms (`5 s`, `10 s`, `20 s`), gain controls, `As recorded` / `Average Reference` / `Bipolar Longitudinal` montages, bad-channel marks, and event markers.
- **Reversible MNE preprocessing (`Preprocessing`):** Configurable 7-step cleaning pipeline (Auto QC scan, bad-channel interpolation, `50 Hz` notch filter, zero-phase `1–40 Hz` or `1–45 Hz` band-pass filter, Common Average Reference, EOG-gated FastICA, and `[epochs, channels, samples]` windowing) with Before-vs-After trace comparisons and Clean EEG ZIP exports.
- **Spectral features, correlations & guarded statistics (`Feature Explorer`, `Statistics & EDA`):** Welch PSD (`µV²/Hz` and `%/Hz`), canonical band power, frontal alpha asymmetry (`faa_f4_f3`), channel EDA histograms, `N×N` Pearson and Spearman correlations, and participant-level tests (`t`-tests, Mann-Whitney, Wilcoxon, ANOVA/Welch/RM-ANOVA, MixedLM, Tukey HSD, Holm/FDR-BH/Bonferroni correction) returning `NOT_ESTIMABLE` when group/balance requirements are unmet.
- **Timeline alignment & human QC (`Research Workbench`):** Links multi-sheet Excel workbooks (`Time Frame - *.xlsx`) or flat CSV/XLSX metadata and enforces explicit reviewer sign-off in `QC Review` before cohort tests and cleaned interval exports.
- **QEEG brain mapping & interactive explorer (`QEEG Brain Mapping`):** Separates `10–20` / `10–10` scalp position review from recorded reference labels while isolating unmapped leads (`Add_lead*`). Supports anatomical region filters, 3 spatial modes (`Full Scalp >= 8`, `Regional 4–7`, `Sensor-Level < 4`), `Limited Gamma (30–40 Hz)`, `EEG32` 6-band sub-bands, synchronized STFT/PSD/Raw-vs-Cleaned explorer with Brain Movie playback (`<= 24` windows), cohort grand averages, and bulk PDF/ZIP exports.
- **Subject-disjoint ML & ONNX parity (`Datasets & Labels`, `Model Training`, `Model Results`):** Imports binary/multiclass/regression targets with duplicate/mismatch audit, enforces participant-grouped splits (`LeaveOneGroupOut` / `StratifiedGroupKFold` / `GroupKFold`) prior to windowing (`0` shared subjects), runs per-fold preprocessing, trains classical baselines (`SVM-RBF`, `Random Forest`, `Shrinkage LDA`, `Logistic Regression`, `Ridge`, `SVR-RBF`) and `CleanEEGNet`, verifies ONNX numerical parity (`<= 1e-5`), and triggers `ABSTAIN` on QC failure or channel mismatch.
- **Evidence-grounded AI Research Assistant (`AI Research Assistant`, `Settings`):** Connects to local Ollama (`127.0.0.1:11434`) or explicitly consented opt-in cloud models (Win32 DPAPI encrypted API key). Reads immutable QEEG/Batch/Feature/Model evidence cards (`[EV-*]`) paired with FTS5 SQLite literature retrieval (`KB-*`), prompt-injection filtering, and post-generation numeric/non-diagnostic validation.

### Conditionally gated and deferred features

| Capability | Status | Prerequisite / constraint |
| --- | --- | --- |
| Normative QEEG Z-scores | Blocked (`BLOCKED — VALIDATED REFERENCE REQUIRED`) | Requires a compatible validated normative EEG reference database (not included). |
| Full Gamma band (`30–45 Hz`) QEEG | Conditionally restricted | Flagged on `1–40 Hz` cleaned data; use `Limited Gamma (30–40 Hz)` or re-clean at `1–45 Hz`. |
| Supervised ML & ANOVA | Guarded (`NOT_ESTIMABLE` / blocked) | Requires approved condition/timeline labels and `>= 2` valid groups/conditions. |
| Live EEG device streaming (`P2`) | Deferred | Post-acquisition file workflows only. |
| CUDA GPU training | Optional | CPU execution is the default offline path across processing, training, and ONNX inference. |

---

## Supported EEG file formats

| Extension / Container | Mode | Validation & handling |
| --- | --- | --- |
| `.edf`, `.edf+` | Single & Batch | Native 16-bit EDF header & binary record check (`VALID`, `HEADER_COUNT_MISMATCH`, reviewed `RECOVERABLE_PARTIAL`, or blocked). |
| `.bdf` | Single & Batch | Native 24-bit BioSemi BDF check; preferred option for paired EEG32 EDF/BDF study folders. |
| `.vhdr` (+ `.eeg`, `.vmrk`) | Single | BrainVision header with sidecar integrity verification. |
| `.set` (+ `.fdt`) | Single | EEGLAB import with accompanying `.fdt` validation when present. |
| `.fif` | Single & Batch | MNE Functional Image File continuous or epoched recording container. |
| `.csv`, `.tsv`, `.xlsx` (time-series) | Single (Wizard) | 50-row preview and column mapping for timestamps, channels, voltage units (`µV`, `mV`, `V`), and `Hz`. |
| `.xlsx` (multi-sheet `Time Frame`) | Batch (`Research Workbench`) | Sample-position and condition interval alignment (`Timeline`). |
| `.zip`, `.rar` | Batch / Archive | Safe member bounds checks; vendor companions (`.dhf`, `.gtr`, `.ifo`) skipped automatically. |

---

## Research workflow

```mermaid
flowchart TD
    Source(["Post-Acquisition EEG File or Cohort Archive"]) --> Entry{"Analysis Mode"}
    Entry -->|"Single file"| SingleImp["Import EEG · Header Check & SHA-256 Lock"]
    Entry -->|"Folder / ZIP / RAR"| BatchRun["Batch EEG Steps 1-5 · Scan, EDF/BDF Pick & MNE Clean"]

    SingleImp --> SignalPrep["Overview · Signal Explorer · Preprocessing"]
    SignalPrep --> Analytics["Feature Explorer · Statistics & EDA · QEEG Brain Mapping"]
    BatchRun --> Workbench["Research Workbench · Timeline & Human QC Sign-Off"]
    Workbench --> Analytics

    Analytics --> ML["Datasets & Labels · Subject-Disjoint ML · ONNX Results"]
    Analytics --> AI["AI Research Assistant · Evidence Cards + Ollama Local AI"]
    ML --> AI
    Analytics --> Exports["Local Exports · PNG, SVG, PDF, CSV, XLSX, Parquet, ZIP"]
```

---

## User manual and documentation

- **In-app Help Center (`F1`):** Press `F1` or click `Help & Manual` anywhere inside the app, or read [`docs/manual/USER_MANUAL.md`](docs/manual/USER_MANUAL.md) and [`docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`](docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf).
- **Changelog:** [`CHANGELOG.md`](CHANGELOG.md)
- **Specs & verification:** [`AGENTS.md`](AGENTS.md), [`specs/constitution.md`](specs/constitution.md), [`docs/setup/packaging-offline.md`](docs/setup/packaging-offline.md), [`revisions/Sprint_16/RELEASE_REPORT.md`](revisions/Sprint_16/RELEASE_REPORT.md)

---

## Academic context and acknowledgments

| Context | Details |
| --- | --- |
| Research group | Hypnotic Guided Imagery and Transpersonal Research Studio (HGI Studio) |
| Institution | Faculty of Psychology, Universitas Gadjah Mada (UGM), Yogyakarta, Indonesia |
| Intended scope | Experimental psychology, psychophysiology, cognitive load, and quantitative EEG research |

| Name | Role |
| --- | --- |
| **Adrian Syah Abidin** | Project Creator and Software Developer |
| Angeline Freshbi Chesa Halim | Intended Laboratory User / Laboratory Assistant (HGI Studio) |
| Edwin Gandawijaya, M.Psi., Psikolog | Psychologist / Intended Research User (HGI Studio) |

Attribution identifies the intended laboratory and psychological research users within HGI Studio and does not imply software authorship, code contribution, technical supervision, or institutional certification by UGM.

---

## Scientific limitations

1. **Non-diagnostic scope:** Software is not clinically cleared and must not guide medical diagnosis or clinical care.
2. **Post-acquisition only:** Processes stored recordings exported from EEG hardware; live device acquisition is deferred.
3. **Sensor-space QEEG:** Topomaps interpolate Welch spectral power across reviewed `10–20` / `10–10` sensor coordinates (`standard_1020` / `standard_1005`) rather than performing cortical source localization.
4. **Passband & statistical guards:** `1–40 Hz` cleaned data restricts full `30–45 Hz` Gamma interpretation (`Limited Gamma (30–40 Hz)` recommended), correlation matrices measure linear/monotonic sensor association rather than causal connectivity, and hypothesis tests return `NOT_ESTIMABLE` when labels or group balance are absent.

---

## Data privacy and security

Security controls are defined in [`SECURITY.md`](SECURITY.md) and [`specs/constitution.md`](specs/constitution.md):

- **Offline-first execution:** Signal processing, statistics, training, ONNX inference, and bundled local RAG work 100% locally with zero telemetry. Opt-in cloud LLM features require explicit UI consent and encrypt keys via Win32 DPAPI.
- **Immutable raw data & WAL ledger:** Source files stay read-only in `data/raw/` verified by SHA-256; provenance and QC sign-offs reside in local SQLite (`database/research.sqlite`).
- **Path & Git hygiene:** Rejects `..` traversal and true UNC network shares (`\\server\share`), pseudonymizes exports (`P001`, `S001`, `R001`), and blocks EEG binaries, weights, `.venv`, and credentials via `.gitignore`, `.githooks/pre-commit`, and [`scripts/check-git-hygiene.sh`](scripts/check-git-hygiene.sh).

---

## Architecture and build from source

Modular monolith across `Tauri v2` (`React 19` + `TypeScript 5.8` + `Tailwind CSS 4.1`), `Rust` control plane (`rusqlite` SQLite WAL + sandboxed `JobManager`), and isolated `Python 3.12` worker (`MNE`, `SciPy`, `statsmodels`, `scikit-learn`, `PyTorch`, `Braindecode`, `ONNX Runtime`).

```powershell
# 1. Sync isolated Python 3.12 runtime and install frontend dependencies
uv sync --project python/eeg_worker --locked
npm --prefix apps/desktop ci
powershell -ExecutionPolicy Bypass -File .\scripts\install-git-hooks.ps1

# 2. Verify Python, Frontend, and Rust Core
.\python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501
.\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -q --tb=short
npm --prefix apps/desktop run typecheck && npm --prefix apps/desktop test
cargo test -p eeg_workstation_core --locked

# 3. Build self-contained Windows NSIS installer, portable ZIP, and SHA256SUMS.txt
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython
```

---

## License and citation

Licensed under **GNU General Public License v3.0 (`GPL-3.0-only`)** — see [`LICENSE`](LICENSE). Maintains academic education and non-commercial research use; institutional inquiries may contact [`@Adrian463588`](https://github.com/Adrian463588).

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
