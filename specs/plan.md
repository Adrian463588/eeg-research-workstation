# Technical Implementation Plan — EEG Research Workstation (Windows Offline)

> Status: Gate 2 Architecture & Stack Specification (`Spec Kit + BMAD Architect`).
> Sources: `specs/constitution.md`, `specs/requirements.md`, `AGENTS.md`, `Reference1.md`, `docs/setup/reference-audit.md`.

## 1. Pinned Technology Stack & Version Matrix (Verified Local Versions)

| Layer | Technology | Pinned / Verified Version | Rationale & Compatibility Notes |
| --- | --- | --- | --- |
| **Desktop Shell** | Tauri v2 (`tauri-cli` / `tauri`) | `tauri-cli 2.12.6` (Rust target `x86_64-pc-windows-msvc`) | Matches `Reference1.md` §2/§11; `tauri-cli 3.0.0-alpha.6` intentionally avoided (pre-release). |
| **Systems Core** | Rust / Cargo / Rustup | `rustc 1.100.0`, `cargo 1.100.0`, `rustup 1.29.3` | Latest stable MSVC toolchain; avoids GNU/MSVC mismatch. |
| **Build Toolchain** | VS 2022 Community + Windows SDK | VS `17.14.45` (MSVC `14.44.35207`), SDK `10.0.26100.0` & `10.0.22621.0` | Verified complete on host for Tauri v2 & native Rust/Python crates. |
| **WebView Runtime** | Microsoft Edge WebView2 | Installed `157.0.4341.60` | Required by Tauri v2 on Windows; offline bundling strategy defined in §6. |
| **Frontend UI** | Node.js LTS + React + TS + Tailwind | Node `24.11.0` LTS, `npm 11.6.1` | Active Node 24 LTS (`>=22.17`). React + TS + Tailwind CSS + Canvas/Plotly.js. |
| **Python Sidecar Runtime** | Isolated `uv` `.venv` (CPython x64) | `Python 3.12.13` (`uv 0.13.9`), locked in `python/eeg_worker/uv.lock` | Selected `3.12.13` because `pyedflib 0.1.42` ships Windows `win_amd64` binary wheels up to `cp312` and `eegprep`/`mnelab` target `>=3.12`. |
| **EEG Scientific Core** | MNE-Python + edfio + eeglabio + eegprep | `mne==1.13.2`, `edfio==0.4.18`, `eeglabio==0.1.4`, `eegprep==0.5.0`, `pyedflib==0.1.42` | Handles `.edf`/`.edf+`/`.bdf`/`.vhdr`/`.set`/`.fif` I/O, filtering, ICA, epoching, QC. |
| **DSP & Dataframes** | NumPy + SciPy + pandas + PyArrow | `numpy==2.5.5`, `scipy==1.18.1`, `pandas==3.1.1`, `pyarrow==26.0.1` | Vectorized DSP, Parquet `[epochs, channels, features]` storage. |
| **Classical ML & DL** | scikit-learn + PyTorch + Braindecode | `scikit-learn==1.9.1`, `torch==2.15.0` (CPU default), `braindecode==2.0.0`, `skorch==1.4.0` | CPU-only offline default (`INV-08`). Optional CUDA: host Driver `581.83` (`CUDA 13.0`) aligns with `cu130` (`torch 2.9.1+cu130`) or driver upgrade for `cu132`. |
| **ONNX Export & Runtime** | ONNX + onnxscript + skl2onnx + ORT | `onnx==1.23.2`, `onnxscript==0.7.2`, `onnx-ir==1.1.0`, `skl2onnx==1.20.0`, `onnxruntime==1.32.0` | `onnxscript` verified required for `torch.onnx.export(..., dynamo=True, opset_version=18)`. |
| **P2 Live Acquisition (Deferred)** | BrainFlow | `brainflow==5.24.0` | Present for future P2 hardware integration once headset/SDK is confirmed. |
| **Database** | SQLite | Embedded (`rusqlite` / `sqlx` in Rust) | Relational metadata, provenance, labels, audit logs; large arrays live on disk. |
| **Local Container Dev Tool** | Kiri Daemon (`libracoder/kiri`) | `Kiri 0.2.1` (WSL2 `kiri` distro, Docker Engine API `27.5.1`) | Developer-side lightweight container runtime (`docker --context kiri`); NOT a runtime dependency of the desktop `.exe`. |

---

## 2. Modular Monolith Architecture & Dependency Boundaries

```text
+-----------------------------------------------------------------------+
| Windows Desktop App (Tauri v2 + WebView2)                             |
|  [React 19 / TypeScript / Tailwind CSS / Canvas EEG Waveform + PSD]   |
+-----------------------------------+-----------------------------------+
                                    | Tauri Commands + Events (metadata & paths only)
+-----------------------------------v-----------------------------------+
| Rust Application Core (`crates/core`, `apps/desktop/src-tauri`)       |
|  - Job Queue & Sidecar Supervisor   - SQLite Provenance Repository    |
|  - Path Canonicalization & SHA-256  - Decimated Waveform Binary Cache |
|  - ONNX Runtime (`ort`) Inference + QC/Abstain Gate                   |
+-------------------+-----------------------------------+---------------+
                    | Local CLI / JSONL Control IPC     |
                    | (Pointers to FIF/Parquet/NPY;     |
                    |  NEVER raw EEG arrays over JSON)  |
+-------------------v-----------------------------------+---------------+
| Python Scientific Sidecar (`python/eeg_worker`)                       |
|  - MNE Import & Metadata Parser     - Preprocessing & ICA / QC        |
|  - Feature Extractor (Parquet)      - Subject-Grouped Splitter (LOSO) |
|  - scikit-learn & Braindecode/PyTorch Training                        |
|  - ONNX Export (`dynamo=True` / `skl2onnx`) + Parity Gate             |
+-----------------------------------------------------------------------+
```

### Strict Dependency Boundaries
1. **Frontend (`apps/desktop/src/`)**: Pure presentation, interactive Canvas/Plotly charts, form validation, non-diagnostic banners. Zero direct filesystem access outside Tauri command APIs.
2. **Rust Core (`crates/`)**: Owns SQLite (`research.sqlite`), filesystem sandboxing under workspace `data/`, SHA-256 verification of raw EEG files, sidecar process lifecycle, decimated binary waveform reads, and production offline ONNX inference + `ABSTAIN` enforcement.
3. **Python Sidecar (`python/eeg_worker/`)**: Stateless worker commands invoked by Rust core (`inspect`, `preprocess`, `extract-features`, `train`, `export-onnx`). Reads/writes structured `.fif`, `.parquet`, `.npy`, and `.json` manifests under `data/processed/`, `data/features/`, `models/`.
4. **No Network / No Cloud Services**: Zero HTTP listeners on public interfaces; zero external telemetry or cloud DB dependencies.

---

## 3. IPC & Data Exchange Contract

- **Control Channel (Rust <-> Python)**: Subprocess stdin/stdout newline-delimited JSON (`job_id`, `command`, `input_path`, `output_dir`, `params_json`, `progress_pct`, `status`, `error_code`).
- **Bulk Signal Channel (Viewer & Tensors)**:
  - Waveform viewer caches decimated float32 channel blocks or memory-mapped raw segments (`data/processed/cache/`), returning downsampled `[channels, pixels*2]` min/max envelopes (`< 1 MB` per pan/zoom call).
  - Epoch time series stored as MNE `.fif` or float32 `.npy` + JSON header (`[epochs, channels, samples]`, `channel_names`, `units="µV"`, `sfreq`, `time_intervals`, `recording_id`).
  - Feature matrices stored as Apache Parquet (`[epochs * channels, features]` or `[epochs, channels, features]` with explicit `subject_id`, `session_id`, `recording_id`, `epoch_id`, `channel`, `t_start`, `t_end`, `label`).

---

## 4. SQLite Storage Schema (`database/research.sqlite`)

| Table | Key Columns & Provenance Invariants |
| --- | --- |
| `participants` | `id` (PK), `pseudonym_code` (UNIQUE), `consent_ref`, `created_at` |
| `sessions` | `id`, `participant_id` (FK), `session_date`, `protocol_name`, `condition_notes` |
| `recordings` | `id`, `session_id` (FK), `raw_rel_path`, `format`, `sha256`, `sfreq_hz`, `duration_s`, `n_channels`, `read_only_verified` |
| `channels` | `id`, `recording_id` (FK), `ch_index`, `name`, `ch_type`, `unit` (`µV`), `montage`, `is_bad` |
| `events` | `id`, `recording_id` (FK), `onset_s`, `duration_s`, `code`, `description` |
| `processing_runs` | `id`, `recording_id` (FK), `params_json`, `qc_summary_json`, `qc_passed`, `pipeline_version`, `lib_versions_json`, `output_path`, `created_at` |
| `epochs` | `id`, `processing_run_id` (FK), `epoch_index`, `t_start_s`, `t_end_s`, `n_samples`, `qc_passed` |
| `labels` | `id`, `epoch_id` (FK), `participant_id` (FK), `label_value`, `protocol_stage`, `label_source`, `questionnaire_score`, `threshold_spec` |
| `features` | `id`, `processing_run_id` (FK), `parquet_path`, `feature_schema_json`, `sha256`, `created_at` |
| `models` | `id`, `model_name`, `track` (`classical_ml`/`deep_learning`), `onnx_path`, `manifest_path`, `parity_max_diff`, `loso_metrics_json`, `created_at` |
| `predictions` | `id`, `model_id` (FK), `recording_id` (FK), `epoch_id` (FK), `status` (`PREDICTED`/`ABSTAIN`), `abstain_reason`, `probabilities_json`, `created_at` |
| `audit_logs` | `id`, `actor`, `action`, `entity_type`, `entity_id`, `details_json`, `created_at` |

---

## 5. ONNX Bundle & Parity Contract (`models/onnx/<model_id>/`)

Every exported model folder MUST contain:
1. `model.onnx` (exported via `torch.onnx.export(..., dynamo=True, opset_version=18)` or `skl2onnx`)
2. `pipeline_manifest.json`:
   - `model_id`, `pipeline_version`, `created_at`, `track`
   - `input_shape`: `[batch, channels, samples]` or `[batch, n_features]`
   - `channel_order`: ordered list of exact channel names
   - `sfreq_hz`, `epoch_samples`, `filters` (`l_freq`, `h_freq`, `notch_hz`), `reref_method`
   - `scaler`: explicit per-channel/per-feature mean & std (or `none`)
   - `label_map`: e.g. `{"0": "baseline", "1": "stress_task"}`
   - `qc_thresholds`: `max_abs_uv`, `max_flatline_pct`, `max_nan_count`
   - `abstain_rule`: `min_confidence` / entropy cutoff + `non_diagnostic_notice`
   - `parity_report`: `max_abs_diff <= 1e-5` on deterministic test fixture.

---

## 6. Windows Packaging & Offline WebView2 Strategy (ADR Summary)

- **ADR-001 (Hybrid Rust + Python Sidecar vs Pure Rust)**: Adopted Hybrid. Rust (`tauri` + `ort` + `rusqlite`) handles desktop shell, sandboxing, caching, and offline inference; Python (`MNE`, `SciPy`, `scikit-learn`, `PyTorch`, `Braindecode`) handles mature EEG science & training.
- **ADR-002 (Bundled Standalone Python Sidecar)**: Production Windows installer (`.exe` NSIS / WiX via `cargo tauri build`) bundles a self-contained frozen/embeddable Python distribution (`PyInstaller --onedir` or `python-build-standalone` + locked `.venv` site-packages) as a Tauri `externalBin`/resource so end users do NOT install Python manually.
- **ADR-003 (Offline WebView2 Provisioning)**: Target Windows 11 machines ship Evergreen WebView2 (`157.0.4341.60` verified locally). For strict air-gapped offline Windows 10/11 targets, Tauri bundler `webviewInstallMode` uses `offlineInstaller` (bundling `MicrosoftEdgeWebView2RuntimeInstallerX64.exe`, ~160 MB) or `embedBootstrapper` fallback documented in release configuration.
- **ADR-004 (CPU Default + Optional CUDA)**: All training and ONNX inference pipelines pass on CPU (`CPUExecutionProvider`) to guarantee universal offline execution (`INV-08`). Optional CUDA acceleration requires matching NVIDIA driver + CUDA runtime (`cu130` for Driver 581.83 or upgraded driver for `cu132`) and falls back gracefully to CPU.
- **ADR-005 (Clean-Room Licensing)**: All product Rust/TS/Python code is written clean-room. `R01` (proprietary EULA), `R04`/`R06`/`R12` (GPL-3.0), and `R14`/`R15` (unlicensed) MUST NOT have source code copied into product crates/packages.
