# Requirements & BDD Specifications — EEG Research Workstation

> Status: Gate 2 Draft (Spec Kit + BMAD/OpenSpec BDD).
> Sources: `Reference1.md`, `Reference_Github.md`, `AGENTS.md`.

## 1. Scope & Open Device Assumptions (Unconfirmed Until Verified)

Per `AGENTS.md` Gate 0 and `Reference1.md` §12, the following external inputs remain **UNKNOWN / UNCONFIRMED** until supplied by the researcher:
1. **Target EEG Hardware**: Brand/model unknown (candidates: OpenBCI, Muse, Emotiv, NeuroSky, clinical EEG, or proprietary "Health" vendor software).
2. **Primary Export Format**: Unknown until sample files are provided (standard: `.edf`/`.edf+`, `.bdf`, `.vhdr`/`.eeg`/`.vmrk`, `.set`/`.fdt`, `.fif`; non-standard: `.csv`/`.tsv`, Excel, or proprietary binary).
3. **Primary Operational Priority**: Offline batch processing + AI stress training (MVP), reader/preprocessing only, or real-time live acquisition + stress inference.

**Rule**: MVP (`P0`) MUST NOT depend on any unverified proprietary vendor SDK or live headset hardware; it operates offline on standard EEG formats (`EDF`, `EDF+`, `BDF`, `BrainVision`, `EEGLAB`, `FIF`) and validates with synthetic/public benchmark data.

---

## 2. Priority Tiers

- **P0 (MVP Core)**: Modules A (Import), B (Viewer), C (Preprocessing), D (Feature Extraction), Metadata/SQLite provenance, and Windows offline shell.
- **P1 (AI Workbench & ONNX)**: Modules E (Stress Labeling & Dataset Builder), F (Classical ML + EEGNet/Braindecode Training), G (ONNX Export, Parity, Offline Inference), H (Reports: PDF/CSV/Parquet).
- **P2 (Extended Acquisition)**: Live EEG acquisition & LSL streaming via BrainFlow / OpenBCI / Chords-LSL patterns (deferred until hardware confirmed).

---

## 3. System Invariants (Non-Negotiable)

| ID | Invariant | Enforcement Layer |
| --- | --- | --- |
| INV-01 | Raw EEG files under `data/raw/` are read-only; no processing run modifies original bytes or headers. | Rust file layer + Python worker |
| INV-02 | Every signal/epoch/feature tensor stores `channel_names`, `units` (`µV`), `sfreq` (`Hz`), `time_interval`, and `source_recording_id`. | Python MNE/Parquet writer + SQLite schema |
| INV-03 | IPC between Rust core and Python sidecar passes file paths, job IDs, and summary JSON — never full sample arrays over JSON IPC. | Tauri IPC / Sidecar protocol |
| INV-04 | Dataset train/val/test and CV splits group strictly by `subject_id` BEFORE overlapping epoch/window generation. | Dataset splitter (`GroupKFold` / `LeaveOneGroupOut`) |
| INV-05 | Every ONNX model bundle includes sidecar pipeline manifest (`channel_order`, `sfreq`, `epoch_samples`, `filters`, `reref`, `scaler_params`, `labels`, `qc_thresholds`, `abstain_rule`, `pipeline_version`). | ONNX Exporter & Rust Registry |
| INV-06 | Python vs ONNX Runtime output difference on identical preprocessed tensors MUST satisfy `max_abs_diff <= 1e-5` (float32) before promotion to production inference. | Verification Suite |
| INV-07 | UI and reports MUST display a non-diagnostic research disclaimer on all stress prediction views and exports. | React UI + Report Generator |
| INV-08 | Offline CPU execution MUST succeed cleanly with zero internet access and zero GPU/CUDA requirement. | Rust + Python + ONNX Runtime CPU EP |

---

## 4. Functional Requirements & BDD Scenarios

### FR-01 [P0] — Offline EEG Data Import (Module A)
- **Requirement**: Import `.edf`, `.edf+`, `.bdf`, BrainVision (`.vhdr` + `.eeg` + `.vmrk`), EEGLAB (`.set` + `.fdt`), and `.fif` recordings via MNE-Python; support optional `.csv`/`.tsv` only with explicit user-supplied column mapping, unit (`µV`/`V`), sampling rate (`Hz`), and channel names. Compute SHA-256 hash, copy/register read-only provenance in SQLite (`recordings`, `channels`, `events`), and never mutate the source file.
- **BDD Scenarios**:
  - **Scenario: Valid EDF/FIF Import**
    - *Given* a valid multi-channel `.edf` or `.fif` file on local disk and an initialized SQLite workspace database
    - *When* the user triggers import through the Desktop UI
    - *Then* the Rust core validates path safety and SHA-256 checksum, invokes the Python worker to parse headers via MNE, persists `recordings`, `channels`, and `events` rows in SQLite, and leaves the original file hash byte-identical.
  - **Scenario: CSV Import Missing Required Metadata**
    - *Given* a `.csv` file without an explicit sampling rate (`sfreq`) or voltage unit specification
    - *When* the user submits import without supplying those fields
    - *Then* the system rejects import with an explicit validation error identifying the missing metadata fields and writes zero partial database rows.

### FR-02 [P0] — Multichannel Signal & Spectral Viewer (Module B)
- **Requirement**: Render multichannel EEG waveforms in `µV` over a navigable timeline with event markers, sampling rate, montage (e.g., 10–20), bad/disconnected channel indicators, Power Spectral Density (PSD), and spectrogram views using efficient decimated/windowed buffers (Canvas/WebGL/Plotly).
- **BDD Scenarios**:
  - **Scenario: Navigable Multichannel Rendering**
    - *Given* an imported recording with `>= 8` channels and `>= 60 s` duration
    - *When* the researcher pans or zooms the time window or toggles channel visibility/bad-channel flags
    - *Then* the UI fetches only the requested decimated window via file/mmap cache without transferring the entire raw recording over JSON IPC, displays amplitudes in `µV`, and marks flagged bad channels visually.

### FR-03 [P0] — Auditable EEG Preprocessing Engine (Module C)
- **Requirement**: Execute configurable, reproducible preprocessing pipelines using MNE-Python: channel/sampling validation, bad-channel detection/interpolation, band-pass filter (e.g., default research template 1–40 Hz), optional notch filter (e.g., 50 Hz for Indonesia mains or 60 Hz), re-referencing (average / linked mastoid per montage), ICA / EOG artifact removal, epoch segmentation (e.g., 2–4 s window, configurable overlap), resampling (e.g., 128/256 Hz), and signal quality checks (QC pass/fail). Persist every run in `processing_runs` and derived `[epochs, channels, samples]` artifacts under `data/processed/`.
- **BDD Scenarios**:
  - **Scenario: Reproducible Preprocessing Run**
    - *Given* a registered raw recording and an explicit parameter JSON (band-pass, notch, re-reference, epoch length)
    - *When* the preprocessing job executes
    - *Then* a new derived `.fif`/`.parquet` dataset and JSON manifest (including MNE/SciPy versions and parameters) are written under `data/processed/`, `processing_runs` and `epochs` are logged in SQLite, and `data/raw/` remains untouched.
  - **Scenario: Corrupt or All-Flat Channel Handling**
    - *Given* a recording containing a flatline or NaN channel
    - *When* QC runs before/during preprocessing
    - *Then* the QC check flags the affected channel as bad, records the QC reason in `processing_runs`, and prevents silent NaN propagation into feature or tensor outputs.

### FR-04 [P0] — EEG Feature Extraction & Explorer (Module D)
- **Requirement**: Extract structured `[epochs, channels, features]` tensors into Parquet with full provenance (`features` table): spectral power (Delta 0.5–4 Hz, Theta 4–8 Hz, Alpha 8–13 Hz, Beta 13–30 Hz, Gamma 30–45+ Hz — absolute & relative), band ratios (Theta/Beta, Alpha/Beta), statistical moments (mean, variance, RMS), complexity (Hjorth parameters, sample entropy), spatial (frontal alpha asymmetry when Fp/F left-right pairs exist), connectivity (coherence), and time-frequency (STFT/wavelet). Provide an interactive Feature Explorer comparing distributions across conditions.
- **BDD Scenarios**:
  - **Scenario: Feature Extraction with Missing Frontal Pairs**
    - *Given* preprocessed epochs whose montage lacks symmetric frontal electrodes (`F3`/`F4` or `Fp1`/`Fp2`)
    - *When* feature extraction runs with Frontal Alpha Asymmetry enabled
    - *Then* spectral/statistical/Hjorth features are computed for available channels and Frontal Alpha Asymmetry is explicitly omitted or recorded as `unavailable_channel_pair` rather than crashing or substituting wrong channels.

### FR-05 [P1] — Stress Protocol Labeling & Subject-Level Dataset Builder (Module E)
- **Requirement**: Support research protocol stage mapping (Baseline, Task/Stressor, Recovery) and subjective assessment linkage (e.g., VAS/PSS scores with pre-declared class thresholds) stored in `labels` with `label_source` and `consent_ref`. Enforce subject-level grouping and dataset versioning before any window/overlap split.
- **BDD Scenarios**:
  - **Scenario: Leakage-Free Subject Split Enforcement**
    - *Given* multiple participants each having overlapping 2–4 s EEG epochs
    - *When* the user builds a train/validation/test split or LOSO fold specification
    - *Then* the splitter groups strictly by `participant_id` BEFORE window indexing, guaranteeing `intersection(train_subjects, val_subjects, test_subjects) == empty` and recording the split manifest checksum.

### FR-06 [P1] — Dual-Track ML & Deep Learning Workbench (Module F)
- **Requirement**: Train and evaluate two independent tracks on CPU (with optional CUDA if compatible):
  1. **Classical ML**: SVM, Random Forest, Logistic Regression, LDA, Gradient Boosting on `[epochs, channels, features]`.
  2. **Deep Learning**: EEGNet (and optionally 1D CNN / Braindecode architectures) on `[epochs, channels, samples]`.
  Report subject-independent / LOSO macro F1, balanced accuracy, per-class sensitivity/specificity, confusion matrix, and probability calibration metrics.
- **BDD Scenarios**:
  - **Scenario: Baseline Classical ML & EEGNet CPU Smoke Training**
    - *Given* a versioned multi-subject dataset with at least 2 classes and subject-grouped splits
    - *When* the researcher runs SVM/Random Forest and EEGNet training on CPU
    - *Then* both pipelines train deterministically with fixed random seeds, store model artifacts and evaluation metrics (`macro_f1`, `balanced_accuracy`, `confusion_matrix`) under `models/experiments/`, and never mix subject windows across folds.

### FR-07 [P1] — ONNX Export, Parity Verification & Offline Inference (Module G)
- **Requirement**: Export PyTorch models via `torch.onnx.export(..., dynamo=True)` and supported scikit-learn pipelines via `skl2onnx`, bundled with the complete preprocessing/channel/normalization/label/abstain manifest. Execute an automated Python-vs-ONNX-Runtime parity test (`max_abs_diff <= 1e-5`) before registering the model in `models`. Run offline CPU inference via Rust `ort` / ONNX Runtime (or worker fallback) with signal quality & uncertainty abstain handling, logging results in `predictions`.
- **BDD Scenarios**:
  - **Scenario: ONNX Export & Numerical Parity Gate**
    - *Given* a trained EEGNet PyTorch model or scikit-learn classifier and representative validation inputs
    - *When* ONNX export executes
    - *Then* an `.onnx` artifact and `pipeline_manifest.json` are generated, parity verification passes with `max_abs_diff <= 1e-5` between Python and ONNX Runtime CPU predictions, and any parity violation blocks promotion to the inference registry.
  - **Scenario: Low-Quality Signal Abstain During Inference**
    - *Given* an EEG segment failing signal quality thresholds (excessive amplitude/artifact or channel mismatch against the model's `channel_order`)
    - *When* offline inference runs
    - *Then* the inference engine returns `status = "ABSTAIN"` with explicit QC failure reason rather than emitting a misleading stress prediction.

### FR-08 [P1] — Offline Reporting & Audit Trail (Module H)
- **Requirement**: Generate reproducible research reports (PDF, CSV, Parquet) summarizing recording provenance, preprocessing parameters, QC stats, feature summaries, model evaluation metrics, and non-diagnostic disclaimers, while logging actions in SQLite `audit_logs`.

### FR-09 [P0/P1] — Windows Offline Packaging & Sidecar Delivery
- **Requirement**: Package as a native Windows x64 installer (`.exe` NSIS/WiX via Tauri v2) bundling React assets, Rust core binary, frozen/standalone Python sidecar runtime, ONNX Runtime libraries, and offline WebView2 provisioning strategy (Fixed Version or Offline Evergreen bootstrapper fallback).

### FR-10 [P2] — Live EEG Acquisition (Deferred Until Hardware Confirmed)
- **Requirement**: Optional BrainFlow / LSL streaming adapter architecture reserved behind a clean acquisition interface; MUST NOT block offline batch MVP (`P0`/`P1`).

---

## 5. Non-Functional Requirements

- **NFR-01 (Offline Determinism)**: Application passes end-to-end offline execution test with network adapters disabled after installation.
- **NFR-02 (Memory & IPC Efficiency)**: Opening a 500 MB EDF/FIF file does not exceed 1.5 GB RAM in UI/Rust layers and transfers `< 1 MB` per IPC viewport scroll call.
- **NFR-03 (Reproducibility)**: Every processed artifact, training experiment, and ONNX prediction links deterministically to library versions, random seeds, and git/pipeline hashes.
- **NFR-04 (Security & Privacy)**: File path canonicalization prevents traversal; raw data stays local; no telemetry or external network calls are initiated by the app.
- **NFR-05 (Accessibility & UI Quality)**: Desktop UI uses semantic HTML controls, visible focus states, WCAG 2.2 AA contrast, clear empty/loading/error states, and zero clinical-diagnosis framing.
- **NFR-06 (Portability Hook)**: ONNX artifact + `pipeline_manifest.json` contract avoids custom non-standard ONNX ops so compatible models can later be reused in Android Jetpack Compose / ONNX Runtime Mobile if preprocessing matches.
