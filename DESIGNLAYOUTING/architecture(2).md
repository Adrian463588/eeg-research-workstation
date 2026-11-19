# ARCHITECTURE.md — EEG Research Workstation

Status: Draft / ADR candidates · 18 November 2026. Companion files: `AGENTS.md`, `PRD.md`, `design.md`.

## 1. System architecture

One Windows Tauri v2 **modular monolith** with Rust orchestration, offline React UI, isolated Python science sidecar and ONNX Runtime. No mandatory HTTP service, external authentication, cloud or database server. UI/UX implementation begins only after ArtCraft **FigCraft CLI/MCP** design gate (`design.md`).

```mermaid
flowchart TB
  UI["Tauri WebView2 — React UI"] <--> CORE["Rust application core"]
  CORE <--> WORKER["Python MNE/SciPy worker"]
  CORE --> ONNX["ONNX Runtime CPU / optional CUDA"]
  CORE <--> DB[("SQLite metadata")]
  WORKER <--> FILES[("Immutable EEG files + derived FIF/Parquet")]
  CORE <--> FILES
```

### Module boundaries

| Module | Responsibility | Not responsible for |
| --- | --- | --- |
| React/TypeScript | Accessible FigCraft-approved display and state management | EEG filtering or raw-file parsing |
| Tauri/Rust `application` | Commands, permission boundaries, task queue, error/report manifest, storage IO, sidecar lifecycle | EEG scientific algorithm implementation |
| Rust `ingestion` | File detection, stable import jobs, checksum, format adapter routing | Assumed universal proprietary format decoding |
| Python `eeg_science` | MNE import, QC, filters, artifact handling, epoching, features, scientific provenance | UI/installer/authorization decisions |
| Python `training` | Grouped dataset split, baseline/DL training, ONNX export/parity | Clinical diagnosis |
| Rust/ONNX `inference` | Load reviewed model + transform contract, execute offline, abstain when invalid | Training or mislabeled patient diagnosis |
| `storage` | Local metadata and versioned binary assets, backups | Plaintext secrets, remote sync |

## 2. Directory architecture

```text
apps/desktop/           # Tauri v2 app, React, TS, Tailwind, offline assets
crates/application/     # Rust use cases and IPC commands
crates/ingestion/       # Format detection/import transactions
crates/inference/       # ONNX API and model contract
python/eeg_worker/      # Science sidecar (isolated Python runtime)
python/tests/           # Signals, parser, preprocessing, features
design/                 # FigCraft .figcraft and approved exports
specs/                  # SDD feature specs and acceptance criteria
reference/              # Upstream Git clones — not product source
tests/fixtures/         # Synthetic/de-identified EEG samples
docs/adr/               # Decision records
```

## 3. Import adapters and canonical EEG format

Import is a **capability registry**, not a false universal decoder. Route according to file signature and manifest; `.edf/.bdf` → MNE EDF/BDF; BrainVision group → `read_raw_brainvision`; EEGLAB group → `read_raw_eeglab`; FIF → MNE; CSV/TSV/XLSX → explicit wizard specifying time index/sampling rate, units and channels; XDF/GDF/proprietary → explicit third-party adapter only when supported and validated. Preserve unknown file and suggest standard export.

Adapter protocol:

```text
probe(file_set) -> {format, confidence, required_companions, warnings}
inspect(file_set) -> {channels, sfreq, units, samples, events, integrity}
import(file_set, approved_mapping) -> {recording_id, canonical_path, provenance}
```

Safety: never auto-convert absent units into µV; don't guess whether `Fp1` is `EEG Fp1`, reference or auxiliary. Require confirmation for ambiguous mappings and montage. Mixed sampling rates require explicit alignment/resampling policy. Store import source hashes.

Canonical shape: `float32/float64 [channel, sample]` with SI volt values, sample-rate and optional per-sample timestamp, channel types, coordinate/montage metadata and discrete/interval events. Use MNE FIF for processed recordings; Parquet for features; preserve original separately. Excel is an interchange input only after schema mapping.

## 4. Scientific pipeline

```mermaid
flowchart TD
  RAW["Immutable raw EEG"] --> QC["Metadata + signal QC"]
  QC --> PREP["Configurable filters/re-reference/artifact review"]
  PREP --> EPOCH["Epoch windows per channel"]
  EPOCH --> FEAT["Time-domain + optional spectral features"]
  FEAT --> DS["Versioned research dataset"]
  EPOCH --> DL["Raw time-series deep learning"]
  DS --> ML["Classical ML training"]
  ML --> EXPORT["Verified ONNX model"]
  DL --> EXPORT
```

- P0 filter ordering, window length/overlap and reference strategy are explicit and recorded, not silently fixed to 1–40 Hz.
- Per-channel/per-window time features: mean, SD, variance, RMS, ptp, min/max, line length, zero-crossing, Hjorth; validated independent implementations and units.
- P1 spectral features use Welch PSD and band definitions in a versioned configuration. Coherence/asymmetry are **cross-channel** features, unlike per-channel RMS.
- Separate HRV feature namespace for SDNN/RMSSD when *ECG/RR intervals* are actually available; no mislabeled EEG SDNN or invented `DSDNN`/`RMSD` formula.
- For model training use subject-disjoint grouping before augmenting/window leakage; retain input features and signal-window tensors independently.

## 5. Interprocess protocol and long-running work

Tauri `invoke` → Rust command → queued job → persistent manifest → spawned Python sidecar with structured JSON *control* messages over stdio (or local named pipe if proven necessary). Large EEG arrays are **never** serialized over JSON: pass trusted local file handles/paths and immutable descriptors; validate paths in a workspace allowlist.

```json
{
  "schema_version": "1",
  "job_id": "uuid",
  "operation": "extract_features",
  "recording_id": "local-uuid",
  "config_ref": "local-config-json-path",
  "output_ref": "local-output-path"
}
```

Worker returns progress (`queued/running/completed/failed/canceled`), error code/message, artifact checksum and metrics. Rust enforces process lifecycle and cancellation; outputs write to temporary work filenames and are atomically committed after validation. No arbitrary shell commands accepted from UI fields.

## 6. Storage model

SQLite tables: `participants` (pseudonymous ID), `sessions`, `recordings`, `channels`, `events`, `import_jobs`, `qc_findings`, `processing_runs`, `feature_sets`, `epoch_sets`, `labels`, `dataset_splits`, `experiments`, `models`, `predictions`, `audit_events`.

File storage: `workspace/raw/{recording_uuid}/...`, `workspace/processed/{pipeline_hash}/...`, `workspace/features/{feature_set_uuid}.parquet`, `workspace/models/{model_uuid}/model.onnx`, `workspace/reports/`. Models have a signed/hashed local manifest detailing channel order, sample rate, input units, filtering, scaling, feature schema, label map and opset.

PII is stored separately where needed under access controls/encryption; sample projects use synthetic data. Follow institutional ethics/consent/retention rules.

## 7. GPU and packaging

- CPU is baseline for every operation. Python scientific packages may use optimized native operations; Rust is for lifecycle/file orchestration and selected proven hotspots only.
- Optional NVIDIA CUDA accelerates compatible PyTorch training/ONNX inference; must be benchmarked on actual RTX 2060 hardware and matching CUDA/cuDNN/driver versions. Never auto-install display drivers.
- Windows installer bundles Vite assets, Tauri/Rust app, Python sidecar plus runtime/site packages, verified ONNX Runtime DLL, supported model(s), and a documented WebView2 bootstrap/offline install strategy. Do not claim one EXE contains all dependencies unless actually tested.
- App launches via double-click without a manually started frontend or backend, without internet. Verify on a clean Windows 11 VM with networking disabled.

## 8. Test strategy and threat model

| Layer | Required test |
| --- | --- |
| Import | Fixtures for EDF/BDF/BrainVision/EEGLAB/FIF and mapped CSV/XLSX; corrupt/partial/non-EEG cases |
| Signal QC | Flatline, clipping, gaps, 50/60 Hz interference, scaling mismatch, dropped channel |
| DSP | Reference arrays and numerical error tolerances; filter effects and epoch boundaries |
| Feature | Known synthetic sine/noise fixtures, RMS/SD/Hjorth, table schema and units |
| ML | Grouped splits, duplicate-window leakage, randomized labels baseline, reproducible seeds |
| ONNX | Input/output name, opset compatibility and numerical parity across CPU and optional GPU |
| UI/UX | FigCraft screenshot comparison, keyboard navigation, 1280×720/1440×900, bad-data states |
| Security | Path traversal, oversized malformed input, sensitive logs, sidecar integrity, no network telemetry |
| Packaging | Clean VM, offline install/run, missing runtime error recovery, safe uninstall |

## 9. ADRs to settle before coding

- ADR-001 Tauri v2 + React vs native Qt: approve chosen FigCraft handoff/UI plan.
- ADR-002 Python sidecar packaging: embedded interpreter/venv vs frozen executable; benchmark Windows size, startup, licensing.
- ADR-003 Import scope: vendor-specific parser contingent upon actual device file sample.
- ADR-004 ONNX: Rust `ort` vs native WinML interoperability, Windows hardware support.
- ADR-005 SQLite and directory encryption/backup policy for sensitive EEG.

## 10. Spec Kit-style execution gates

1. `specs/constitution.md`: principles, research ethics, offline constraints.
2. `specs/requirements.md`: each `FR-xxx` with tests and device assumptions.
3. `design/EEG-Research-Workstation.figcraft` + renders: design owner approval before frontend.
4. `specs/plan.md`: ADR outcomes, dependencies/version pins, module boundaries.
5. `specs/tasks.md`: vertical slices P0→P1→P2 with explicit acceptance tests.
6. `specs/verification.md`: evidence and test traceability; no release with unreviewed clinical claims.

### Implementation checklist

- [ ] FigCraft MCP design saved, rendered, visually inspected and approved.
- [ ] Actual acquisition format and channel metadata validated when device files become available.
- [ ] Canonical import + immutable provenance tests passing.
- [ ] Channel-aware waveform and per-window features numerically tested.
- [ ] Preprocessing configs and derived artifacts versioned, reversible and auditable.
- [ ] Offline Rust/Python sidecar startup and failure recovery tested.
- [ ] Group-disjoint validation and ONNX parity proven before ML claims.
- [ ] Clean Windows 11 offline installer validated; no unneeded cloud dependencies.
