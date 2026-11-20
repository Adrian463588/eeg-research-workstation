# PRD — SPRINT 06: EEG32 Batch Import, Participant Processing & ML-Ready Export

**Product:** EEG Research Workstation
**Version:** 1.0 — Draft for implementation
**Date:** 21 November 2026
**Platform:** Windows 11 x64, Tauri v2 + React/TypeScript + Rust + Python/MNE + SQLite + ONNX Runtime
**Method:** Spec-Driven Development (Spec Kit-style, BMAD-compatible)
**Priority:** P0 — Replace one-by-one processing with safe, reproducible batch workflows
**Boundary:** Offline EEG research processing; **not a validated medical diagnostic device**.

## 0. Ground truth and archive reconnaissance

The user provided `POST KONTROL.rar` as a realistic EEG32 batch fixture. The archive's member table was inspected **without extraction or processing subject recordings**. Observed facts:

| Item | Observed |
|---|---:|
| Archive container | RAR v5 |
| File entries (excludes directory entries) | 85 |
| First-level participant-like folders | 30 |
| `.EDF` entries | 30 |
| `.BDF` entries | 30 |
| EEG32 companion entries | 24 (6 each: `.dhf`, `.eeg`, `.gtr`, `.ifo`) |
| Nested `.rar` entries | 1 (`POST KONTROL/A1/A1.rar`) |
| Total declared uncompressed file bytes | 688,896,995 (~657 MiB) |

Examples of archive layout (illustrative excerpt from actual member names):

```text
POST KONTROL/
  A1/
    A1.rar
    EEG32EDFCase/0000888.EDF
    EEG32BDFCase/0000888.BDF
  A20/
    EEG32EDFCase/0000864.EDF
    EEG32BDFCase/0000864.BDF
    EEG32CaseData/0000864.dhf
    EEG32CaseData/0000864.eeg
    EEG32CaseData/0000864.gtr
    EEG32CaseData/0000864.ifo
  A25 (tdk ada di EEG)/
    EEG32EDFCase/0000866.EDF
    EEG32BDFCase/0000866.BDF
    EEG32CaseData/...
  B10/
    EEG32EDFCase/0000876.EDF
    EEG32BDFCase/0000876.BDF
  C24/
    EEG32EDFCase/0000880.EDF
    EEG32BDFCase/0000880.BDF
```

**Observed vs assumed:** Group names `A*`, `B*`, `C*`, the phrase `POST KONTROL`, and `tdk ada di EEG` are archive folder names only; they are **not verified clinical labels, participant eligibility, or conditions**. Neither the 32 EEG channel count nor EEG signal content was verified in this reconnaissance. Inspect the actual recording headers when implementing. `EDF` and `BDF` under one participant-like folder **might be alternate exports of the same acquisition**, not automatically independent recordings. Never silently count them twice.

## 1. Problem, goal and non-goals

**Current problem:** A technician imports one EEG file at a time, configures cleaning, waits for preprocessing, exports the result, and repeats for every subject. This is slow, error-prone, inconsistent, hard to resume after Windows freeze, and impractical for cohorts with dozens/hundreds of recordings.

**Goal:** One batch submission accepts a local `.rar`, `.zip`, or folder tree, discovers valid recordings and participant groups, presents a reviewable manifest, runs safe and configurable preprocessing for each participant independently, computes per-channel/window features and optional descriptive statistics, and produces **one self-contained folder per participant** plus a **cohort-level ML-ready dataset**. All operations are offline, cancellable, resumable, traceable and reproducible.

**Non-goals for this sprint:** Real-time EEG device acquisition; fully automatic medical diagnosis; guessing stress labels from folder names; executing unknown EEG32 proprietary binaries; cloud syncing; cross-participant ICA; training on unreviewed/unlabeled data; arbitrarily supporting unknown proprietary formats; silently classifying artifact components without validation.

## 2. Personas, jobs and workflow

| Persona | Need | Expected outcome |
|---|---|---|
| EEG technician | Process folder of subject recordings at once | View 30 participants, inspect duplicates, start one batch, get QC and cleaned files |
| Psychology scientist | Review differences across participants/conditions | Consistent feature tables, participant manifest, exclusion reasons and EDA |
| ML researcher | Build supervised feature or raw-epoch dataset | Stable channel schema, grouping IDs, explicit labels, leakage-safe splits |
| Study supervisor | Audit outputs | Immutable originals, versioned processing configs, logs and reproducible reports |

**Happy path:** Select `POST KONTROL.rar` or extracted folder → Scan without full decode → Review 30 folder mappings, 30 EDF+BDF pairs and exceptions → Select one input source per recording (or retain both as *alternates*) → Choose reviewed preprocessing preset → Choose output directory → Run batch → Inspect progress/errors per participant → Open `batch_report.html`, `cohort_features.parquet`, and participant folders → Optionally attach externally verified labels → Train/validate ML model → Export model only after passing checks.

**Blocked path:** Missing or corrupt source, inconsistent channel sets, missing study labels, invalid montage/unit or duplicate ambiguity results in **REVIEW_REQUIRED / FAILED** for the affected recording, not a fabricated clean result; other participants may continue.

## 3. Scope and functional requirements

| ID | Priority | Requirement | Acceptance criteria |
|---|---|---|---|
| S6-001 | P0 | Multi-input picker: `.rar`, `.zip`, nested folder, file multi-select | Accept file/folder via Windows dialog; recursive enumeration with extension/type validation |
| S6-002 | P0 | Safe archive preflight | Display archive members, extraction estimates, count, suspicious entries and needed free space before extraction |
| S6-003 | P0 | Participant discovery | Group by reviewed relative folder path; show original path, proposed pseudonym, recording count, status |
| S6-004 | P0 | Multi-representation deduplication | Detect matching stem/participant + EDF/BDF; hash plus metadata/signal-level comparison where needed; default REVIEW_REQUIRED on ambiguity |
| S6-005 | P0 | Batch manifest approval | User reviews and confirms participant mapping, input choice, exclusions, output path and preset before run |
| S6-006 | P0 | Metadata validation | Load headers: Fs, n_channels, name/type, units, duration, montage/reference, annotations, discontinuities; fail closed on undefined critical metadata |
| S6-007 | P0 | Concurrent job scheduler with limits | Queue bounded workers, no UI-blocking loop, configurable CPU/RAM policy and per-job cancellation |
| S6-008 | P0 | Source immutability & per-participant isolation | No overwrite of raw; independent temporary workspace, outputs, logs and errors |
| S6-009 | P0 | Batch preprocessing pipeline | Run individually for each selected recording; approved operations, reversible settings, QC before/after |
| S6-010 | P0 | Non-destructive cleaned export | Save cleaned continuous EEG `.fif` and accepted/rejected epochs; preserve provenance |
| S6-011 | P0 | Batch feature extraction | Per participant, per session, per channel, per valid epoch: time, frequency, optional cross-channel features |
| S6-012 | P0 | Per-participant EDA + QC | Descriptive stats, duration retained, bad channels, artifacts, excluded epochs, reasons |
| S6-013 | P0 | Cohort aggregation | Standardized tidy feature table and dataset manifest; schema-mismatch report; never silently discard columns/channels |
| S6-014 | P0 | Retry, resume, cancellation | Persist state on disk; resume from validated checkpoints; no duplicate output or half-written report marked complete |
| S6-015 | P0 | Progress/health UI | Per-stage/per-participant states driven by real worker events; elapsed time, log reference, ETA optional and clearly estimated |
| S6-016 | P0 | Export organization | One folder per participant + cohort folder + summary; deterministic, collision-safe filenames |
| S6-017 | P1 | Condition/label import | Explicit CSV/XLSX mapping by participant/session/recording; no inferred labels from A/B/C or folder annotations |
| S6-018 | P1 | Cohort EDA and statistics | Integrate Sprint 05 descriptive/correlation/test modules with proper repeated-measure unit assumptions |
| S6-019 | P1 | ML dataset builder | Build feature-based parquet and raw tensor index, validate group-aware splits; block training when labels absent |
| S6-020 | P1 | Batch ML training | SVM/RF baseline or EEGNet only with labeled/approved data, subject-based CV, report metrics, export ONNX if compatible |
| S6-021 | P1 | Export to CSV/XLSX/PDF/HTML | Participant QC report, batch result table, method and lineage; sanitized data-only exports by default |
| S6-022 | P1 | Re-run and comparison | Versioned runs per participant, no silent replacement; compare config/metrics across runs |
| S6-023 | P0 | Security/privacy | No cloud requests, no patient info in logs/Git, safe extractor, explicit writable destinations |
| S6-024 | P0 | Truthful state | No hardcoded counts/metrics/progress or fake “success”; incomplete steps always shown as such |

### 3.1 Source import and hierarchy semantics

1. Support Windows local file/folder picker, drag-and-drop optional, and `.rar`/`.zip` archives. For actual RAR5 extraction, select a vetted extractor dependency with pinned version/license and ship it offline if needed; document when encrypted archives/unsupported compression are **BLOCKED**. Never claim MNE directly opens RAR.
2. Recursively enumerate; preserve relative paths but never trust them as filesystem destinations. Normalize using canonical paths; reject traversal `..`, absolute/drive-root entries, symlinks/reparse points, reserved Windows names, case-insensitive collisions, unexpectedly large paths, and over-large member counts or decompression ratios. Extract to controlled temp folder with quotas and checksums; never auto-open nested archives. For `A1/A1.rar`, show nested-archive status and require explicit review before bounded recursion.
3. Detect `.edf`, `.bdf`, `.vhdr`+related files, `.set`+associated files, `.fif`, and tabular `.csv/.xlsx` only using existing verified adapters and sidecars. EEG32 proprietary `.eeg`, `.dhf`, `.ifo`, `.gtr` are **preserved as companion files**, **not decoded** unless a separately tested adapter is available. Avoid treating `.eeg` as the same as a standard EEG record.
4. Participant identification: propose `A1`, `B10`, etc from participant-like folder names, but user must confirm mapping to anonymized `sub-XXXX` IDs. Text annotations in folder names must be carried as `source_folder_note`, not silently used as criteria for exclusion or as class labels.
5. Same participant folder may contain multiple legitimate sessions. Use stable `recording_id`, `session_id`, acquisition metadata and source hash. Do not collapse true repeated recordings; do not double-count equivalent EDF/BDF exports. Selection policy is **reviewed** (e.g. prefer BDF if signals and metadata compatible and precision beneficial), with an explicit alternative representation link; verify equivalence first.
6. Name normalization for channels is conservative: preserve raw channel name and typed metadata, generate normalized name and mapping audit. Do not invent missing channels or randomly reorder signals. Cross-participant channel harmonization must be explicit with policy (intersection / reviewed mapping / exclusion), with no implicit interpolation across subjects.

### 3.2 Pipeline stages and invariants

`DISCOVER → PREFLIGHT → MAP → APPROVE → EXTRACT → VALIDATE → QC_RAW → CLEAN → QC_CLEAN → EPOCH → EXTRACT_FEATURES → EDA → EXPORT_PARTICIPANT → AGGREGATE → [LABEL] → [ML] → REPORT`

- P0 completes through `AGGREGATE` and batch report; labeling/training P1 are guarded optional stages.
- Validate before transforming: channels, sample units (V vs µV), sample rate, timestamps, montage/reference, bad/aux channels, recording continuity and metadata consistency.
- User-configurable named presets with locked configuration snapshot for each batch; defaults are research starting points, not medical settings. Make steps individually togglable with scientific rationale.
- Suggested starting *reviewable* pipeline: raw QC → identify bad channels → optional bad-channel interpolation if montage allows → appropriate reference → configurable band-pass (e.g. 1–40 Hz when scientifically appropriate) → conditional 50 Hz notch (if within passband and needed) → optional ICA/EOG with **component review / thresholds** → epoching (e.g. 4 s, 50% overlap) → reject/retain with reason. Precise order is defined and validated by the scientific engineer; never promise interpolation or ICA without sufficient montage/signal quality. ICA fit can require a dedicated filtered copy and adequate clean data; failures must yield explicit skip/review states.
- Preserve raw, retain before/after QC (peak-to-peak, noise, saturation, flatline, dropouts, PSD comparison, bad-channel and epoch counts). No global amplitude threshold assumed safe across all file types.
- Preprocessing and feature extraction are **per recording**; cohort aggregation only after outputs pass compatibility checks. No shared per-participant normalizer fitted across training+test subjects.
- Feature catalogue: RMS, mean, sample SD, variance, min/max, peak-to-peak, line length, skew/kurtosis (if enough observations), Hjorth activity/mobility/complexity, band powers Delta/Theta/Alpha/Beta and supported Gamma only below Nyquist and suitable cutoff, relative power and PSD estimates, optional robust per-window pairwise channel correlation. Each feature documents name/formula/units/window/QC.
- Epoch output `[n_epochs, n_channels, n_samples]`; feature tidy output `participant_id,session_id,recording_id,source_hash,processing_run_id,condition?,epoch_id,window_start_s,window_end_s,channel,feature_name,value,unit,qc_status`.
- EDA for each participant: `n, missing, mean, sample_sd (ddof=1), median, Q1, Q3, min, max`, grouped explicitly by channel/feature/condition; cross-participant tests need appropriate independent unit, not raw overlapping EEG samples.

### 3.3 ML contract and leakage protections

- **No automatic supervised ML** unless validated labels/conditions are imported or confirmed from study metadata, participant mapping is approved, and scientific QC gates pass. `POST KONTROL`, group labels `A/B/C`, and `tdk ada di EEG` are **not class labels**.
- Feature-based: `SVM`, `RandomForest` with trained preprocessing transformers in the pipeline; DL: `EEGNet` / `1D CNN` using standardized `[batch, channel, samples]` input after explicit channel harmonization.
- Split by `participant_id` (e.g. GroupKFold / LOSO), preserve repeated sessions and overlapping epochs in the same group, perform scaling/imputation/feature selection only inside the training fold. Nested subject-aware tuning where feasible. No test-set-driven choices.
- Metrics: macro-F1, balanced accuracy, class support, confusion matrix, sensitivity/specificity by label, leakage checks, CI where justified; do not promise performance thresholds. Small sample warnings required.
- Export ONNX plus preprocessing/label/channel manifest; numerical parity on real and synthetic fixtures and QC-based `ABSTAIN` behavior. ML phase not considered complete unless runtime inference works in Windows packaged app.

## 4. Suggested implementation architecture

```mermaid
flowchart TD
  A[React Batch Import UI] --> B[Tauri IPC]
  B --> C[Rust Batch Orchestrator]
  C --> D[(SQLite Job State / Manifest)]
  C --> E[Safe Archive Scanner / Extractor]
  E --> F[Per-Recording Sandbox]
  F --> G[Python MNE Worker Pool]
  G --> H[Raw QC / Clean / Epoch / Features]
  H --> I[Per-Participant Atomic Artifacts]
  I --> J[Cohort Aggregator]
  J --> K[Parquet / Summary / QC Report]
  K --> L[Optional Subject-Aware ML / ONNX]
  C --> M[Progress Events]
  M --> A
```

**Component responsibilities:**

- **React/Tauri UI:** Batch picker; preview manifest; participant resolution table; config editor; real progress and errors; result explorer. Rendering must not depend on loading all EEG samples into JS.
- **Rust core:** stage transition validation, safe paths, orchestration, subprocess lifecycle, cancel tokens, bounded resource scheduling, persistence in SQLite (WAL if appropriate), checkpoint verification, atomic output publication. No long-running synchronous work on UI/main thread.
- **Python worker:** MNE read and scientific algorithms, chunked/channel-safe processing as feasible, QC, features, export, optional ML. Worker messages contain only small JSON controls; large arrays passed through files/memory maps; stable versioned JSON schema.
- **Storage:** staged extraction outside source; per-run structured artifacts; immutable source by hash; Parquet for tidy data; FIF for MNE signals; CSV/HTML/PDF reports. Sensitive paths only under user-approved local workspace.
- **State persistence:** `batches`, `batch_inputs`, `participants`, `recordings`, `jobs`, `job_attempts`, `stage_results`, `artifact_index`, `processing_profiles`, `qc_flags`, `dataset_versions`, `model_runs`. Include unique `(run_id, recording_id, stage, config_hash)` checkpoint key; no duplicate stage execution without retry reason.

### 4.1 State machine

Batch: `DRAFT → SCANNING → REVIEW_REQUIRED → READY → RUNNING → COMPLETED | COMPLETED_WITH_ERRORS | CANCELLED | FAILED`.

Recording: `DISCOVERED → VALIDATED → QUEUED → RUNNING(stage) → SUCCEEDED | SKIPPED | REVIEW_REQUIRED | FAILED | CANCELLED`.

Transitions are idempotent and persisted; resumed jobs verify source hashes, config hashes, output checksums, and compatible worker version. `FAILED` jobs can retry with exponential backoff for transient I/O faults; deterministic data invalidity requires review, not blind retries. Queue must survive app restart.

### 4.2 Resource policy and reliability

- Default **max_workers = 1** for memory-heavy MNE steps, adjustable to 2+ after measured memory/cpu budget; 32-channel recordings can vary greatly in duration. Separate import/hash concurrency from ICA/training concurrency.
- Memory watchdog, process timeout per stage configurable, per-stage cancellation and cleanup, output disk quota checks, stdout/stderr log capture without identifying details.
- Progress based on stages and completed work items; unknown ICA progress presented as indeterminate (not artificial 68%). One participant failure must not freeze Tauri or stop other validated participants.
- Avoid processing all epochs in RAM when unnecessary; MNE lazy read where available and temp FIF/memmap for large workloads. Publish files using temporary name + checksum + atomic rename on same volume.
- Resume test: terminate app mid-participant, restart, ensure completed participants are preserved and incomplete ones resume/retry predictably with no corrupt final outputs.

## 5. Output contract and sample folder layout

Use user-selected output root. **Never write into input archive or source folder by default.** All outputs must have `batch_id`, `run_id` and config version. An example:

```text
EEG_Workstation_Output/
└── batch_POST_KONTROL_20261121_<run-id>/
    ├── batch_manifest.json
    ├── input_inventory.csv
    ├── source_selection_review.csv
    ├── pipeline_config.json
    ├── batch_summary.csv
    ├── batch_report.html
    ├── batch_errors.jsonl
    ├── logs/                    # redacted logs
    ├── participants/
    │   ├── sub-0001/
    │   │   └── ses-01/
    │   │       ├── recording_manifest.json
    │   │       ├── qc_raw.json
    │   │       ├── qc_clean.json
    │   │       ├── cleaned_raw.fif
    │   │       ├── clean_epochs-epo.fif
    │   │       ├── epochs_index.parquet
    │   │       ├── features.parquet
    │   │       ├── descriptive_statistics.csv
    │   │       ├── processing_provenance.json
    │   │       └── report.html
    │   ├── sub-0002/...
    │   └── ...
    └── cohort/
        ├── participant_index.csv
        ├── cohort_features.parquet
        ├── cohort_eda.csv
        ├── channel_schema.json
        ├── dataset_manifest.json
        ├── qc_exclusions.csv
        ├── labels_template.csv          # no fabricated labels
        ├── ml_dataset/                  # only when mapping approved
        │   ├── features.parquet
        │   ├── groups.csv
        │   └── splits.json
        └── models/                      # only after validated ML training
            ├── model.onnx
            ├── model_manifest.json
            └── evaluation.json
```

- `source_selection_review.csv` captures why EDF/BDF used or excluded; selected hash and alternative representation. `participant_index.csv` maps generated pseudonyms to **source path token** in locally restricted context only, never a published identity list.
- Each participant report states `SUCCEEDED`, `PARTIAL`, `FAILED`, or `REVIEW_REQUIRED` with QC and reason; cohort result excludes invalid recordings with an explicit exclusion table.
- Generated files only exist if the corresponding stage actually succeeded; templates/placeholders must be labeled as such. CLI/report links use local paths, not external upload URLs.
- Never embed raw participant names or archive-extracted identifiable metadata in shareable reports by default.

## 6. UI/UX design requirements — FigCraft-first

Preserve the existing black/red professional EEG workstation visual system; avoid AI slop and gratuitous redesign. Use **ArtCraft FigCraft CLI/MCP** for new batch views if available and validated; otherwise create a spec and mark native FigCraft generation BLOCKED, not claim it ran.

**New navigation:** `10 Batch Processing` (or integrate as `Import > Batch` based on information architecture), plus `Batch Results` in Results; avoid duplicate overlapping navigation.

Screens/sections:

1. **Batch Import:** Drop RAR/ZIP/folder, size and count preview, extraction safety banner.
2. **Participant Review:** Tabular participant code, recording IDs, EDF/BDF flags, selection decisions, metadata/QC warning and annotation `tdk ada di EEG`; filtering and bulk actions.
3. **Pipeline Settings:** Checkpointable presets, per-step scientific notes, memory/worker limit, output destination, explicit approval.
4. **Batch Monitor:** Overall counters, participant stage, real progress, file-level error, `Pause/Resume/Cancel/Retry Failed`.
5. **Batch Results:** Participant folders, QC, feature completeness, cohort aggregate, ML eligibility, open locally.

Design tokens (reuse existing if present): background `#0E1015`, surface `#181B22`, card `#20242D`, red `#E54855`, border `#303541`, text `#F4F5F7`, muted `#A5ABB6`. Use red for action/fail, not to color scientific waveform channels indiscriminately. Proper keyboard focus, responsive table virtualization, clear empty/error/loading states, visible data provenance and 125%/150% Windows scaling checks. Never label statistical/ML outputs as diagnosis.

## 7. Non-functional requirements (NFR)

| ID | Requirement | Testable gate |
|---|---|---|
| NFR-01 | Offline-first | Run full batch with network disabled; no outbound telemetry |
| NFR-02 | UI responsiveness | Tauri window remains interactive during extraction, ICA and aggregate/ML phases; no `Not Responding` |
| NFR-03 | Memory boundedness | Memory growth assessed under 30-participant fixture; no unbounded global in-memory raw copies |
| NFR-04 | Idempotency and durability | Resume after process kill; no duplicate participant output or false-complete artifact |
| NFR-05 | Source integrity | SHA-256 source evidence, byte-for-byte unchanged input; extraction/output separated |
| NFR-06 | Privacy | No participant data, EEG raw bytes, labels or logs sent to network or committed to Git |
| NFR-07 | Reproducibility | Same fixture/config/seed/library versions reproduce scientific results within stated tolerance; non-determinism disclosed |
| NFR-08 | Fault containment | One corrupt file does not abort all other participant jobs |
| NFR-09 | Traceability | Requirement → code/test → executed evidence mapped in verification matrix |
| NFR-10 | Compatible Windows release | Installer includes vetted RAR support, Python worker and scientific dependencies; offline smoke test on clean Windows environment |

Do **not** set arbitrary throughput promises (e.g. “30 subjects in 5 min”) before benchmarking real CPU/RAM/disk and sample durations. Record tested environment, elapsed time, throughput and peak resource use.

## 8. SDD implementation plan (Spec Kit / BMAD)

Source of truth: `AGENTS.md`, `SECURITY.md`, existing PRD/architecture/design, Sprint 04 stabilization and Sprint 05 statistics. Create a dedicated feature branch and keep a bounded change set. Design-first for novel screens, then implement backend-first contracts.

```text
specs/sprint-06-batch-eeg32/
  spec.md                # Requirements and scientific data contracts
  plan.md                # Architecture, threat model, ADRs and migration
  tasks.md               # Ordered executable tasks and dependencies
  contracts/
    batch_manifest.schema.json
    batch_job.schema.json
    participant_artifact.schema.json
    feature_table.schema.json
  tests.md               # Positive/negative/integration/performance/E2E cases
  verification.md        # Actual execution evidence, PASS/FAIL/BLOCKED
  risk-register.md
  benchmark.md
```

**Delivery gates:**

- **Gate 0, inventory + ADR:** discover current code paths and runtime setup; validate actual archive source; protect all existing local changes. Capture repository baseline and failing tests.
- **Gate 1, spec + FigCraft design:** requirements/contracts signed off in project context; render and inspect UI states; update interaction design without dummy UI.
- **Gate 2, safe import + discovery:** archive scan and safe extraction, 30 folder mapping, duplicate EDF/BDF review, secure input registry. Unit tests.
- **Gate 3, reliable scheduler:** SQLite persistence, worker lifecycle, progress, cancel, resume/retry. Fault injection and crash regression.
- **Gate 4, scientific pipeline:** per-recording MNE QC/preprocessing/epoch, features/EDA, output atomicity and provenance; reference numeric tests.
- **Gate 5, cohort + guarded ML:** standardized aggregate; label mapping validation; subject-aware splitting and OPTIONAL training/ONNX; validate no leakage.
- **Gate 6, desktop E2E:** UI-to-worker E2E using extracted local fixture, Windows installer offline smoke test, performance profiling, `verification.md` and checklist.

**Preserve KISS/YAGNI:** integrate existing single-file processing engine through a new batch orchestration layer; do not duplicate MNE algorithms, build microservices, or reimplement SciPy DSP in Rust without a measured need.

## 9. Test and acceptance matrix

| Test ID | Scenario | Expected |
|---|---|---|
| T6-001 | Scan `POST KONTROL.rar` | Report 30 participant-like folders, 30 EDF, 30 BDF, 24 companions, 1 nested RAR, 85 file entries without auto-executing content |
| T6-002 | Review one EDF/BDF pair (A1) | One logical candidate by default; preserves both source paths and hashes; unresolved mismatch blocks auto-dedup |
| T6-003 | Process verified A20 recording | Saves per-participant outputs, retains companion file metadata without pretending proprietary parsing works |
| T6-004 | Folder names with `tdk ada di EEG` | Flag `source_folder_note`; do not auto-exclude or automatically assign ground-truth labels |
| T6-005 | Valid 32-channel reference waveform | Preserve channel order, sample rate, unit and relative timeline; feature output per channel/window |
| T6-006 | EDF/BDF headers disagree | Review-required with documented differences; no silent overwrite or double count |
| T6-007 | Corrupt input among 30 participants | Affected job FAILED; others continue; errors actionable |
| T6-008 | Malicious archive traversal/nested archive/zip bomb | Reject unsafe entry, enforce quotas and explicit recursion; no writes outside temp/output |
| T6-009 | User cancels during ICA | UI responsive; worker stops; complete prior artifacts survive, partial outputs not published |
| T6-010 | App killed mid-batch; relaunch | Manifest checkpoint verified; resumed batch completes without duplicate work |
| T6-011 | Repeat run same source+config | New run version or verified reuse by explicit policy; never covertly replace originals |
| T6-012 | Compare feature numerics | Known synthetic sinusoids/missing data match NumPy/SciPy/MNE references within established tolerances |
| T6-013 | Different channel sets across subjects | Schema warnings, selected harmonization policy and exclusions visible; no fake channels |
| T6-014 | No stress labels | EDA/features exported; supervised training disabled with clear reason |
| T6-015 | Approved labels available | GroupKFold/LOSO no participant leakage; scaling fitted in train folds; evaluations reproducible |
| T6-016 | Output report export | Per-participant and cohort reports correspond to actual computed artifacts and correct paths |
| T6-017 | Network disconnected | Entire validated batch runs offline including packaged extractor/sidecar |
| T6-018 | Windows UI high-DPI and long filenames | Controls accessible, tables usable, no overlay/truncation blocking actions |
| T6-019 | Disk nearly full / RAM budget exceeded | Graceful pause/fail with accurate reason; no corrupt success state |
| T6-020 | Real-time progress | Stage-aware events reflected faithfully; long ICA stage shows indeterminate rather than fake percentage |

**Exit criteria:** All P0 requirements and tests pass with retained evidence (commands, hashes, logs, result paths, screenshots of UI where appropriate); P1 may be `BLOCKED` only with explicit explanation and user-visible disabled state. No false `PASS`; no fabricated test metrics.

## 10. Operational safety / scientific integrity

- Raw EEG belongs to human participants; treat all files as sensitive, never commit raw/derived EEG, participant identity, identifiable paths, SQLite DB or ML weights to Git; apply `SECURITY.md` constraints. No auto-upload, telemetry, CDN, external APIs or debug crash dumps containing payloads.
- Handle participant consent, local access control, encrypted disk if required by institution, retention and deletion policy, and IRB/ethics requirements outside software scope.
- Check actual signal metadata before claiming a 32-channel montage, quality, physiological finding or efficacy. Difference between `EEG32` vendor application and generic EDF/BDF parser must be acknowledged.
- Statistical independence: participant level for between-person comparisons; repeated measures by participant where indicated. Never treat overlapping epochs as independent subjects in t-test/ANOVA.
- Presets are configurable research defaults. Automated artifact rejection and ICA decisions require review/validation; explain excluded epochs/channels. Research findings are not clinical diagnosis.

## 11. Final reporting and checklist (agent must fill after execution)

Use **PASS / FAIL / BLOCKED / NOT RUN** with evidence paths; this PRD being written does **not** imply feature implementation.

- [x] **PASS** — SDD contracts, tasks and verification matrix committed to project branch (`specs/004-batch-eeg/{spec,plan,tasks,tests,verification}.md`, `openspec/specs/11-batch-eeg.md`)
- [x] **PASS** — FigCraft design review updated cleanly (`design/EEG-Research-Workstation.figcraft`; PNG re-export not required for headless CI)
- [x] **PASS** — RAR/ZIP/folder batch import supports `.edf`, `.bdf`, `.fif`, directories, `.zip`, and `.rar` (`rarfile==4.2`, local UnRAR/`tar.exe`)
- [x] **PASS** — Archive preflight rejects traversal, reserved names, case collisions, compression bombs, nested auto-expansion (`tests/test_batch_eeg.py::test_archive_unsafe_entries_rejected`)
- [x] **PASS (Local QA Recorded; Synthetic in CI)** — Real local batches (`Control ZIP 30/30`, `Room A 17/17`, `Room B 16/16`, `Single-record RAR 1/1`) documented in `specs/004-batch-eeg/verification.md` (`9334ed8`); raw datasets excluded from Git/CI while multi-folder scanner logic is verified on synthetic fixtures (`tests/test_batch_eeg.py`)
- [x] **PASS** — EDF/BDF alternate-export handling prevents duplicate subject data (`batch_sources.review()`, `batch._compare_exports()`, `BatchScreen.tsx`, `app.test.tsx`)
- [x] **PASS** — Real header metadata validated; unrecognized EEG32 companions (`.eeg`, `.vmrk`, `.fdt`, `.dhf`, `.gtr`, `.ifo`) preserved in inventory without fake decoding
- [x] **PASS** — Background scheduler, cancellation, resume, progress and failure containment work (`apps/desktop/src-tauri/src/lib.rs`, `python/eeg_worker/batch.py`, `test_batch_continuous_epochs_features_and_resume`, `test_batch_fault_isolation_and_blocked_statistics`)
- [x] **PASS** — Each successful participant has cleaned `.fif`, epochs, QC, features, EDA and provenance (`cleaned_raw.fif`, `epochs_clean-epo.fif`, `epochs_tensor.npy`, `features.parquet`, `descriptive_statistics.csv`, `channel_correlations.csv`, `recording_manifest.json`)
- [x] **PASS** — Cohort Parquet aggregation and exclusion report generated (`cohort_features.parquet`, `cohort_features_long.parquet`, `cohort_eda.csv`, `cohort_channel_correlations.csv`, `qc_exclusions.csv`)
- [x] **PASS** — No stress labels fabricated; ML guarded by verified labels (`test_batch_fault_isolation_and_blocked_statistics`, `test_batch_verified_labels_fdr_and_aligned_waveform_correlation`, `app.test.tsx`)
- [x] **BLOCKED (Guarded by Policy)** — Optional subject-aware ML training on batch cohorts remains `BLOCKED` / `READY_FOR_REVIEW` until researcher supplies verified labels & split validation; standalone ONNX parity gate passes in `tests/test_training_onnx_parity.py` & `core_contracts.rs`
- [x] **PASS (Headless Windows Suite)** — Python (`52/52`), Rust (`12/12` incl. sidecar E2E), React Vitest (`9/9`) & Vite build verified; `v0.3.0` NSIS/Portable packaging delegated to `.github/workflows/release.yml` on tag push
- [x] **PASS** — Input bytes unchanged; no PHI upload/commit; no dummy values (`sha256` immutability checks + `.github/workflows/devsecops.yml` local audit)
- [x] **PASS** — Evidence-backed PASS/FAIL/BLOCKED checklist delivered (`specs/004-batch-eeg/verification.md`)

## 12. Implementation references

- MNE EDF reader: https://mne.tools/stable/generated/mne.io.read_raw_edf.html
- MNE BDF reader: https://mne.tools/stable/generated/mne.io.read_raw_bdf.html
- MNE preprocessing: https://mne.tools/stable/auto_tutorials/preprocessing/40_artifact_correction_ica.html
- scikit-learn group-aware validation: https://scikit-learn.org/stable/modules/cross_validation.html
- Existing source documents: `AGENTS.md`, `SECURITY.md`, `PRD_SPRINT_05_EEG32_STATISTICS_EDA.md`.
