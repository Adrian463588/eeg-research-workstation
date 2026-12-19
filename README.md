<p align="center">
  <img src="docs/banner.png" alt="EEG Research Workstation — Offline Signal Processing, QEEG Brain Mapping &amp; Local AI" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml"><img src="https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/devsecops.yml/badge.svg" alt="DevSecOps Guard & CI Verification" /></a>
  <a href="https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml"><img src="https://github.com/Adrian463588/eeg-research-workstation/actions/workflows/release.yml/badge.svg" alt="Build & Publish Windows Release" /></a>
  <a href="https://github.com/Adrian463588/eeg-research-workstation/releases"><img src="https://img.shields.io/github/v/release/Adrian463588/eeg-research-workstation?label=Release&color=E5484D" alt="Latest Release" /></a>
  <a href="#download--installation"><img src="https://img.shields.io/badge/Platform-Windows_10%2F11_x64-1F2328" alt="Platform Windows 10/11 x64" /></a>
  <a href="#license--citation"><img src="https://img.shields.io/badge/License-GPL--3.0-blue" alt="License GPL-3.0" /></a>
</p>

# EEG Research Workstation

**A free, offline Windows desktop application for EEG research.** Import brain recordings, inspect and clean signals, plot QEEG scalp maps, run guarded statistical tests, train leakage-free machine learning models, and ask **GelombangAI**—a local assistant grounded in your measured numbers and EEG literature—to explain the results.

> **Research scope notice:** Built strictly for academic research and teaching on recorded EEG data—**not for medical or clinical diagnosis**. Created by **Adrian Syah Abidin** to support psychophysiology and EEG studies at **HGI Studio**, Faculty of Psychology, **Universitas Gadjah Mada (UGM)**, Indonesia.

## Download & installation

[![Download Windows Setup (.exe)](https://img.shields.io/badge/Download_Setup_(.exe)-v0.9.3-E5484D?style=for-the-badge&logo=windows)](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/EEG-Research-Workstation-v0.9.3-win64-setup.exe) [![Download Windows MSI (.msi)](https://img.shields.io/badge/Download_MSI_(.msi)-v0.9.3-0078D4?style=for-the-badge&logo=windows)](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/EEG-Research-Workstation-v0.9.3-win64.msi) [![Download Portable Bundle (.zip)](https://img.shields.io/badge/Portable_Bundle_(.zip)-v0.9.3-2B3137?style=for-the-badge&logo=files)](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/EEG-Research-Workstation-v0.9.3-win64-offline-portable.zip) [![Browse v0.9.3 Release Files](https://img.shields.io/badge/GitHub_Release-v0.9.3-1F2328?style=for-the-badge&logo=github)](https://github.com/Adrian463588/eeg-research-workstation/releases/tag/v0.9.3)

| Download Option | Best For | Direct Download (`v0.9.3`) |
| --- | --- | --- |
| **Windows Setup (`.exe`)** | Personal Windows laptops — installs per user without an admin password, adds shortcuts, and bundles Python `3.12` + the PDF manual | [**`EEG-Research-Workstation-v0.9.3-win64-setup.exe`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/EEG-Research-Workstation-v0.9.3-win64-setup.exe) |
| **Windows MSI (`.msi`)** | University labs & IT deployment — installs machine-wide in `C:\Program Files\EEG Research Workstation` with per-user workspaces in `%LOCALAPPDATA%` | [**`EEG-Research-Workstation-v0.9.3-win64.msi`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/EEG-Research-Workstation-v0.9.3-win64.msi) |
| **Portable Bundle (`.zip` + `.exe`)** | USB drives or PCs without installer access — unzip and double-click `Run-EEG-Workstation.bat` or `eeg-research-workstation.exe` | [**`EEG-Research-Workstation-v0.9.3-win64-offline-portable.zip`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/EEG-Research-Workstation-v0.9.3-win64-offline-portable.zip) |
| **Checksum File** | Verify any downloaded installer or portable bundle with `Get-FileHash` | [**`SHA256SUMS.txt`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/SHA256SUMS.txt) |

### 3-Step Quick Start (No Terminal Needed)

1. **Download & install (or extract):** Run [`EEG-Research-Workstation-v0.9.3-win64-setup.exe`](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/EEG-Research-Workstation-v0.9.3-win64-setup.exe) (personal PC), [`EEG-Research-Workstation-v0.9.3-win64.msi`](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/EEG-Research-Workstation-v0.9.3-win64.msi) (lab/IT), or extract [`EEG-Research-Workstation-v0.9.3-win64-offline-portable.zip`](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.3/EEG-Research-Workstation-v0.9.3-win64-offline-portable.zip) and run `Run-EEG-Workstation.bat` (`eeg-research-workstation.exe`). Python `3.12` and all libraries are packed inside—no separate Python or Node.js setup needed.
2. **Open your EEG data:** Start **EEG Research Workstation**, then pick **Import EEG** for one recording or **Batch EEG** for a participant folder, `.zip`, or `.rar` study archive.
3. **Explore & analyze:** Work through signal cleaning, QEEG scalp maps, statistics, and ML, or click **Interpret results** to open **AI Research Assistant** (optional local [Ollama](https://ollama.com/) at `127.0.0.1:11434` with `gemma4:e2b`/`gemma4:e4b`; core DSP, QEEG, statistics, and ML run offline without Ollama).

- **Requirements:** Windows 11 x64 or Windows 10 x64 (`2009+`). Standard CPU laptops are supported; NVIDIA GPUs are optional.
- **What's new in `v0.9.3`:** Full Light/Dark theme token parity across all screens, WCAG 2.2 AA contrast fixes, single-CTA hierarchy polish, consolidated QEEG `Export` menu, non-truncated Help Center, refreshed `15`-screen documentation captures, and all `v0.9.1`/`v0.9.2` NSIS/MSI/Program Files workspace fixes — see [`CHANGELOG.md`](CHANGELOG.md) or [GitHub Releases (`v0.9.3`)](https://github.com/Adrian463588/eeg-research-workstation/releases/tag/v0.9.3).
- **Quick troubleshooting:**
  - *Windows SmartScreen prompt:* Unsigned open-source binaries may trigger "Windows protected your PC". Choose **More info -> Run anyway**, or check the file hash against `SHA256SUMS.txt`.
  - *WebView2 missing on offline Windows 10:* Both `.exe` and `.msi` install WebView2 automatically when online; for air-gapped Portable `.zip` setups, install Microsoft's Evergreen WebView2 x64 Runtime first.
  - *Where `.msi` saves research files:* When installed in `C:\Program Files\EEG Research Workstation`, your SQLite database and exported files live in `%LOCALAPPDATA%\org.eegresearch.workstation\workspace` so standard user accounts do not run into folder-permission errors.

---

**Jump to:** [Why Use This App?](#why-use-eeg-research-workstation) · [User Flow](#how-a-research-session-flows) · [Menu Tour (`15` Screens)](#menu-tour) · [Architecture & Tech Stack](#architecture--technology-stack) · [Data Model (ERD)](#data-model--entity-relationship-diagram) · [Supported Formats](#supported-eeg-file-formats) · [Manual & Help](#user-manual--offline-help) · [Safety & Privacy](#research-safety--data-privacy) · [Build from Source](#for-developers-build-from-source)

---

## Why Use EEG Research Workstation?

- **Private & Local by Default:** Participant EEG recordings stay on your computer. Imported raw files are locked read-only and never leave the machine.
- **No Coding Required:** Point-and-click screens take you from raw EEG import through MNE preprocessing, Welch spectral analysis, QEEG scalp maps, statistics, and machine learning.
- **Built-In Method Checks:** Statistical tests verify group completeness before reporting p-values, QEEG marks narrow passbands automatically (`1–40 Hz` vs Gamma), and ML splits strictly by participant so sessions from the same person never cross between training and test folds.
- **Evidence-Grounded AI Assistant (`GelombangAI`):** Click **Interpret results** from Signal Explorer, Preprocessing, Feature Explorer, Statistics, QEEG, or Model Results to read plain-language summaries tied directly to your measured numbers and peer-reviewed EEG notes.

---

## How a Research Session Flows

```mermaid
flowchart LR
    A(["EEG File / Study Folder"]) --> B["1. Import or Batch Scan"]
    B --> C["2. Inspect & Clean Signal"]
    C --> D["3. Features, Stats & QEEG Maps"]
    D --> E["4. Subject-Safe ML & ONNX"]
    D --> F["5. GelombangAI Interpretation"]
    E --> F
    D --> G(["Local Exports: PNG, SVG, PDF, CSV, Parquet, ZIP"])
```

1. **Import Safely:** Verify file headers and automatically protect a read-only copy of each raw recording.
2. **Clean Signals:** Inspect waveforms, flag bad channels, apply notch/band-pass filters, average reference, and ICA cleaning with Before-vs-After trace views.
3. **Measure & Map:** Compute band power, channel correlations, participant-level hypothesis tests, and 2D scalp QEEG topographies.
4. **Model & Interpret:** Evaluate participant-disjoint classifiers/regressors or click **Interpret results** for evidence-grounded QEEG & study explanations.

### Detailed User Flow (Single Recording & Multi-Participant Batch)

```mermaid
flowchart TD
    Start(["Launch Windows Desktop App"]) --> Choice{"Choose Workflow"}

    Choice -->|"Single Recording"| Import["Import EEG: Probe Headers & Assign Pseudonym"]
    Choice -->|"Cohort Folder / ZIP / RAR"| BatchScan["Batch EEG: Scan Files, Disambiguate .bdf/.edf & Preview Config"]

    Import --> RawLock["SHA-256 Read-Only Raw Archive + SQLite Registration"]
    BatchScan --> BatchRun["Background Batch Pipeline & QC Summary"]
    BatchRun --> Workbench["Research Workbench: Align Excel Time Frame & Sign Off QC"]

    RawLock --> Explore["Signal Explorer: Montage Switch & Bad Channel Marking"]
    Explore --> Clean["Preprocessing: Band-Pass, Notch, CAR & EOG-Gated ICA"]

    Clean --> Features["Feature Explorer: Welch PSD & Parquet Export"]
    Clean --> Qeeg["QEEG Brain Mapping: 2D Topomaps, STFT Movie & ROI Filters"]
    Workbench --> Qeeg
    Workbench --> Stats["Statistics & EDA: N x N Correlations & Hypothesis Tests"]
    Features --> Stats

    Stats --> Labels["Datasets & Labels: Audit CSV/Excel Targets & Group Folds by Participant"]
    Labels --> Train["Model Training: Classical ML or CleanEEGNet"]
    Train --> Results["Model Results: Held-Out Participant Metrics & CPU ONNX Parity"]

    Explore --> AI["GelombangAI Assistant: Grounded Local Q&A via Ollama / Evidence Table"]
    Clean --> AI
    Qeeg --> AI
    Stats --> AI
    Results --> AI
```

---

## Menu Tour

All captures below show `v0.9.3` menus using safe workspace fixtures and the public EEGMAT sample recording (`Subject00_1_baseline.edf`, ODC-By v1.0) with no private participant records.

### 1. Import, Signal Inspection & Exploratory Analysis

<table>
  <tr>
    <td width="50%">
      <strong>Import EEG</strong> — Drop or pick a recording, verify headers, and assign a participant pseudonym.<br />
      <img src="docs/screenshots/01-import-eeg.png" alt="Import EEG Menu" />
    </td>
    <td width="50%">
      <strong>Batch EEG</strong> — Scan whole folders, <code>.zip</code>, or <code>.rar</code> cohorts across a clear 5-step wizard.<br />
      <img src="docs/screenshots/02-batch-eeg.png" alt="Batch EEG Menu" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Overview</strong> — See recording length, sampling rate, channel inventory, and recommended next steps.<br />
      <img src="docs/screenshots/03-overview.png" alt="Overview Menu" />
    </td>
    <td width="50%">
      <strong>Signal Explorer</strong> — Scroll multichannel waveforms, switch montages, mark bad channels, and jump to AI interpretation.<br />
      <img src="docs/screenshots/04-signal-explorer.png" alt="Signal Explorer Menu" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Preprocessing</strong> — Run reversible 7-step cleaning and visually compare Before vs After traces.<br />
      <img src="docs/screenshots/05-preprocessing.png" alt="Preprocessing Menu" />
    </td>
    <td width="50%">
      <strong>Feature Explorer</strong> — Review Welch PSD spectra, frequency band power, and export CSV/Parquet feature tables.<br />
      <img src="docs/screenshots/06-feature-explorer.png" alt="Feature Explorer Menu" />
    </td>
  </tr>
  <tr>
    <td colspan="2">
      <strong>Statistics &amp; EDA</strong> — Check channel correlations, descriptive distributions, and guarded participant-level hypothesis tests.<br />
      <img src="docs/screenshots/07-statistics-eda.png" alt="Statistics and EDA Menu" />
    </td>
  </tr>
</table>

### 2. Cohort Review, QEEG Brain Mapping & Machine Learning

<table>
  <tr>
    <td width="50%">
      <strong>Research Workbench</strong> — Align multi-sheet timeline workbooks and complete researcher QC sign-off before cohort tests.<br />
      <img src="docs/screenshots/08-research-workbench.png" alt="Research Workbench Menu" />
    </td>
    <td width="50%">
      <strong>QEEG Brain Mapping</strong> — Generate multi-band scalp topographies (absolute/relative/dB) with automatic bandwidth warnings.<br />
      <img src="docs/screenshots/09-qeeg-brain-mapping.png" alt="QEEG Brain Mapping Menu" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Datasets &amp; Labels</strong> — Import CSV/Excel participant labels with mismatch auditing and zero-leakage split protection.<br />
      <img src="docs/screenshots/10-datasets-labels.png" alt="Datasets and Labels Menu" />
    </td>
    <td width="50%">
      <strong>Model Training</strong> — Configure classical ML and <code>CleanEEGNet</code> training strictly grouped by participant.<br />
      <img src="docs/screenshots/11-model-training.png" alt="Model Training Menu" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Model Results</strong> — Compare held-out participant metrics, confusion matrices, training curves, and ONNX parity.<br />
      <img src="docs/screenshots/12-model-results.png" alt="Model Results Menu" />
    </td>
    <td width="50%">
      <strong>AI Research Assistant</strong> — Ask <strong>GelombangAI</strong> questions backed by measured values, supporting tables, and citations.<br />
      <img src="docs/screenshots/13-ai-research-assistant.png" alt="AI Research Assistant Menu" />
    </td>
  </tr>
</table>

### 3. System Settings & Built-In Help

<table>
  <tr>
    <td width="50%">
      <strong>Settings</strong> — Switch Dark/Light theme, manage local Ollama models, inspect Python health, and back up workspace databases.<br />
      <img src="docs/screenshots/14-settings.png" alt="Settings Menu" />
    </td>
    <td width="50%">
      <strong>Help &amp; Manual (<code>F1</code>)</strong> — Search offline guides and open the bundled PDF User Manual at any time.<br />
      <img src="docs/screenshots/15-help-manual.png" alt="Help and Manual Dialog" />
    </td>
  </tr>
</table>

---

## Feature Highlights

| Area | What It Does |
| --- | --- |
| **Single & Batch Import** | Reads individual files or scans folders / `.zip` / `.rar` cohorts, checks header integrity, pairs `.bdf`/`.edf` recordings cleanly, and stores protected raw copies with SHA-256 verification. |
| **Signal Viewer & Cleaning** | Displays interactive `5s / 10s / 20s` microvolt traces with montage switching (`As recorded`, `Average Reference`, `Bipolar Longitudinal`), auto QC scan, interpolation, notch/band-pass filters, and EOG-gated ICA. |
| **QEEG & Features** | Produces Welch PSD curves, canonical & EEG32 sub-bands, frontal alpha asymmetry, synchronized STFT Brain Movies, anatomical ROI filters, cohort grand averages, and PNG/SVG/PDF/CSV/Parquet/ZIP exports. |
| **Statistics** | Computes `N×N` Pearson/Spearman correlations and participant-level parametric/non-parametric tests (`t`-test, Mann-Whitney, Wilcoxon, ANOVA, MixedLM, Holm/FDR corrections), returning `NOT_ESTIMABLE` instead of invalid p-values when groups are incomplete. |
| **Subject-Safe ML** | Supports binary, multiclass, and continuous regression targets; runs per-fold imputation and scaling inside `StratifiedGroupKFold` / `LeaveOneGroupOut` / `GroupKFold`; trains SVM, Random Forest, LDA, Logistic Regression, Ridge, SVR, and `CleanEEGNet`; verifies CPU `ONNX Runtime` parity (`<= 1e-5`). |
| **GelombangAI Assistant** | Connects your active recording, QEEG maps, Batch cohort summaries, and ML runs directly to a local SQLite FTS5 EEG knowledge base (`18` cards across `14` peer-reviewed sources) and local Ollama (`gemma4:e2b` / `gemma4:e4b`) with citation & non-diagnostic checks. |

---

## Supported EEG File Formats

| Format | Scope | Notes |
| --- | --- | --- |
| `.edf`, `.edf+` | Single & Batch | Standard 16-bit EDF with binary record-length check and partial-recovery guard. |
| `.bdf` | Single & Batch | 24-bit BioSemi BDF with quick `.bdf`/`.edf` cohort pairing selection. |
| `.vhdr` (+ `.eeg`, `.vmrk`) | Single | BrainVision header and matching marker/binary files. |
| `.set` (+ `.fdt`) | Single | EEGLAB dataset container with sidecar verification. |
| `.fif` | Single & Batch | MNE Functional Image File continuous or epoched recordings. |
| `.csv`, `.tsv`, `.xlsx` | Single / Timeline | Interactive column wizard (`µV`, `mV`, `V`, `Hz`) or multi-sheet `Time Frame` timeline alignment in Research Workbench. |
| `.zip`, `.rar` | Batch | Safe archive scanning with automatic skip of non-EEG vendor companions. |

---

## User Manual & Offline Help

- **Inside the app:** Press **`F1`** or select **Help & Manual** in the bottom-left sidebar.
- **Read directly:** [`docs/manual/USER_MANUAL.md`](docs/manual/USER_MANUAL.md) · [`docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`](docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf)
- **Sprint 16 verification & release report:** [`revisions/Sprint_16/RELEASE_REPORT.md`](revisions/Sprint_16/RELEASE_REPORT.md) · [`CHANGELOG.md`](CHANGELOG.md)

---

## Research Safety & Data Privacy

- **Not for diagnosis:** Designed exclusively for post-acquisition academic research and teaching. Does not diagnose medical or psychological conditions.
- **Band & reference honesty:**
  - Recordings cleaned at `1–40 Hz` disable full `30–45 Hz` Gamma interpretation (`Limited Gamma (30–40 Hz)` is provided explicitly).
  - Topomaps plot sensor-space scalp interpolations (`standard_1020` / `standard_1005`), not cortical source localization.
  - Normative clinical Z-scores are disabled because no clinical reference database is bundled.
- **Privacy & security safeguards ([`SECURITY.md`](SECURITY.md)):** Zero hidden cloud calls or telemetry; original EEG files remain read-only; path traversal & remote shares are blocked; any optional Cloud API key is stored encrypted with Windows DPAPI and used only after explicit consent.

---

## Academic Context & Acknowledgments

| Role | Details |
| --- | --- |
| **Project Creator & Developer** | **Adrian Syah Abidin** |
| **Intended Research Setting** | Hypnotic Guided Imagery and Transpersonal Research Studio (**HGI Studio**), Faculty of Psychology, **Universitas Gadjah Mada (UGM)**, Yogyakarta, Indonesia |
| **Intended Laboratory Users** | Angeline Freshbi Chesa Halim (Laboratory Assistant, HGI Studio) &amp; Edwin Gandawijaya, M.Psi., Psikolog (Psychologist / Researcher, HGI Studio) |

> Mentioning HGI Studio and UGM identifies the intended psychology research context and laboratory users; it does not imply software authorship by those users or formal institutional certification by UGM.

---

## Architecture & Technology Stack

The application runs as a self-contained Windows modular monolith. The React interface never executes scientific scripts directly or opens raw database paths on its own; every request goes through typed Tauri IPC commands validated in Rust before reaching SQLite or the isolated Python 3.12 scientific worker.

```mermaid
flowchart LR
    UI["React 19 + TypeScript UI (WebView2)"] -->|"Typed Tauri v2 IPC Commands"| Rust["Rust Core Shell (crates/core + src-tauri)"]
    Rust -->|"rusqlite (WAL Mode, SHA-256 Integrity)"| DB[("Local SQLite Database + Workspace Files")]
    Rust -->|"Sandboxed Stdin/Stdout JSON Sidecar (< 64 KB)"| Py["Bundled Python 3.12 Worker (python/eeg_worker)"]
    Py -->|"MNE / SciPy / statsmodels / PyTorch / Braindecode"| DSP["Signal Processing, QEEG & ML"]
    Py -->|"CPU ONNX Runtime (Parity <= 1e-5)"| ONNX["Offline Model Inference & ABSTAIN Guard"]
    Py -->|"Local Loopback HTTP (127.0.0.1:11434)"| Ollama["Optional Local Ollama (gemma4:e2b / gemma4:e4b)"]
```

| Layer | Technologies & Pinned Contracts | Role in Workstation |
| --- | --- | --- |
| **Desktop Shell & Security** | **Tauri v2 (`2.12`)**, **Rust (`edition 2024`)**, `eeg_workstation_core`, `rfd 0.18`, `sha2` | Window management, path-traversal/UNC sandboxing, DPAPI key storage, offline PDF manual launch, and sidecar process supervision |
| **Frontend Interface** | **React `19.2`**, **TypeScript `5.8`**, **Tailwind CSS `4.1`**, **Vite `7.x`**, `lucide-react` | `15` workstation screens, Dark/Light themes, interactive microvolt waveform canvas, QEEG topomaps, and guided onboarding |
| **Scientific Worker** | **CPython `3.12`** (`uv` locked), **MNE `>=1.13.2`**, `edfio >=0.4.18`, `eegprep >=0.5.0`, **SciPy `>=1.18.0`**, **NumPy**, **pandas `>=3.0.0`**, **PyArrow `>=24.0.0`**, **statsmodels `>=0.15.0`**, `openpyxl`, `rarfile` | Reading EDF/BDF/FIF/VHDR/SET/CSV/XLSX/RAR, reversible preprocessing, Welch PSD, STFT brain movies, Parquet export, and guarded group statistics |
| **ML & Offline Inference** | **scikit-learn `>=1.9.0`**, **PyTorch `>=2.15.0`**, **Braindecode `>=2.0.0`**, **ONNX `>=1.23.0`**, **skl2onnx `>=1.20.0`**, **ONNX Runtime `>=1.32.0`** | Participant-grouped cross-validation (`StratifiedGroupKFold` / `LeaveOneGroupOut`), `CleanEEGNet`, CPU ONNX export, parity check (`<= 1e-5`), and `ABSTAIN` guard |
| **Persistence & Knowledge** | **SQLite (`rusqlite 0.43.0` bundled, WAL mode)** + FTS5 (`porter unicode61`) + JSON Schema (`EEG_EVIDENCE.schema.json`) | Tracks participants, read-only file hashes, preprocessing runs, statistics runs, model parity, audit logs, and grounded AI chat history |
| **Windows Packaging** | **NSIS** (`hooks.nsh`), **WiX Toolset `3.14`** (`python-runtime.wxs`), Evergreen **WebView2** bootstrapper | Produces per-user `.exe` setup, machine-wide `.msi` installer (`%LOCALAPPDATA%` workspace redirection), and offline portable `.zip` bundle |

---

## Data Model & Entity Relationship Diagram

All workspace metadata and experimental provenance are stored locally in SQLite across `23` schema-migrated tables ([`001_init.sql`](crates/core/migrations/001_init.sql), [`002_statistics_eda.sql`](crates/core/migrations/002_statistics_eda.sql), [`003_sprint15_datasets_ai.sql`](crates/core/migrations/003_sprint15_datasets_ai.sql)). Foreign keys cascade deletions cleanly and prevent cross-participant contamination between raw recordings, epochs, targets, and model predictions.

```mermaid
erDiagram
    participants ||--o{ sessions : "attends"
    participants ||--o{ labels : "assigned"
    participants ||--o{ participant_targets : "measured_for"
    sessions ||--o{ recordings : "captures"
    recordings ||--o{ channels : "defines"
    recordings ||--o{ events : "marks"
    recordings ||--o{ processing_runs : "cleaned_by"
    recordings ||--o{ participant_targets : "linked_to"
    recordings ||--o{ predictions : "scored_on"
    processing_runs ||--o{ epochs : "segments"
    processing_runs ||--o{ features : "extracts"
    epochs ||--o{ labels : "tagged_with"
    epochs ||--o{ predictions : "evaluated_as"
    models ||--o{ predictions : "produces"
    statistics_runs ||--o{ statistics_inputs : "groups"
    statistics_runs ||--o{ statistics_tests : "evaluates"
    statistics_runs ||--o{ statistics_artifacts : "exports"
    ai_sessions ||--o{ ai_messages : "contains"

    participants {
        TEXT id PK
        TEXT pseudonym_code UK
        TEXT consent_ref
    }
    sessions {
        TEXT id PK
        TEXT participant_id FK
        TEXT session_date
        TEXT protocol_name
    }
    recordings {
        TEXT id PK
        TEXT session_id FK
        TEXT raw_rel_path
        TEXT format
        TEXT sha256
        REAL sfreq_hz
        INTEGER n_channels
    }
    processing_runs {
        TEXT id PK
        TEXT recording_id FK
        INTEGER qc_passed
        TEXT pipeline_version
        TEXT output_path
    }
    epochs {
        TEXT id PK
        TEXT processing_run_id FK
        INTEGER epoch_index
        REAL t_start_s
        REAL t_end_s
    }
    features {
        TEXT id PK
        TEXT processing_run_id FK
        TEXT parquet_path
        TEXT sha256
    }
    models {
        TEXT id PK
        TEXT model_name
        TEXT track
        TEXT onnx_path
        REAL parity_max_diff
    }
    statistics_runs {
        TEXT id PK
        TEXT recording_id
        TEXT method
        TEXT result_status
        TEXT source_recording_sha256
    }
    participant_targets {
        TEXT id PK
        TEXT recording_id FK
        TEXT participant_id FK
        TEXT target_name
        TEXT task_type
    }
    ai_sessions {
        TEXT id PK
        TEXT scope_key
        TEXT recording_id
        TEXT execution_mode
    }
    ai_messages {
        TEXT id PK
        TEXT session_id FK
        TEXT role
        TEXT evidence_packet_sha256
    }
```

<details>
<summary>Additional supporting schema tables in SQLite</summary>

- **Recording & Audit Provenance:** `channels` (`ch_index`, `name`, `unit`, `montage`, `is_bad`), `events` (`onset_s`, `duration_s`, `code`), `labels` (`epoch_id`, `label_value`, `protocol_stage`), `predictions` (`abstain_reason`, `probabilities_json`), and `audit_logs` (`actor`, `action`, `entity_type`).
- **Statistics Detail Ledgers:** `statistics_descriptives`, `statistics_channel_pairs` (N×N correlations), and `statistics_assumptions` (normality/variance diagnostics).
- **Label Import Audits:** `dataset_label_imports` (`source_sha256`, `matched_count`, `unmatched_count`, `duplicate_count`).

</details>

---

## For Developers: Build from Source

<details>
<summary>Show developer prerequisites, architecture overview, test commands, and Windows packaging instructions</summary>

### Stack
- **Desktop Shell & IPC:** Tauri v2 + Rust (`rusqlite` SQLite WAL + sandboxed sidecar job runner)
- **Frontend:** React 19 + TypeScript 5.8 + Tailwind CSS 4.1
- **Scientific Worker (`python/eeg_worker`):** Python 3.12 (`uv` locked) + MNE + SciPy + statsmodels + scikit-learn + PyTorch + Braindecode + ONNX Runtime
- **Architecture & Spec Docs:** [`AGENTS.md`](AGENTS.md) · [`specs/constitution.md`](specs/constitution.md) · [`docs/setup/packaging-offline.md`](docs/setup/packaging-offline.md) · [`scripts/check-git-hygiene.sh`](scripts/check-git-hygiene.sh)

### Setup, Test & Package Commands (Windows PowerShell)

```powershell
# 1. Install locked Python environment, frontend packages, and git safety hook
uv sync --project python/eeg_worker --locked
npm --prefix apps/desktop ci
powershell -ExecutionPolicy Bypass -File .\scripts\install-git-hooks.ps1

# 2. Run verification suites
.\python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501
.\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -q --tb=short
npm --prefix apps/desktop run typecheck && npm --prefix apps/desktop test
cargo test -p eeg_workstation_core --locked

# 3. Build self-contained NSIS (.exe), WiX (.msi), portable ZIP & SHA256SUMS.txt inside target/
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython
```

</details>

---

## License & Citation

Released under **GNU General Public License v3.0 (`GPL-3.0-only`)** — see [`LICENSE`](LICENSE). Maintains academic education and non-commercial research use; questions or institutional inquiries can be directed to [`@Adrian463588`](https://github.com/Adrian463588).

```bibtex
@software{abidin2026eegworkstation,
  author       = {Abidin, Adrian Syah},
  title        = {{EEG Research Workstation}: Offline Post-Acquisition EEG Signal Processing, Quantitative EEG, and Statistical Analysis Desktop Application},
  year         = {2026},
  version      = {0.9.3},
  url          = {https://github.com/Adrian463588/eeg-research-workstation},
  note         = {Windows 11 x64 offline research software designed to support EEG research at HGI Studio, Faculty of Psychology, Universitas Gadjah Mada}
}
```
