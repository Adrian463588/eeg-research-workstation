# Sprint 04 Feature Audit — 9 Screens Control-by-Control Inventory

**Methodology**: Spec Kit + BMAD Audit (`PRD_SPRINT_04_BACKEND_INTEGRATION.md`, `AGENTS.md`). Every UI button, chart, table, and card across Screens 01–09 is classified strictly as `REAL`, `MOCK`, `BROKEN`, `UNIMPLEMENTED`, or `BLOCKED` based on source inspection prior to Sprint 04 fixes.

## 1. Root Cause Summary (Why Manual Test Froze & Failed)

1. **Main-Thread Synchronous Freeze (`EEG Research Workstation (Not Responding)`)**:
   - All 16 Tauri commands in `apps/desktop/src-tauri/src/lib.rs` (including `run_preprocessing`, `train_model`, `build_dataset`, `extract_features`) are synchronous `#[tauri::command] fn`, blocking Tauri's IPC/UI thread.
   - `SidecarRunner::run_subcommand` (`crates/core/src/sidecar.rs:99-105`) blocks on `std::process::Command::output()`.
   - `python/eeg_worker/cli.py:14-23` eagerly imports `mne`, `scipy`, `torch`, `onnx`, and `onnxscript` on module load, adding ~8.0s cold start per invocation (`python -m eeg_worker health` measured at `7.97s`), plus MNE FastICA runtime.
2. **Non-Existent Default Fixture + Swallowed Errors**:
   - `apps/desktop/src/App.tsx:35` preloads `INITIAL_RECORDING` (`rec-sub-014-01`, `canonicalRawPath: 'data/processed/rec-sub-014-01/canonical_raw.fif'`), which does not exist on disk and is absent from `database/research.sqlite` (`0` rows verified across all 12 tables).
   - `PreprocessingScreen` (`SignalPreprocessScreens.tsx:195-212, 242-251`) sets `progressPct={68}` and `activeStep="Step 6 · ICA / EOG Artifact Reject"` hardcoded, never disables buttons, never wires `Cancel Job` to OS process termination, and swallows IPC errors in `catch { setJobRunning(false); }`.
3. **Disconnected Signal, Feature, Dataset, Model & Result Displays**:
   - `SignalWaveformSvg` (`WorkstationPrimitives.tsx:263-281`) draws synthetic sine waves via `buildWavePath` (`ipc.ts:86-110`) instead of `read_signal_window`.
   - Browser `<input type="file">` (`ImportOverviewScreens.tsx:211-216`) cannot expose native OS file paths to Rust/Python, forcing fallback to hardcoded strings.

## 2. Screen-by-Screen Control Classification

| Screen | Control / Element | Pre-Fix Status | Root Finding | Sprint 04 Target Action |
| --- | --- | --- | --- | --- |
| **Global Shell** | `INITIAL_RECORDING` preload (`App.tsx:35`) | `MOCK` | Loads non-existent `sub-014_stress_01.edf` | Default to `null`; load real persisted recordings from SQLite via `list_recordings` |
| **01 Import** | `Browse Local EEG Recording` `<input type="file">` | `BROKEN` | WebView2 hides full OS path; no `probe_file` call | Replace with native OS file picker (`pick_eeg_file` via `rfd`) + path input + real `probe_file` |
| **01 Import** | `Select .edf Recording` / `Select Tabular .csv Preset` | `MOCK` | Toggles local radio string only | Replace with explicit `Generate Synthetic Sample (.edf/.csv)` labeled `SYNTHETIC DEMO` creating real disk files |
| **01 Import** | `Simulate Unknown .dat Binary` | `MOCK` | Hardcodes UI error banner | Keep optional negative self-test against real temp `.dat` or real `probe_file` error path |
| **01 Import** | `SHA-256 Digest (Pre-Ingest)` & `Detected Signature` | `MOCK` | Hardcoded `'4f9b2c88...'` (`ImportOverviewScreens.tsx:243`) | Populate strictly from `probe_file` output (`sha256`, `format`, `sfreq_hz`, `channels`) |
| **01 Import** | `Validate & Import` | `BROKEN` | Runs `runBackendCreateSample` only for `edf`; falls back to fake `INITIAL_RECORDING` on `.csv` or error | Call real async `import_recording` for `.edf/.bdf/.vhdr/.set/.fif/.csv/.tsv/.xlsx`; surface structured errors; persist SQLite |
| **01 Import** | `Preview First 50 Rows` / `Auto-Map CSV Columns` | `MOCK` | Displays hardcoded 2-row div & static `['Fp1','Fp2','F3','F4']` | Populate real `columns` and up to 50 parsed rows returned by `probe_file`; inspect real headers |
| **02 Overview** | Pipeline progression badges (`1..6`) | `MOCK` | Hardcodes `idx <= 2` always green (`ImportOverviewScreens.tsx:469`) | Compute dynamically from persisted `session`, `processing_runs`, `features`, `datasets`, `models`, `predictions` |
| **02 Overview** | `MetricCard`s, `Channel Quality`, `Annotations Timeline` | `MOCK` / `PARTIAL` | Shows `INITIAL_RECORDING` fixtures; static `'3 · 4.2s'` flagged intervals | Bind directly to real SQLite recording/channels/events/QC counts |
| **02 Overview** | `Multichannel EEG Preview` (`SignalWaveformSvg`) | `MOCK` | Uses `buildWavePath` sine curves | Fetch real `read_signal_window` (`min_uv`/`max_uv`) for channels 0..3 from `canonical_raw.fif` |
| **02 Overview** | `Clear Session` / `Switch File` / `Inspect Full Signal` | `REAL` | Navigation / UI reset works cleanly | Keep; optionally select persisted recording from SQLite list |
| **03 Signal Explorer** | Main Multichannel Trace (`SignalWaveformSvg`) | `MOCK` | Uses `buildWavePath` synthetic waves regardless of imported file | Call async `read_signal_window(fif, offsetS, windowS=10, widthPx=900, montage)` on offset/montage/channel change |
| **03 Signal Explorer** | `< Start`, `< 2s`, `2s >`, `Timeline Scrubber`, `Gain`, `Montage` | `PARTIAL` | Updates React state without backend `read_signal_window` or montage transform | Wire pan/zoom/montage (`10-20 Standard`, `Average Reference`, `Bipolar Longitudinal`) to `viewer.py` |
| **03 Signal Explorer** | `Add Annotation` (`AnnotationModal`) | `BROKEN` | Appends only to React state; lost on restart | Persist to SQLite `events` table via `add_event_annotation` & reload on reopen |
| **03 Signal Explorer** | `Channel & QC Inspector` (`Good/Bad` toggle, visibility) | `BROKEN` | Toggle updates RAM only; never saved to SQLite `channels.is_bad` or passed to preprocessing | Persist via `set_channel_bad` in SQLite; forward `bad_channels` directly to `preprocess.py` |
| **04 Preprocessing** | `Run Auto-Cleaning` | `BROKEN` | Blocks UI synchronously on main thread; ignores step checkboxes & bad channels; hides errors | Launch async background job `start_preprocessing_job`; stream real progress milestones; enforce errors |
| **04 Preprocessing** | `JobProgress` (`68%` / `Cancel Job`) | `MOCK` / `BROKEN` | Hardcoded `68%`; `Cancel Job` only hides banner while OS process keeps running | Bind to `job-progress` events (`queued/running/step_k/completed/failed/canceled`); kill Python PID via `cancel_job` |
| **04 Preprocessing** | `Auto-Clean Research Default` / `Strict Stress QC` / `Custom` | `PARTIAL` | Updates highlight pill only; step parameters never change | Apply distinct real DSP parameters (e.g., Strict QC tightens flatline/clipping thresholds, 1-40 Hz) and disable Custom presets cleanly |
| **04 Preprocessing** | `Ordered Reversible Cleaning Stack` toggles (Steps 1–7) | `BROKEN` | `props.steps` ignored by `runBackendPreprocess` | Serialize `steps` (`use_qc`, `use_interp`, `bandpass_enabled`, `notch_enabled`, `reref`, `use_ica`, `use_epoch`) to Python `preprocess.py` |
| **04 Preprocessing** | `Visual Before vs After Cleaning` (`SignalWaveformSvg`) | `MOCK` | Draws fake sine waves | Render real decimated `before_window` vs `after_window` arrays returned by `preprocess.py` |
| **04 Preprocessing** | `Epoch Retention & Time-Series Manifest` cards (`342 / 360`, `[342, 8, 1024]`, `-41.8 dB`) | `MOCK` | Hardcoded JSX text (`SignalPreprocessScreens.tsx:327-335`) | Render real `n_retained / n_total`, `[n_epochs, n_ch, n_samples]`, measured `notch_attenuation_db`, and ICA status/skip reason |
| **05 Feature Explorer** | `Welch PSD Spectrum` SVG | `MOCK` | Hardcoded `<path d="M 35 120 Q ...">` | Compute real PSD per condition/channels via backend `compute_psd` (`scipy.signal.welch` / `mne`) and render real frequency curve; empty state until cleaned signal exists |
| **05 Feature Explorer** | `Condition EDA Summary` & `Scientific EEG Feature Matrix` | `MOCK` | Hardcoded `VALID_FEATURE_ROWS` (`12.84 µV²/Hz`, etc.) | Extract real features from `epochs_clean-epo.fif` via async `extract_features`; display computed stats per channel/feature from Parquet |
| **05 Feature Explorer** | `Export Features (Parquet / CSV)` | `BROKEN` | Shows fake `setExportedBanner(true)` without calling backend | Execute real `extract_features` (+ CSV side-export) writing Parquet + SQLite `features` row + real SHA-256 |
| **06 Datasets & Labels** | `Participant & Label Mapping` table (`INITIAL_SUBJECTS`) | `MOCK` | Displays hardcoded 6 subjects (`sub-001..sub-024`) | Query persisted recordings/participants/epochs/labels from SQLite; allow editing `protocol_stage` & `pss_score` saved to DB |
| **06 Datasets & Labels** | `Link VAS/PSS CSV` modal & `Build Dataset Snapshot` | `BROKEN` | Updates local threshold only / shows fake SHA-256 `9d72b1f4...` | Require >=2 distinct labeled subjects; provide explicit `Generate 6-Subject Synthetic Benchmark (Demo)` for offline testing; run real `build_dataset` & verify `0` shared subjects |
| **07 Models** | `Experiment Leaderboard` (`INITIAL_EXPERIMENTS`) | `MOCK` | Displays fabricated `0.824` / `0.781` metrics | Populate solely from SQLite `models` table (empty cleanly until trained!) |
| **07 Models** | `Train Model` (`JobProgress` `62%`) & Loss/F1 Curve SVG | `MOCK` / `BROKEN` | Shows fake `62%` progress + fake SVG bezier curve | Launch real async `start_training_job` ONLY when built `dataset_manifest.json` exists; stream fold/epoch milestones & real curve; disabled with clear gate message otherwise |
| **08 Results** | Metric cards, Confusion Matrix, `model.onnx`, Parity `3.2e-7` | `MOCK` | Hardcodes `0.824`, `83.1%`, `0.041`, `3.2e-7`, `84.2%` | Bind directly to selected persisted model manifest + confusion matrix from SQLite; disabled cleanly if no verified ONNX model exists |
| **08 Results** | `Run Valid Epoch Test` / `Simulate Bad QC` / `Export Research Report` | `MOCK` | Swaps two static JS objects & writes fake string | Call real `export_and_verify_onnx`, `infer_onnx_verify` (`PREDICTED` / real `ABSTAIN`), and real `export_report` (writing real PDF/CSV/Parquet on disk) |
| **09 Settings** | `Run Diagnostics`, `Backup SQLite DB`, `Export Diagnostic Bundle` | `REAL` (sync) | Connected to Rust/Python, runs synchronously & displays fallback fake string in browser | Convert to `async fn` commands; remove fake fallback metrics in non-Tauri browser error path; expose real live hardware note (`P2 Deferred`) |
