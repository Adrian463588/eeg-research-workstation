# Sprint 04 Specification — Full Backend Integration, Async Jobs & Anti-Dummy Cleanup

**Methodology**: Spec Kit + BMAD (`PRD_SPRINT_04_BACKEND_INTEGRATION.md`, `AGENTS.md`).  
**Baseline State**: Pre-Sprint 04 desktop app preloads non-existent `INITIAL_RECORDING`, freezes Windows UI (`Not Responding` at `68%`) due to synchronous `#[tauri::command] fn` blocking on Python `.output()`, and displays static mock charts/tables across Screens 01–08.

## 1. Functional & Reliability Requirements (`S4-001` .. `S4-017`)

- **S4-001 (Zero Mock Data / Zero Silent Fallbacks)**: Eliminate `INITIAL_RECORDING` preload, `buildWavePath` fake sine waves, hardcoded PSD/Loss SVGs, `VALID_FEATURE_ROWS`, `INITIAL_SUBJECTS`, `INITIAL_EXPERIMENTS`, hardcoded SHA-256 digests, and fake `68%`/`62%` progress bars. Unrun workflows display empty/unbuilt states cleanly.
- **S4-002 (Crash & Hang Root Cause Reproduction + Elimination)**: Identify and eliminate main-thread IPC blocking and pipe-buffer deadlock between Tauri Rust and Python sidecar.
- **S4-003 (Asynchronous Background Job Execution + Streaming + Watchdog)**: Long-running Python operations (`import`, `preprocess`, `features`, `build_dataset`, `train`, `onnx_export`, `report`) run asynchronously via Rust `JobManager` (`queued -> running -> completed | failed | canceled`), streaming real stdout milestone JSON (`job-progress` events) and bounding runtime with a configurable watchdog timeout.
- **S4-004 (Real OS Process Cancellation)**: Clicking `Cancel Job` invokes `cancel_job(job_id)`, terminates the live Python child process cleanly (no orphan `python.exe`), preserves immutable raw files and SQLite consistency, and leaves the UI immediately usable.
- **S4-005 (Fast Cold-Start Sidecar Dispatch)**: `python/eeg_worker/cli.py` lazily imports heavy scientific libraries (`mne`, `scipy`, `torch`, `onnx`) inside subcommands so lightweight commands (`health`, `probe`, `window`) complete rapidly without 8-second `torch` import overhead.
- **S4-006 (Multi-Format Real Import & CSV Wizard)**: Support native OS file selection (`pick_eeg_file` via `rfd`) plus workspace path entry; probe real files for format signature, SHA-256, companion files (`.vhdr`+`.eeg`/`.vmrk`, `.set`/`.fdt`), and real header + first-50-row tabular previews; ingest `.edf/.bdf/.vhdr/.set/.fif/.csv/.tsv/.xlsx` into `data/raw/` (`chmod 0444`), `canonical_raw.fif`, and SQLite (`participants`, `sessions`, `recordings`, `channels`, `events`, `audit_logs`). Explicit `Generate Synthetic Sample (Demo)` creates real disk recordings.
- **S4-007 (Real Multichannel Signal Explorer & SQLite Channel/Event Persistence)**: Render actual decimated `min_uv`/`max_uv` envelopes from `canonical_raw.fif`; support `10-20 Standard`, `Average Reference` (CAR across good channels), and `Bipolar Longitudinal` montages; persist `Good/Bad` channel toggles and added event annotations in SQLite across restarts.
- **S4-008 (Real MNE Preprocessing, ICA Gating & Before/After Telemetry)**: Pass UI step switches, preset parameters, and persisted `bad_channels` to `preprocess.py`; check ICA suitability (`good_channels >= 3`, sufficient variance/rank) before running FastICA (explicitly skipping ICA with `ica_skipped_reason` rather than hanging); measure real 50 Hz notch attenuation (dB), real retained epoch counts, real `[n_epochs, n_ch, n_samples]` tensor shape, and real `before_window` vs `after_window` envelopes.
- **S4-009 (Real Feature Extraction, Analytical Verification & Welch PSD)**: Compute per-epoch/per-channel RMS, SD, variance, peak-to-peak, mean amplitude, line length, ZCR, Hjorth activity/mobility/complexity, Welch PSD bands, and frontal alpha asymmetry (`ln F4 - ln F3`); export Apache Parquet + companion CSV, verify analytically against synthetic reference waveforms, and plot real Welch PSD curves.
- **S4-010 (Explicit Honest Gating for Dataset Splits, Training, ONNX & Reports)**:
  - **Datasets & Labels (`06`)**: Display real SQLite participant recordings & epoch/QC counts; allow updating `protocol_stage` and `pss_score` persisted in SQLite; enforce `>= 2` distinct labeled participants & `participant_id` subject-disjoint grouping (`INV-04`) before building `dataset_manifest.json`; provide explicit opt-in `Generate 6-Subject Synthetic Benchmark (Demo)` to test LOSO/ML/ONNX offline end-to-end.
  - **Models (`07`) & Results (`08`)**: Disable `Train Model` cleanly when no audited dataset snapshot exists; train real `scikit-learn` / PyTorch `CleanEEGNet` asynchronously when built; persist leaderboard metrics, loss/F1 history, and confusion matrices in SQLite; run real `export_and_verify_onnx` (`max_abs_diff <= 1e-5`), real `infer_onnx_verify` (`PREDICTED` & `ABSTAIN`), and real `export_report` (searchable PDF + CSV + Parquet).
- **S4-011 (Session Reopen & Workspace Hygiene)**: On startup in Tauri, `list_recordings` hydrates persisted workspace sessions from SQLite without needing browser restarts.
- **S4-012 (Offline Windows `.exe` Packaging & Hidden Console)**: Release NSIS / executable (`eeg-research-workstation.exe`) spawns `.venv\Scripts\python.exe` with Windows `CREATE_NO_WINDOW` (`0x08000000`), runs offline without manual Vite/Python servers, and handles all 12 SQLite tables cleanly.

## 2. Behavior-Driven Acceptance Scenarios (Given / When / Then)

1. **Non-Blocking Auto-Cleaning (`S4-003`)**:
   - **Given** an imported EEG recording is loaded in `04 Preprocessing`,
   - **When** the user clicks `Run Auto-Cleaning`,
   - **Then** Tauri returns a `job_id` immediately (`< 100 ms`), the window remains responsive (navigation & UI events do not freeze / trigger `(Not Responding)`), milestone progress updates stream (`Step 1 -> Step 7`), and completion populates real epoch shape, QC retention, notch attenuation, and Before/After envelopes.
2. **Immediate Cancellation (`S4-004`)**:
   - **Given** a long preprocessing or training job is running,
   - **When** the user clicks `Cancel Job`,
   - **Then** Rust sends termination to the Python child PID (`< 1s`), marks job `canceled`, leaves `data/raw/` and previous SQLite commits intact, and re-enables job execution without app restart.
3. **ICA Inadequacy Guard (`S4-008`)**:
   - **Given** fewer than 3 good EEG channels remain after marking bad channels or flatlines,
   - **When** preprocessing runs with Step 6 (ICA) checked,
   - **Then** FastICA is skipped cleanly with an explicit recorded `ica_skipped_reason`, zero hang or crash occurs, and downstream steps still complete cleanly.
4. **Honest Empty & Unbuilt State (`S4-001`, `S4-010`)**:
   - **Given** a clean database (`0` rows) or single-subject workspace,
   - **When** the researcher visits `02 Overview`, `05 Feature Explorer`, `07 Models`, or `08 Results`,
   - **Then** zero fabricated metrics (`0.824`, `83.1%`, `342/360`, synthetic sine waves) appear; clear empty/prerequisite banners explain what step must run next.
5. **Subject-Disjoint Multi-Subject ML + ONNX Parity (`S4-010`)**:
   - **Given** >= 2 labeled participant sessions built into an audited snapshot (`0` shared subjects across folds),
   - **When** the user trains `RBF-SVM` or `EEGNet-v4` and runs `Export & Verify ONNX`,
   - **Then** real LOSO Macro F1, Balanced Accuracy, ECE, Confusion Matrix, and CPU ORT `max_abs_diff <= 1e-5` persist in SQLite and drive real `PREDICTED` / `ABSTAIN` inference.
