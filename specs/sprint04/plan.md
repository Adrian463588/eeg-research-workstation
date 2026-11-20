# Sprint 04 Architecture & Implementation Plan

**Methodology**: Spec Kit + BMAD Architecture Plan (`KISS`, `YAGNI`, `DRY`, `SOLID`, Clean Architecture).

## 1. Control Plane (Rust Core + Tauri v2 Async IPC)

1. **`crates/core/src/sidecar.rs` (Process Streaming + Deadlock Prevention + Cancellation)**:
   - On Windows (`#[cfg(windows)]`), attach `.creation_flags(0x08000000)` (`CREATE_NO_WINDOW`) to `Command` so Python workers never spawn flashing console windows inside release `.exe`.
   - Introduce `SidecarRunner::run_subcommand_cancellable`:
     - Spawns child with `Stdio::piped()` for both stdout and stderr.
     - Drains stdout and stderr on **two concurrent OS threads** (eliminates the classic 4 KB / 64 KB pipe-buffer deadlock when stderr and stdout both emit substantial output).
     - Reads stdout lines incrementally; lines matching `{"event":"progress", ...}` trigger progress callbacks in real time; the final JSON object line returns as payload.
     - Monitors an `Arc<AtomicBool>` cancel flag and `Duration` watchdog timeout; on cancel or timeout, kills the child process (`child.kill()`), joins reader threads cleanly, and returns structured `SidecarError::Canceled` / `SidecarError::Timeout`.
2. **`crates/core/src/jobs.rs` (Async Job Manager)**:
   - Maintains thread-safe `HashMap<String, JobRecord>` (`Mutex`, NEVER held across `thread::sleep` or `child.wait()`).
   - Exposes `create_job`, `mark_running`, `update_progress`, `complete_job`, `fail_job`, `cancel_job`, `get_job`, returning `JobAccepted`, `JobProgress`, and `JobOutcome` structs matching PRD §5.
3. **`crates/core/src/storage.rs` (Complete SQLite Repository Synchronization)**:
   - Add read/update methods needed by all 9 screens:
     - `list_recordings(&self)` / `load_recording_session(&self, recording_id)` (joins `recordings`, `sessions`, `participants`, `channels`, `events`, latest `processing_runs`, latest `features`).
     - `set_channel_bad(&self, recording_id, channel_name, is_bad)`.
     - `add_event(&self, recording_id, onset_s, duration_s, code, description)` returning event ID.
     - `list_study_subjects(&self)` & `upsert_subject_label(&self, participant_id, recording_id, protocol_stage, label_value, pss_score, threshold_spec)`.
     - `list_models(&self)` / `get_latest_model(&self)`.
4. **`apps/desktop/src-tauri/Cargo.toml` & `src/lib.rs`**:
   - Add `tokio` (minimal `sync` feature or Tauri built-in `async_runtime::spawn_blocking`) and `rfd = "0.18"` (native Windows Explorer file picker via `pick_eeg_file`).
   - Convert ALL I/O and Python-backed Tauri commands to **`async fn`** executing inside `tauri::async_runtime::spawn_blocking` (zero synchronous blocking on main UI thread!).
   - Emit Tauri `"job-progress"` events while executing async jobs (`start_preprocessing_job`, `start_training_job`, `start_synthetic_study_job`, etc.) AND expose `get_job_status(job_id)` + `cancel_job(job_id)`.
   - Replace hardcoded `"2026-11-19T00:00:00Z"` timestamps with `std::time::SystemTime` ISO-8601 helper.

## 2. Scientific Data Plane (`python/eeg_worker/`)

1. **`cli.py`**: Move heavy library imports (`mne`, `scipy`, `torch`, `onnx`, `skl2onnx`, `sklearn`) inside individual subcommand handlers (`dispatch_*`), keep lightweight `health` & `probe` subcommands fast; add `progress_cb` JSONL flusher (`{"event":"progress","stage":...,"completed":...,"total":...,"message":...}`) and support new subcommands `psd`, `synthetic-study`, `onnx-export`, `report`.
2. **`importer.py`**: Enhance `probe_recording` (lazy MNE import ONLY when native EEG binary is probed!) to inspect actual headers (`ch_names`, `sfreq_hz`, `n_channels`, `duration_s`) for `.edf/.bdf/.vhdr/.set/.fif`, and actual `columns` + up to **50 rows** (`max_rows=50`) + detected delimiter for `.csv/.tsv/.xlsx`.
3. **`viewer.py`**: Add `montage` argument (`10-20 Standard`, `Average Reference`, `Bipolar Longitudinal`), applying real signal transformations in Python (`Raw.copy().set_eeg_reference('average')` / bipolar pair differences) and returning transformed real `min_uv`/`max_uv` envelopes + updated channel RMS `µV`.
4. **`preprocess.py`**:
   - Honor `steps` config booleans (`use_qc`, `use_interp`, `bandpass_enabled`, `notch_enabled`, `reref`, `use_ica`, `use_epoch`) and `bad_channels` list.
   - Check rank / good-channel adequacy (`len(good_chs) < 3` or rank `< 2` or flat variance) -> skip FastICA explicitly (`ica_applied: false`, `ica_skipped_reason`) rather than risking solver hang.
   - Compute REAL `before_window` & `after_window` decimated envelopes (`0..10s`, up to 4 channels, `~300px` bins) + REAL `notch_attenuation_db` from Welch PSD around `notch_hz` (when notch applied) + REAL retained vs dropped epoch counts checking `NaN/Inf/flatline/clipping`.
5. **`features.py`**: Verify and expose exact per-channel & condition-median metrics (`rms_uv`, `std_uv`, `var_uv2`, `ptp_uv`, `mean_uv`, `line_length_uv`, `zcr_ratio`, `hjorth_activity`, `hjorth_mobility`, `hjorth_complexity`, band powers & Frontal Alpha Asymmetry when `F3` & `F4` present), companion CSV export beside Parquet, plus `compute_psd_curve` returning real frequency bins `(0.5..45 Hz)` for UI plotting.
6. **`dataset.py`, `trainer.py`, `onnx_export.py`, `infer.py`, `reports.py`**: Wire cleanly through `cli.py` + Rust `lib.rs` with fold/epoch progress callbacks and explicit synthetic 6-subject study generator (`synthetic_study.py` helper) for offline benchmark demo testing without faking numbers.

## 3. UI Integration (`apps/desktop/src/`)

- Preserve `#0B0C0F` / `#17191E` / `#E5484D` FigCraft tokens and responsive layout unchanged.
- `App.tsx`: Start with `session = null`; invoke `list_recordings` on startup in Tauri to restore workspace history; persist channel `isBad` & event annotations directly to SQLite.
- `WorkstationPrimitives.tsx`: Update `SignalWaveformSvg` to render **real** `min_uv`/`max_uv` envelopes passed via `traces` prop (zero calls to `buildWavePath`!). Show explicit loading/empty notice if trace data hasn't arrived yet.
- Remove `buildWavePath`, `INITIAL_RECORDING`, fake default arrays in `fixtures.ts` (keep only static `RESEARCH_DISCLAIMER`, `NAV_ITEMS`, `INITIAL_PIPELINE_STEPS` preset config!).
- Screens `01`–`09`: Replace all hardcoded numbers, progress (`68%`, `62%`), and silent catches with async `JobManager` subscription (`listen('job-progress', ...)` + fallback polling), explicit loading/disabled states during active jobs, real error banners, and honest empty/blocked notices when upstream artifacts (`processed`, `features`, `dataset`, `model`) do not yet exist.
