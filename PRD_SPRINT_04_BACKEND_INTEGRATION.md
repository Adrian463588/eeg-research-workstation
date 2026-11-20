# PRD — Sprint 04: Backend Integration, Functional Completion & Crash Stabilization

**Project:** EEG Research Workstation (Windows offline)  
**Date:** 20 November 2026  
**Status:** Proposed sprint specification — implementation unverified  
**Method:** Spec-Driven Development (Spec Kit-style / BMAD-compatible)  
**References:** `AGENTS.md`, `PRD.md`, `architecture.md`, `design.md` and five screenshots supplied by product owner.

## 1. Problem statement

Manual exploration indicates that some surfaces may be UI-only, actions may not invoke functioning backend workflows, and the app becomes **Windows Not Responding** during EEG Auto-Cleaning (screenshot shows progress at 68%, step 6 ICA/EOG artifact reject). This is evidence of an observed hang, **not proof** that ICA is the root cause. Some displayed metrics/graphs may be static or simulated; their source must be traced and verified.

The aim is a resilient, truthful, offline Tauri/Rust + Python/MNE + ONNX research application. Every visible action should either perform the real supported operation, clearly indicate `Not implemented / unavailable`, or be removed until implemented. No fake success, arbitrary progress percentage, prefilled model metrics masquerading as real results or hidden failures.

## 2. Goals, exclusions and success criteria

### Goals

- Resolve UI freeze/crash with a reproducible test and proven root-cause fix.
- Complete and verify end-to-end UI → Tauri IPC → Rust job manager → Python worker → artifact/storage → UI state flow.
- Audit **every screen and interactive control**; no fake functional controls in the release.
- Ensure import→visualize→preprocess→extract→export works on real supported files and synthetic fixtures without internet.
- Make training and ONNX workflows truthful and usable only if the implementation, dataset and tests exist; otherwise explicitly mark them unavailable rather than claiming completion.
- Preserve original research data and scientific provenance; prevent leakage of sensitive participant data.

### Out of scope

- Diagnosing mental/neurological disease, medical treatment advice or regulatory certification.
- Inventing universal support for undocumented vendor formats.
- Replacing architecture with cloud hosting/microservices, redesigning all UI, or adding unrelated AI features.

### Release Definition of Done

1. No reproducible UI deadlock in import/preprocessing/training stress tests; cancellation/timeout works and UI remains responsive.
2. All **enabled** visible actions have tested backend effects; disabled/unavailable actions clearly explain why.
3. No demo/mock data appears as real patient results. Demo mode is explicitly identified and separated.
4. File outputs, checksums, database records, status transitions and displayed metrics match the actual completed job.
5. Build/test/offline Windows installer verification evidence attached; failures not concealed.

## 3. Evidence inventory from screenshots

| Evidence | Observed UI | Hypothesis to test, not presumed diagnosis |
| --- | --- | --- |
| E01 — Import | Buttons `Select .edf`, `Select Tabular`, `Simulate Unknown`, `Validate & Import`; `Immutable Raw Policy ON`; sample subject and CSV mapping | Verify picker, importer, SHA-256, validation, companion files, unit mapping and actual immutable copy |
| E02 — Signal Explorer | Multichannel traces, Montage `10-20 Standard`, `Add Annotation`, `Spectral Peek`, `Open Preprocessing` | Trace actual samples per channel; verify montage consistency, annotation persistence, PSD calculation and navigation |
| E03 — Preprocessing | Seven cleaning steps, before/after plot, QC retention 342/360 and -41.8 dB notch attenuation | Verify data/parameters are real; do not display synthetic metrics without demo label |
| E04 — Freeze | Window `EEG Research Workstation (Not Responding)`, Auto-Clean at 68%, ICA/EOG stage 6 | Collect worker logs, thread/process telemetry, timeout/cancellation and CPU/memory use to identify blocked event loop/IPC/deadlock |
| E05 — Models | Training controls, fabricated-looking curves/LOSO scoreboard, `Train Model`, `View Results & ONNX` | Trace experiment IDs to actual persisted runs; distinguish placeholder illustrations from validated results |

## 4. Requirement matrix

| ID | Pri. | Requirement | Acceptance test |
| --- | --- | --- | --- |
| S4-001 | P0 | Build feature/control inventory for all 9 screens and classify `REAL`, `MOCK`, `BROKEN`, `UNIMPLEMENTED`, `BLOCKED` | `docs/sprint04/feature-audit.md` contains UI control, handler, Rust command, worker operation, artifact and testcase |
| S4-002 | P0 | Reproduce and diagnose freeze without modifying real EEG data | Repro steps, stack traces/dumps, task logs, input characteristics and root-cause evidence recorded |
| S4-003 | P0 | Move CPU-intensive Python/MNE tasks off the WebView/UI event loop | Responsive window and progress/cancel during repeated 60-minute synthetic workloads |
| S4-004 | P0 | Robust background job lifecycle | `queued→running→completed/failed/cancelled`; unique job ID; monotonic progress based on actual milestones; stale job recovery |
| S4-005 | P0 | Input validation and fail-safe importer | EDF/EDF+, BDF, BrainVision, EEGLAB, FIF; CSV/XLSX with explicit units/columns/time mapping; malformed/unknown files handled without crash |
| S4-006 | P0 | Immutable raw copy and provenance | Source SHA-256 matches stored copy; copy atomic; user file unchanged; error on disk full/permissions |
| S4-007 | P0 | Real waveform and inspection | Fp1/Fp2/F3/F4 etc are plotted from imported samples with accurate timestamps, units, channel availability and montage metadata |
| S4-008 | P0 | Annotation, pan/zoom, scrubber and controls actually update state | Each control tested for correct state transition and persistence, including reopen session |
| S4-009 | P0 | Processing pipeline runs MNE algorithms with explicit parameters and reversible outputs | Before/after data and artifact hashes differ appropriately; originals identical; algorithm provenance saved |
| S4-010 | P0 | Handle ICA/EOG safely with prerequisites and cancellation | No hang; channel count/reference/EOG suitability checked; unavailable steps skipped with documented reason, not fake success |
| S4-011 | P0 | Genuine QC metrics and reports | Flatline, clipping, retention/attenuation metrics calculated from actual data and labeled with methods/units; never constants |
| S4-012 | P0 | Feature extraction to persist per-window/channel results | RMS, variance, SD, peak-to-peak, Hjorth values match independent fixtures to documented tolerance; CSV/Parquet export correct |
| S4-013 | P1 | Dataset labels, split and model training are backed by persisted data | Grouped subject split prevents leakage; model training uses real dataset and yields persisted experiment/version + true metrics |
| S4-014 | P1 | ONNX export and inference are proven | Model file verifies/loads, parity test against native inference within tolerance, correct channel/feature schema enforced |
| S4-015 | P0 | Reliable UI error/loading/cancellation and recovery | Failures show actionable message; buttons disabled during conflicting jobs; no infinite spinner or orphan process |
| S4-016 | P0 | Full offline Windows packaging | Clean Windows VM install/launch/import/process/export without network or separately started development backend |
| S4-017 | P0 | E2E tests + evidence and traceability | Tests cover all enabled controls and critical workflows, logs contain job IDs but no patient identifiers |

## 5. Architecture and interface design

**Control plane:** React/Tauri invokes typed Rust commands; Rust validates request and schedules worker work; Python MNE sidecar processes local immutable inputs; output is atomically committed; Rust persists SQLite metadata and emits progress/state; React subscribes/unsubscribes safely. **Data plane:** raw/processed EEG FIF/EDF, features Parquet/CSV, model ONNX; no raw EEG arrays transmitted via UI JSON or enormous IPC payloads.

Minimal typed contracts:

```text
ImportRequest { files[], explicit_mapping?, session_id? }
JobAccepted { job_id, status }
JobProgress { job_id, stage, completed_units, total_units, message }
JobOutcome { job_id, status, artifact_ids[], checksum[], error_code?, diagnostics? }
ProcessingConfig { filters, reference, bad_channel_policy, ica_policy, epoch_seconds, overlap }
```

- Python stdout/stderr consumed asynchronously to prevent pipe-buffer deadlock; avoid blocking IPC handlers or locks held across awaits.
- Heavy work runs in bounded background tasks; apply concurrency limits, memory pressure safeguards, cancellation and watchdogs. Progress messages based on actual work, not `setInterval` animation.
- When EOG/ICA assumptions are unmet, require operator review or skip with a warning. Never silently apply aggressive denoising that may remove neural signals.
- Real error behavior: unreadable proprietary files, no selected file, inconsistent sample rate, missing dependencies, corrupted EDF, insufficient disk, sidecar exited, ONNX incompatible.

## 6. Sprint execution plan (Spec Kit / BMAD)

### Phase A — Investigate & baseline

1. Read existing repo documents and screenshot evidence, preserve uncommitted user changes, inspect `git status` and tests.
2. Run app using synthetic/non-identifying dataset; reproduce `Not Responding`; record Windows Event Viewer/Reliability Monitor and application logs, process CPU/RAM, Rust thread status and worker stderr.
3. Inventory each button/UI label and trace to implementation. Categorize mock/test fixtures separately.
4. Write `specs/sprint04/spec.md`, `plan.md`, `tasks.md`, `tests.md` with hypothesis, acceptance tests and traceability. This investigation is part of implementation, not a permanent read-only halt.

### Phase B — Repair P0 vertical slices

1. Stabilize worker lifecycle and UI responsiveness, job-progress persistence, cancellation and recovery.
2. Implement/repair import + immutable storage + channel mapping + QC + plot.
3. Implement/repair preprocessing and true before/after comparison. Validate ICA prerequisites.
4. Implement/repair time-domain feature calculations and export.
5. Wire every enabled control and remove/fence remaining dummy actions.

### Phase C — Complete P1 honestly

Implement grouped ML evaluation, trained experiment metadata and ONNX parity **only** where datasets, algorithm implementation and test inputs exist. Mark remaining P1 as `BLOCKED`/disabled with explicit explanation. Never invent scores or claim all features functional if unsupported.

### Phase D — QA and acceptance

- Unit: MNE/signal fixtures, numerical feature reference values, corrupt file paths, job state transitions.
- Integration: Tauri commands, sidecar lifecycle, SQLite transactions, artifact hashes, cancellation.
- E2E: select EDF → import → waveform → preprocess → inspect features → export → restart → reopen. Also negative paths and demo mode labeling.
- Endurance: repeated processing runs and 60-min recordings; monitor responsiveness, process exit, memory growth and CPU.
- Packaging: Windows 11 clean machine, offline execution and missing-dependency failure handling.
- Evidence: `docs/sprint04/evidence/`, command logs, screenshots, exact build hashes and test status.

## 7. Definition of honest completion

For each feature, publish: `UI entry | Rust handler | Python/backend implementation | fixture | e2e test | artifact/DB evidence | PASS/FAIL/BLOCKED/NOT RUN`. A button working visually is not enough. Every PASS requires observed outcome and actual persisted output or verified state change. Incomplete items must remain unchecked, clearly labeled and, when possible, disabled in the UI.

## 8. Risk & safety controls

- Do not delete source EEG, reformat existing datasets, change clinical labels, or run untrusted reference repo scripts.
- Avoid patient identifiers in screenshots/logs; use synthetic/non-identifying fixtures in CI.
- Classification of stress is research-only; no automatic diagnoses, no fabricated medical conclusions.
- Seek approval for dependency/driver changes requiring admin rights, external communication or destructive migrations.
- Keep existing design tokens/black-red FigCraft UI; change layout only when accessibility or correctness demands it.

## 9. Sprint checklist — start unchecked

- [ ] Reproduced and fixed freeze with root-cause evidence.
- [ ] All nine screens and buttons inventoried with status and backend trace.
- [ ] No enabled dummy buttons, hardcoded progress, fake training score or fake patient metrics.
- [ ] Rust/Tauri commands run real Python/ONNX jobs off UI thread.
- [ ] Import formats verified via fixtures, unknown formats fail safely.
- [ ] SHA-256 and immutable raw file policy tested.
- [ ] Live per-channel waveform, montage, scrubber and annotation state tested.
- [ ] Processing pipeline is reversible, cancelable, and numerically validated.
- [ ] All P0 time-series features and exports validated.
- [ ] Training/ONNX operations tested or visibly marked unavailable.
- [ ] No-network installer and e2e regression passed.
- [ ] Final test/evidence matrix reports PASS/FAIL/BLOCKED/NOT RUN honestly.
