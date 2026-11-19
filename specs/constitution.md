# Constitution — EEG Research Workstation (Windows Offline)

> Governs all architecture, specification, implementation, and verification decisions under Spec Kit + BMAD/OpenSpec SDD. Derived from `AGENTS.md`, `Reference1.md`, and `Reference_Github.md`.

## 1. Core Principles

1. **Offline-First & Local Sovereignty**
   - Every core workflow (EDF/BDF/FIF/BrainVision/EEGLAB import, multichannel visualization, preprocessing, feature extraction, ML/DL training, ONNX export, offline inference, SQLite persistence, and reporting) MUST run 100% locally on Windows 11 x64 with zero required cloud API, external server, or browser runtime.
   - Internet connectivity is permitted solely during developer bootstrap, dependency pinning, or explicit manual reference acquisition.

2. **Scientific Traceability & Raw Data Immutability**
   - Raw EEG recordings (`data/raw/`) MUST NEVER be modified, overwritten, or deleted in-place by any import, filtering, ICA, or export workflow.
   - Every processing run MUST produce a new derived artifact accompanied by a manifest recording exact parameters, filter bounds, montage/reference scheme, pipeline version, library versions, and source-file provenance.
   - All EEG tensors MUST preserve explicit metadata: channel names, physical units (`µV`), sampling rate (`Hz`), time intervals, event annotations, and provenance IDs. Both `[epochs, channels, samples]` raw time-series tensors and `[epochs, channels, features]` feature tensors MUST remain traceable to source epochs.

3. **Methodological Integrity & Leakage Prevention**
   - Dataset splits for training, validation, and testing MUST be grouped by **participant/subject before overlapping window segmentation**; windows from the same participant or session MUST NEVER cross train/validation/test partitions.
   - Evaluation MUST report subject-independent metrics (including Leave-One-Subject-Out / LOSO where dataset size permits), balanced accuracy, macro F1, per-class sensitivity/specificity, confusion matrices, and uncertainty/abstain thresholds.

4. **Non-Diagnostic & Research Ethics Guardrail**
   - Stress classification outputs represent **research correlations only** and MUST NEVER be framed, labeled, or marketed as psychological or medical diagnoses.
   - Sensitive participant data (EEG signals, psychological questionnaire scores such as VAS/PSS) MUST enforce pseudonymous `participant_id` storage, consent tracking, local access hygiene, and non-commit `.gitignore` isolation (`/data/`, `/database/`, `/models/`, `/reports/`).

5. **Modular Monolith (KISS, YAGNI, DRY, SOLID)**
   - Desktop shell & orchestration: **Tauri v2 + Rust** (`apps/desktop/`, `crates/`).
   - UI: **React + TypeScript + Tailwind CSS**.
   - Scientific EEG & ML training sidecar: **Python** (`python/eeg_worker/`) using MNE-Python, SciPy, NumPy, scikit-learn, PyTorch, Braindecode.
   - Portable inference: **ONNX + ONNX Runtime** (CPU default; CUDA optional, never critical-path blocking).
   - Metadata store: **SQLite**; large signal/feature matrices stored as **FIF / EDF / Parquet** or memory-mapped files, exchanging only file paths, metadata, and job status over local IPC (never raw sample streams over JSON IPC).
   - Microservices, Docker/Kubernetes in production runtime, cloud databases, and speculative abstractions are explicitly prohibited.

6. **Spec-Driven & Gate-Controlled Delivery (Spec Kit + BMAD)**
   - **BMAD Role Ownership**:
     - *Architect*: Enforces boundaries, schemas, IPC contracts, and invariants.
     - *Analyst*: Reconciles references, hardware/format unknowns, and empirical audit evidence.
     - *Developer*: Implements minimal-diff, TDD-verified changes strictly within approved gate scope.
     - *QA / Safety Officer*: Executes BDD/verification suites, ONNX parity tests, and stop-condition checks.
   - **Mandatory Gates**: No Gate 3 product implementation may start until Gate 0 (audit), Gate 1 (bootstrap & 15 references), and Gate 2 (specifications) pass AND hardware/format/goal unknowns in `Reference1.md` §12 are explicitly resolved or scoped.
