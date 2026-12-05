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

**A free, completely offline Windows desktop application for EEG research.** Import brain recordings, inspect and clean signals, generate QEEG scalp brain maps, run guarded statistical tests, train leakage-free machine learning models, and ask **GelombangAI** (a local AI assistant grounded in your actual measurements and EEG literature) to help interpret results.

> **Research scope notice:** Intended strictly for academic research and education on recorded EEG data — **not for medical or clinical diagnosis**. Created by **Adrian Syah Abidin** to support psychophysiology and EEG studies at **HGI Studio**, Faculty of Psychology, **Universitas Gadjah Mada (UGM)**, Indonesia.

## Download & installation

[![Download Windows Installer](https://img.shields.io/badge/Download_for_Windows-v0.9.0_Installer_(.exe)-E5484D?style=for-the-badge&logo=windows)](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-setup.exe) [![All GitHub Releases](https://img.shields.io/badge/All_Releases-v0.9.0-2B3137?style=for-the-badge&logo=github)](https://github.com/Adrian463588/eeg-research-workstation/releases)

| Download Option | Best For | Link |
| --- | --- | --- |
| **Windows Installer (`.exe`)** | Most users — adds Desktop & Start Menu shortcuts and bundles the full Python EEG engine & offline PDF manual | [**Download `EEG-Research-Workstation-v0.9.0-win64-setup.exe`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-setup.exe) |
| **Portable Edition (`.zip`)** | USB drives or university lab PCs without admin install rights (unzip and open `Run-EEG-Workstation.bat`) | [**Download `EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip) |
| **Checksum File** | Optional SHA-256 verification (`Get-FileHash`) after downloading | [**Download `SHA256SUMS.txt`**](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/SHA256SUMS.txt) |

### 3-Step Quick Start (No Terminal Needed)

1. **Download & install:** Run [`EEG-Research-Workstation-v0.9.0-win64-setup.exe`](https://github.com/Adrian463588/eeg-research-workstation/releases/download/v0.9.0/EEG-Research-Workstation-v0.9.0-win64-setup.exe) and click **Next -> Install** (everything is self-contained inside the installer; no separate Python or Node installation is required).
2. **Open your EEG data:** Launch **EEG Research Workstation**, then choose **Import EEG** (for one file) or **Batch EEG** (for a participant folder, `.zip`, or `.rar` study archive).
3. **Explore & analyze:** Follow the guided left-hand workflow to clean signals, view QEEG brain maps, run statistics, or click **Interpret results** to open **AI Research Assistant** (optional local [Ollama](https://ollama.com/) at `127.0.0.1:11434` with e.g. `gemma4:e2b` / `gemma4:e4b`; all processing, QEEG, statistics, and ML work 100% without Ollama).

- **Requirements:** Windows 11 x64 or Windows 10 x64 (`2009+`). Runs cleanly on standard CPU laptops (NVIDIA GPU is optional).
- **What's new in `v0.9.0`:** Read [`CHANGELOG.md`](CHANGELOG.md) or browse [GitHub Releases](https://github.com/Adrian463588/eeg-research-workstation/releases).

---

**Jump to:** [Why Use This App?](#why-use-eeg-research-workstation) · [Menu Tour (`15` Screens)](#menu-tour) · [How It Works](#how-a-research-session-flows) · [Supported Formats](#supported-eeg-file-formats) · [Manual & Help](#user-manual--offline-help) · [Safety & Privacy](#research-safety--data-privacy) · [Build from Source](#for-developers-build-from-source)

---

## Why Use EEG Research Workstation?

- **100% Local & Private:** Your participant EEG recordings stay strictly on your computer. Original files are locked read-only and never uploaded anywhere.
- **No Coding Required:** Clean visual controls guide you from raw EEG import through MNE preprocessing, spectral analysis, QEEG topomaps, statistics, and machine learning.
- **Built-In Scientific Guardrails:** Statistical tests check group validity before reporting p-values, QEEG flags restricted frequency bands automatically (`1–40 Hz` vs Gamma), and ML splits strictly by participant so sessions from the same person never leak across train and test sets.
- **Plain-Language AI Assistant (`GelombangAI`):** Click **Interpret results** from Signal Explorer, Preprocessing, Feature Explorer, Statistics, QEEG, or Model Results to inspect summaries grounded in your measured numbers and peer-reviewed EEG references.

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

---

## Menu Tour

All captures below show `v0.9.0` menus using safe workspace fixtures and the public EEGMAT sample recording (`Subject00_1_baseline.edf`, ODC-By v1.0) with no private participant records.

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

# 3. Build self-contained NSIS installer, portable ZIP & SHA256SUMS.txt inside target/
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
  version      = {0.9.0},
  url          = {https://github.com/Adrian463588/eeg-research-workstation},
  note         = {Windows 11 x64 offline research software designed to support EEG research at HGI Studio, Faculty of Psychology, Universitas Gadjah Mada}
}
```
