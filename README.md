# EEG Research Workstation (Windows Offline)

Offline-first desktop workstation for EEG signal ingestion, multichannel time-series inspection, reversible preprocessing, exploratory feature extraction, subject-disjoint stress classification, and verified ONNX inference on Windows 11 x64.

> **Research Notice:** **RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS.** Predictions require validated experimental protocols and human research oversight.

---

## Install & Jalankan Versi Terbaru (1-Klik — Windows 11 x64)

### Opsi A — Download & Jalankan 1-Klik Portable App (Paling Mudah)

1. Klik langsung link download versi terbaru (**`v0.2.0`**):
   - [**Download `EEG-Research-Workstation-v0.2.0-win64-portable.zip`**](https://github.com/Adrian463588/eeg-research-workstation/releases/latest/download/EEG-Research-Workstation-v0.2.0-win64-portable.zip) *(atau buka halaman [Releases Latest](https://github.com/Adrian463588/eeg-research-workstation/releases/latest))*
2. Ekstrak file ZIP ke folder pilihan (mis. `Desktop` atau `Documents`).
3. Klik ganda **`Run-EEG-Workstation.bat`** — **1 kali klik** otomatis memasang environment Python `3.12` + `MNE` / `SciPy` / `PyTorch` / `ONNX` (via Astral `uv`) lalu langsung membuka aplikasi desktop `eeg-research-workstation.exe`.

### Opsi B — Windows Installer (`.exe` Setup)

- [**Download `EEG-Research-Workstation-v0.2.0-win64-setup.exe`**](https://github.com/Adrian463588/eeg-research-workstation/releases/latest/download/EEG-Research-Workstation-v0.2.0-win64-setup.exe) -> klik ganda -> `Next -> Install` (bundel sumber Python sidecar ikut terpasang di folder aplikasi).

### Opsi C — 1-Baris PowerShell Installer + Shortcut Desktop (`gh` CLI)

```powershell
gh repo clone Adrian463588/eeg-research-workstation
cd eeg-research-workstation
powershell -ExecutionPolicy Bypass -File .\scripts\install-latest.ps1
```

*(Script `install-latest.ps1` otomatis mengunduh release terbaru, memverifikasi `SHA256SUMS.txt`, membuat shortcut Desktop **`EEG Research Workstation`**, menyiapkan sidecar Python, dan langsung membuka aplikasi. Untuk menjalankan langsung dari source clone, gunakan `.\scripts\run-workstation.ps1`.)*

---

## Architecture Overview

Built as a **local-first modular monolith** following Spec Kit + BMAD Spec-Driven Development (`specs/`, `openspec/specs/`, `design.md`):

- **Desktop Shell (`apps/desktop/`)**: Tauri v2 + Rust host + React 19 + TypeScript + Tailwind CSS v4 (1,440×900 / 1,280×720 obsidian/crimson clinical layout designed in FigCraft).
- **Application Core (`crates/core/`)**:
  - 12-table SQLite WAL provenance database (`crates/core/migrations/001_init.sql`)
  - Canonical workspace path sandbox (rejects `..`, UNC, and drive-escape paths) & SHA-256 verification
  - Sidecar supervisor (`EEG_WORKSPACE_ROOT` / `resources/python/` / ancestor discovery)
  - ONNX parity (`<= 1e-5`) and QC / channel-order `ABSTAIN` guardrails
  - Deferred optional P2 hardware trait (`crates/core/src/acquisition.rs`)
- **Scientific Sidecar (`python/eeg_worker/`)**: Isolated Python 3.12 environment (`uv`) powering:
  - Multi-format EEG ingestion (`.edf`, `.bdf`, `.vhdr`, `.set`, `.fif`, guided `.csv`/`.tsv`/`.xlsx`) into immutable read-only storage + SI-Volt `canonical_raw.fif`
  - Decimated min/max waveform envelope windowing (`< 1 MB`) and Welch PSD (Nyquist clamped)
  - Deterministic MNE preprocessing (QC scan, zero-phase FIR band-pass, notch, CAR, optional FastICA, epoching `[epochs, channels, samples]`)
  - Scientifically valid EEG feature extraction to Apache Parquet (`mean`, `sd`, `var`, `rms`, `ptp`, `line_length`, `zcr`, Hjorth Activity/Mobility/Complexity, spectral entropy, band power/ratios, and `faa_f4_f3`; HRV/SDNN cleanly omitted when ECG/RR data is absent)
  - Subject-disjoint dataset builder (`LeaveOneGroupOut` / `GroupKFold` grouped strictly by `participant_id` **before** overlapping windows — `INV-04`)
  - Dual-track CPU baseline training (`scikit-learn` Classical ML + PyTorch `CleanEEGNet`)
  - ONNX export (`skl2onnx` / `torch.onnx.export(..., dynamo=True, opset_version=18)`), parity gate (`<= 1e-5`), `ABSTAIN` verification, searchable PDF 1.4 / CSV / Parquet report export, and opt-in P2 `BrainFlow SyntheticBoard` adapter (`acquisition_p2.py`)

---

## Workspace Screens (FigCraft Baseline)

1. `01 Import` — Multi-format ingestion, SHA-256 read-only lock, tabular CSV/XLSX mapping wizard + row preview
2. `02 Overview` — Pipeline stepper, recording KPIs, 4-channel `µV` preview, channel quality bars, annotations
3. `03 Signal Explorer` — Multichannel trace canvas (`µV`), gain/montage controls, bad-channel inspector, `AnnotationModal`
4. `04 Preprocessing` — Reversible MNE cleaning stack, `< 3` good-channel ICA adequacy warning, live `JobProgress` + `Cancel Job`
5. `05 Feature Explorer` — Welch PSD chart, Condition EDA comparison, feature matrix, and `Parquet Schema` view
6. `06 Statistics & EDA` — Multichannel Exploratory Data Analysis, `N×N` (`32×32`) Pearson/Spearman correlation heatmap, participant-level hypothesis tests & ANOVA (`t`-tests, ANOVA/RM-ANOVA, MixedLM, FDR/Holm), CSV/XLSX/PDF/HTML export
7. `07 Datasets & Labels` — Protocol/PSS threshold modal (`VasPssModal`) + locked subject-disjoint split verifier (`INV-04`)
8. `08 Models` — Track A (`SVM-RBF`, `Random Forest`, `LDA`) & Track B (`EEGNet-v4`), training loss/F1 curve, leaderboard
9. `09 Results` — Persistent non-diagnostic banner (`INV-07`), LOSO metrics, confusion matrix, ONNX parity & `ABSTAIN` sandbox, `ReportExportModal`
10. `10 Settings` — Sandboxed workspace paths, sidecar diagnostics, SQLite backup (`VACUUM INTO`), P2 hardware status

---

> Compiled binaries under `target/release/` are excluded from Git commit history via `.gitignore` and DevSecOps policy. Ready-to-run Windows x64 builds are distributed via **GitHub Releases** ([`releases/latest`](https://github.com/Adrian463588/eeg-research-workstation/releases/latest)) and can be installed using the **Install & Jalankan Versi Terbaru (1-Klik)** guide at the top of this page.

---

## Repository Structure

```text
EEGPROJECT/
├── AGENTS.md                  # Agent & project operating contract
├── design.md                  # Canonical UI/UX & FigCraft specification
├── Cargo.toml                 # Rust workspace root (crates/core, apps/desktop/src-tauri)
├── apps/desktop/              # React 19 + TS + Tailwind v4 frontend & Tauri v2 host
├── crates/core/               # Rust SQLite provenance, path sandbox, sidecar & ONNX guards
├── python/eeg_worker/         # Python 3.12 MNE/SciPy/PyTorch/ONNX scientific worker
├── design/                    # Editable .figcraft file, design tokens & exported PNGs
├── specs/ & openspec/specs/   # Spec Kit + BMAD architectural & gate contracts
├── docs/setup/                # Toolchain audit, reference audit, offline packaging notes
├── scripts/                   # Windows release packaging helper (package-windows.ps1)
├── reference/MANIFEST.md      # Pinned metadata for 15 read-only external references
└── tests/                     # Pytest scientific invariant & ONNX parity test suites
```

---

## Verification Commands

### Python Scientific Worker & Lint

```powershell
.\python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501
.\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -v
```

### Frontend (`apps/desktop`)

```powershell
cd apps\desktop
npm test
npm run typecheck
npm run build
```

### Rust Core & Tauri Workspace

```powershell
cargo test --workspace
```

### Windows Release & NSIS Packaging (`T015`)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1
```

> Outputs compile to `target/release/eeg-research-workstation.exe` and `target/release/bundle/nsis/EEG Research Workstation_0.1.0_x64-setup.exe`. See [`docs/setup/packaging-offline.md`](docs/setup/packaging-offline.md) for sidecar `.venv` staging and clean air-gapped Windows 11 VM verification steps.
