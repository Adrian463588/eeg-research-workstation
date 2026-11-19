# Tasks — EEG Research Workstation (Spec Kit + BMAD)

> Status: Gate 3 Implementation Complete (`T001`–`T016`: Python worker + `T016` P2 adapter behind opt-in flag, Rust core + Tauri v2 desktop, 9-screen React/TS FigCraft UI, and `T015` Windows x64 release `.exe` + NSIS setup build compiled; clean offline VM installation QA remains pending target VM execution per `AGENTS.md`).

## BMAD Role Legend
- **Architect**: Boundaries, schemas, IPC contracts, ONNX manifest schema, ADRs.
- **Analyst**: Reference code audit, dataset/label protocol validation, hardware format mapping.
- **Developer**: Minimal-diff TDD implementation (`RED -> GREEN -> KEEP`).
- **QA / Safety**: BDD acceptance suites, subject-split leakage tests, ONNX numerical parity, offline/CPU checks.

---

## Phase 0 — Spec & Foundation Contracts (Prerequisites for Gate 3)

- **T001 [Architect / Developer] — Initialize Rust Workspace, Tauri v2 Shell & React/TS/Tailwind Skeleton**
  - *Inputs*: `specs/plan.md`, `specs/constitution.md`
  - *Outputs*: `apps/desktop/` (React + TS + Tailwind + Tauri v2), `crates/core/` (SQLite migrations, file registry, sidecar supervisor)
  - *Prerequisites*: Gate 0, Gate 1, Gate 2 approval
  - *Traces to*: FR-09, INV-01, INV-03, NFR-04
  - *Verification*: `cargo check`, `cargo test`, `npm run build`, empty Tauri window launches offline without console errors.

- **T002 [Architect / Developer] — SQLite Provenance Schema & Safe Path Storage Layer**
  - *Inputs*: `specs/plan.md` §4 (`participants`, `sessions`, `recordings`, `channels`, `events`, `processing_runs`, `epochs`, `labels`, `features`, `models`, `predictions`, `audit_logs`)
  - *Outputs*: Versioned SQLite migrations in `crates/core/migrations/`, canonical path sandbox under `data/`, SHA-256 checksum registration
  - *Prerequisites*: T001
  - *Traces to*: INV-01, INV-02, NFR-03, NFR-04
  - *Verification*: Unit tests verify path traversal rejection (`..`, UNC paths) and read-only raw file checksum integrity.

- **T003 [Architect / Developer] — Python Scientific Sidecar CLI & IPC Contract**
  - *Inputs*: `python/eeg_worker/pyproject.toml`, `specs/plan.md` §3 (file/mmap-backed JSONL IPC)
  - *Outputs*: `python/eeg_worker/` CLI entrypoint (`health`, `inspect`, `window`, `preprocess`, `extract-features`, `train`, `export-onnx`, `infer-verify`)
  - *Prerequisites*: T001
  - *Traces to*: INV-03, INV-08, NFR-02
  - *Verification*: Rust-to-Python sidecar roundtrip test returns version manifest and handles worker timeout/error JSON cleanly.

---

## Phase 1 — P0: Offline EEG Reader & Multichannel Viewer (MVP)

- **T004 [Developer / Analyst] — Offline EEG Importer (`EDF/EDF+/BDF/BrainVision/EEGLAB/FIF` + Strict `CSV`)**
  - *Inputs*: MNE-Python readers, `MNELAB` & `EEG-EDF-Visualizer` reference audit findings
  - *Outputs*: Python `import_recording` module + Rust command `import_eeg_file`
  - *Prerequisites*: T002, T003
  - *Traces to*: FR-01, INV-01, INV-02
  - *Verification*: Synthetic `.edf` / `.fif` import populates `recordings`, `channels`, `events`; CSV without `sfreq` or unit fails cleanly; raw file SHA-256 unchanged.

- **T005 [Developer] — Decimated Multichannel Waveform, Montage & PSD/Spectrogram Cache**
  - *Inputs*: Imported recordings, `EEG-EDF-Visualizer` & `mne-qt-browser` reference patterns
  - *Outputs*: Windowed binary/float32 viewport fetcher + Welch PSD / STFT computation in Python/Rust
  - *Prerequisites*: T004
  - *Traces to*: FR-02, INV-02, NFR-02
  - *Verification*: Benchmarks confirm `< 1 MB` IPC payload per pan/zoom step and accurate `µV` scaling + bad-channel flag propagation.

- **T006 [Developer / QA] — React Multichannel EEG Viewer UI (Canvas/Plotly)**
  - *Inputs*: T005 backend endpoints, WCAG 2.2 AA & Anti-Slop UI standards
  - *Outputs*: Data Import & Signal Viewer screens (`loading`, `empty`, `error`, `content` states, montage display, bad-channel toggle, PSD tab)
  - *Prerequisites*: T005
  - *Traces to*: FR-02, NFR-05
  - *Verification*: Vitest/Playwright UI tests verify keyboard navigation, empty/error states, bad-channel marking, and zero horizontal overflow at desktop widths.

---

## Phase 2 — P0: Auditable Preprocessing & Feature Extraction

- **T007 [Developer / Analyst] — Reproducible MNE Preprocessing & QC Engine**
  - *Inputs*: `MNE-Python`, `EEGPrep` reference audit, `specs/requirements.md` FR-03
  - *Outputs*: Filter (`band-pass`, `notch 50/60 Hz`), bad-channel detection, re-referencing, optional ICA, epoching (`2–4 s`), QC pass/fail, derived `.fif`/`.parquet` + JSON manifest
  - *Prerequisites*: T004
  - *Traces to*: FR-03, INV-01, INV-02, NFR-03
  - *Verification*: Test verifies flatline/NaN channel detection, deterministic output checksums, and preserved `[epochs, channels, samples]` metadata.

- **T008 [Developer / Analyst] — Feature Extraction Pipeline & Feature Explorer**
  - *Inputs*: Preprocessed `[epochs, channels, samples]` artifacts, `EEG-Toolbox` reference insights
  - *Outputs*: Parquet `[epochs, channels, features]` writer (Delta/Theta/Alpha/Beta/Gamma absolute & relative power, ratios, statistical moments, Hjorth, sample entropy, frontal alpha asymmetry, coherence, STFT/wavelet) + Feature Explorer UI
  - *Prerequisites*: T007
  - *Traces to*: FR-04, INV-02
  - *Verification*: Tests confirm graceful handling when frontal channel pairs (`F3`/`F4`, `Fp1`/`Fp2`) are absent and verify exact feature column provenance.

---

## Phase 3 — P1: Stress Dataset Builder & Dual-Track ML/DL Workbench

- **T009 [Analyst / Developer] — Protocol Labeling & Subject-Grouped Splitter**
  - *Inputs*: `participants`, `sessions`, `events`, `labels`, psychological protocol thresholds (`Baseline`, `Task`, `Recovery`, VAS/PSS)
  - *Outputs*: Dataset builder with `GroupKFold` / `LeaveOneGroupOut` grouped strictly by `participant_id` BEFORE overlapping window generation
  - *Prerequisites*: T008
  - *Traces to*: FR-05, INV-04
  - *Verification*: Adversarial leakage test confirms overlapping windows from the same participant/session NEVER appear across train and val/test splits.

- **T010 [Developer / QA] — Classical ML Baseline Track (`SVM`, `RandomForest`, `LDA`, `LogReg`, `GBM`)**
  - *Inputs*: Versioned `[epochs, channels, features]` Parquet dataset + subject-grouped splits
  - *Outputs*: `scikit-learn` training pipeline, LOSO/subject-independent evaluator (`macro_f1`, `balanced_accuracy`, sensitivity/specificity, confusion matrix, calibration)
  - *Prerequisites*: T009
  - *Traces to*: FR-06, INV-04, INV-08
  - *Verification*: CPU smoke test on multi-subject synthetic dataset passes with deterministic seed reproducibility.

- **T011 [Developer / QA] — Deep Learning Track (`EEGNet` / `Braindecode`)**
  - *Inputs*: Versioned `[epochs, channels, samples]` tensor dataset + subject-grouped splits, `Braindecode` & `EEGNet-PyTorch` reference audit
  - *Outputs*: PyTorch CPU-default (optional CUDA) EEGNet training & subject-independent evaluator
  - *Prerequisites*: T009
  - *Traces to*: FR-06, INV-04, INV-08
  - *Verification*: CPU smoke training runs end-to-end on `[batch, channels, samples]` without GPU requirement and saves reproducible metrics.

---

## Phase 4 — P1: ONNX Export, Parity, Offline Inference & Reporting

- **T012 [Architect / Developer / QA] — ONNX Export (`dynamo=True` / `skl2onnx`) & Parity Gate**
  - *Inputs*: Trained scikit-learn / PyTorch models, `pipeline_manifest.json` schema
  - *Outputs*: `.onnx` model bundle + manifest (`channel_order`, `sfreq`, `epoch_samples`, filters, scaler, labels, QC/abstain thresholds) + parity verifier
  - *Prerequisites*: T010, T011
  - *Traces to*: FR-07, INV-05, INV-06
  - *Verification*: Automated parity test asserts `max_abs_diff <= 1e-5` between Python inference and ONNX Runtime CPU predictions; mismatch blocks model registration.

- **T013 [Developer / QA] — Rust Offline ONNX Inference Engine & Abstain Guardrail**
  - *Inputs*: Registered `.onnx` bundle + `pipeline_manifest.json`
  - *Outputs*: Rust `ort` (or verified ORT C-API / sidecar) offline batch predictor + QC/uncertainty `ABSTAIN` logic + `predictions` SQLite logging + non-diagnostic UI banner
  - *Prerequisites*: T012
  - *Traces to*: FR-07, INV-06, INV-07, INV-08
  - *Verification*: Test verifies `ABSTAIN` output on corrupted/channel-mismatched epochs and checks visible non-diagnostic disclaimer in UI.

- **T014 [Developer] — Offline PDF / CSV / Parquet Research Report Exporter**
  - *Inputs*: SQLite provenance, QC metrics, evaluation summaries, predictions
  - *Outputs*: Report generator (`reportlab` / Typst or structured CSV/Parquet export) with audit log entries
  - *Prerequisites*: T008, T013
  - *Traces to*: FR-08, INV-07
  - *Verification*: Generated PDF/CSV/Parquet contains provenance hashes, pipeline parameters, metrics, and non-diagnostic disclaimer.

---

## Phase 5 — P1/P2: Windows Offline Packaging & Optional Acquisition

- **T015 [Architect / QA] — Windows x64 Offline Installer (`.exe`), Bundled Sidecar & WebView2 Strategy**
  - *Inputs*: Tauri v2 bundler, frozen/standalone Python runtime, ONNX Runtime DLLs, WebView2 offline/bootstrapper policy
  - *Outputs*: Reproducible Windows build pipeline producing offline installer `.exe` tested in clean offline Windows environment
  - *Prerequisites*: T001–T014
  - *Traces to*: FR-09, NFR-01
  - *Verification*: Clean install test runs offline (network disabled) and passes import -> preprocess -> ONNX inference smoke workflow.

- **T016 [Analyst / Developer] — P2 Live Acquisition Adapter Interface (Deferred)**
  - *Inputs*: Confirmed EEG hardware & SDK (`BrainFlow` / `OpenBCI` / `Chords-LSL-Visualizer` patterns)
  - *Outputs*: Optional acquisition trait/worker interface behind feature flag
  - *Prerequisites*: Hardware confirmation (`Reference1.md` §12) + T004
  - *Traces to*: FR-10
  - *Verification*: Synthetic BrainFlow board playback smoke test (only enabled when P2 is explicitly scoped).
