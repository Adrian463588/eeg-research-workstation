# Feature Specification: Sprint 15 — EEG AI Research Assistant & Competition Readiness

**Feature Branch**: `codex/sprint-15-ai-research-assistant`  
**Created**: 2026-12-01  
**Status**: Active SDD  
**Target Release**: Windows x64 Offline Research Workstation (`v0.9.0` / `AGENTS.md` §1–§6 compliant)

## 1. Mission & Non-Negotiable Invariants

- **No Fake Features / No Dummy Results / No AI Slop / Real Scientific Computation.**
- **Local-First & Offline-Capable:** Core EEG processing, QEEG topomaps, EDA/statistics, ML/DL training/ONNX inference, and local Ollama AI execution work strictly without cloud connectivity.
- **Non-Diagnostic Guardrail:** The software and its AI Research Assistant NEVER claim medical diagnosis, clinical screening, or normative Z-scores without an approved reference database.
- **Immutability & Leakage Prevention:** Raw recordings stay read-only (`SHA-256` verified); overlapping window slicing occurs strictly inside participant-grouped folds (`group_before_windowing = True`); preprocessing transforms (imputing, scaling) fit inside training folds only.
- **Evidence Grounding:** The LLM never computes primary EEG numbers. Every AI interpretation binds to an immutable read-only `EvidencePacket` (`schema_version = "1.0"`) with explicit `unavailable` fields for missing data, strict ID resolution, numeric grounding verification, and stale-context invalidation.

---

## 2. User Scenarios & Prioritized Epics (P0 First; P1 Deferred Until P0 Green)

### User Story 1 — Production UI Cleanup, Streamlined Navigation & Accessibility (EP-01, EP-02, Priority: P0)
As a psychology researcher, I want clean researcher-oriented navigation without rigid numbers, hidden developer generators, or internal jargon so I can operate the workstation confidently on my desktop or laptop.

- **AT01 (`S15-001`–`S15-004`):** Production views (`Import EEG`, `Batch EEG`, `Overview`, `Signal Explorer`, `Preprocessing`, `Feature Explorer`, `Statistics & EDA`, `Research Workbench`, `QEEG Brain Mapping`, `Datasets & Labels`, `Model Training`, `Model Results`, `AI Research Assistant`, `Settings`) expose zero synthetic benchmark generators, zero developer test buttons (`Generate 6-Subject Benchmark`, `Generate Synthetic Sample`), and zero internal IDs/jargon (`INV-01`, `INV-04`, `INV-07`, `Tauri Desktop IPC Connected`, `SQLite Participant & Label Inventory`).
- **AT02 (`S15-005`–`S15-006`):** Responsive layout (`1024x768`, `1280x720`, `1440x900`, `1920x1080`) and zoom (`100%`, `125%`, `150%`) render with zero horizontal overflow, clean keyboard navigation, visible focus rings, dark Scientific Minimalism (`#0B0C0F`/`#17191E`/`#E5484D`), and `0` critical/serious `axe-core` WCAG 2.2 AA violations.

### User Story 2 — Flexible Datasets, External Label Import & Verified Science (EP-03, EP-04, Priority: P0)
As a researcher, I want to manage real participant/batch recordings, import behavioral or experimental labels from CSV/Excel with explicit mismatch auditing, or explore unlabeled EEG without artificial barriers.

- **AT03 (`Scientific Pipeline`):** Real EDF/BDF ingestion (`A1`, `POST KONTROL`), preprocessing (`1–40 Hz` / `1–45 Hz`), Welch PSD & band power agree against independent SciPy/NumPy reference math (`rtol <= 1e-4`), QEEG coordinates/scalp masks match validated geometry, and statistical participant aggregation avoids pseudoreplication.
- **AT04 (`S15-007`–`S15-009`):** Importing external `.csv`/`.xlsx` label sheets displays exact matches, unmatched recordings, unmatched external labels, duplicate keys, missing values, and class/target balance without inventing missing labels; exports `label_audit.csv`. Unlabeled cohorts remain usable for QEEG & EDA.

### User Story 3 — Leakage-Free ML/DL Modeling, Regression & Real Model Results (EP-05, EP-06, Priority: P0)
As a researcher, I want honest participant-grouped ML, regression, and EEGNet evaluation with transparent metrics, learning curves, ONNX parity, and clear blocking when cohort criteria are unmet.

- **AT05 (`S15-010`–`S15-012`):** Participant-grouped folds (`LOSO`, `GroupKFold`, `StratifiedGroupKFold`) fit imputer/scaler strictly per fold, train `LogReg`, `SVM-RBF`, `Random Forest`, `LDA`, `Ridge` / `SVR` regression, and `CleanEEGNet` (with internal train-only validation split, early stopping, and real loss/val curves).
- **AT06 (`S15-011`–`S15-012`):** Datasets with `<2` participants, `<2` classes (for classification), zero valid features, or unlabeled exploratory status clearly explain missing prerequisites and block supervised training while preserving QEEG/EDA.
- **AT07 (`S15-013`–`S15-015`):** `Model Results` displays epoch-level AND participant-level Accuracy, Balanced Accuracy, Precision, Recall, F1, ROC-AUC, Brier score, ECE, dynamic `C x C` confusion matrix (or MAE/RMSE/R² for regression), ONNX parity (`max_abs_diff <= 1e-5` where supported), and exports real metrics/predictions.

### User Story 4 — Local-First Ollama Runtime & Opt-in Cloud Control (EP-07, EP-08, Priority: P0)
As a researcher, I want the desktop app to auto-detect existing Ollama installations and local models, manage stopped/missing/download states with explicit consent, and isolate Cloud models strictly behind opt-in approval and Windows secure credentials.

- **AT08 (`S15-016`–`S15-019`):** Detects `127.0.0.1:11434` (`/api/version`, `/api/tags`, `/api/ps`, `/api/show`), lists installed local models (`RTX 2060 6GB` hardware-aware quantization badges), and never re-downloads installed models.
- **AT09 (`S15-016`–`S15-019`):** When stopped or missing, offers explicit user-approved `Start Ollama`, official `https://ollama.com/download/windows` installer workflow (publisher verification + progress + cancel), or curated lightweight model pull with real streaming progress and cancel.
- **AT10 / AT15 (`S15-020`):** `:cloud` / `-cloud` tags behind localhost are classified explicitly as **Cloud**. Cloud requests stay blocked until explicit user opt-in + **De-identified Context Preview** confirmation; credentials live in Windows DPAPI encrypted store; network/auth/429/malformed cloud JSON errors fail safely with zero silent fallback.

### User Story 5 — Evidence-Grounded AI Research Assistant (EP-09, EP-10, Priority: P0)
As a researcher, I want one-click `Interpret results` from QEEG Brain Mapping, Statistics & EDA, Feature Explorer, and Model Results backed by verified numerical references, hallucination checks, and scoped session history.

- **AT11 (`S15-021`–`S15-025`):** Assistant binds strictly to selected `analysis_id` + `analysis_revision`, answers in Indonesian or English, cites valid `EV-*` references clickable back to source tabs/charts, matches packet values verbatim within rounding tolerance, separates Observations vs Hypotheses/Limitations.
- **AT12 (`S15-021`–`S15-025`):** Missing artifacts render `unavailable` (never invented numbers), stale revisions require explicit context refresh, cross-session/participant mixing is prevented, and instruction injection inside dataset notes is ignored.
- **AT13 (`S15-026`–`S15-027`):** Supports real streaming, `Stop`, `Retry`, `New chat`, scoped SQLite session persistence, delete, and Markdown/JSON export with provenance + evidence refs.

### Stretch Goal — Exploratory Anomaly Flagging (EP-11, Priority: P1)
- Only enabled after ALL P0 gates pass cleanly: deterministic robust/isolation flagging on valid extracted features labeled explicitly as **Exploratory observation requiring human review**, never anomaly diagnosis.

### Release & Competition Gate (EP-12, Priority: P0)
- **AT14 (`S15-031`–`S15-033`):** Native Windows build in `target/`, SHA-256 sums, 20-question AI evaluation matrix against real `POST KONTROL` EEG data + live Ollama, full traceability, UAT, and competition demo script under `revisions/Sprint_15/`.

---

## 3. Requirements Traceability Matrix (`S15-001`–`S15-033`)

- **EP-01 / EP-02 (`S15-001`–`S15-006`):** Sidebar simplification, synthetic/dev removal from production UI & Tauri handler, jargon removal, FigCraft design system parity, responsive `1024`–`1920`px + DPI + WCAG 2.2 AA (`AT01`, `AT02`).
- **EP-03 (`S15-007`–`S15-009`):** Unified batch+single `Datasets & Labels` inventory, flexible binary/multiclass/regression target configuration, CSV/Excel bulk import + `label_audit.csv`, unlabeled exploratory retention (`AT04`).
- **EP-04 (`Scientific`):** Independent verification of EDF/BDF import, filtering, QC, Welch PSD/topomap & statistical aggregation on `A1` & `POST KONTROL` (`AT03`).
- **EP-05 / EP-06 (`S15-010`–`S15-015`):** Leakage-free fold pipelines, regression + classification estimators, CleanEEGNet early-stopping/loss history, participant-level metrics, ONNX parity, full results export (`AT05`–`AT07`).
- **EP-07 / EP-08 (`S15-016`–`S15-020`):** Ollama Local probe/start/install/pull, local vs `:cloud` separation, hardware VRAM fit, DPAPI API keys, de-identified preview consent, application-side JSON/numeric validation (`AT08`–`AT10`, `AT15`).
- **EP-09 / EP-10 (`S15-021`–`S15-027`):** Read-only `EvidenceAdapter`, `EV-*` reference resolution, stale check, injection defense, 1-retry repair/transparent fail, streaming chat UX, scoped history & export (`AT11`–`AT13`).
- **EP-11 / EP-12 (`S15-028`–`S15-033`):** Exploratory P1 gating (`S15-028`–`S15-030` deferred cleanly unless P0 passes), 20-question eval, native Windows packaging & `revisions/Sprint_15/` (`AT14`).
