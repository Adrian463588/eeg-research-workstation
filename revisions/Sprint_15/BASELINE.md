# Sprint 15 Baseline Audit (`BASELINE.md`)

**Captured:** 2026-12-01 | **Base Commit:** `cd89caa` (`main`) | **Working Branch:** `codex/sprint-15-ai-research-assistant`

## 1. Environment & Hardware Inventory (Observed)

| Component | Observed State | Version / Spec | Notes |
|---|---|---|---|
| OS / Platform | Windows x64 | WebView2 `158.0.4370.45` | `tauri-driver` & `msedgedriver`: NOT INSTALLED |
| GPU | NVIDIA GeForce RTX 2060 | 6144 MiB VRAM | Fits small quantized models (`<= 4.5 GB`); contend-guarded with PyTorch training |
| Tauri CLI | Installed | `2.12.6` | Desktop package `0.8.0` |
| Python Sidecar Env | Isolated `.venv` | `python 3.12.13` (`pydantic`, `mne`, `scipy`, `pandas`, `pyarrow`, `sklearn`, `torch`, `braindecode`, `onnx`, `onnxruntime`, `skl2onnx`) | `pytest` works via `python\eeg_worker\.venv\Scripts\python.exe` |
| FigCraft CLI | Installed | `0.18.1` (`D:\ArtCraft\FigCraft\figcraft-cli.exe`) | `design/EEG-Research-Workstation.figcraft`, `design/tokens.json` |
| Playwright / Axe | Installed | `@playwright/test 1.65.1`, `axe-core 4.14.1` | Chromium E2E mock-IPC baseline works cleanly |
| Ollama Local Runtime | Running at `http://127.0.0.1:11434` | `0.40.19` | `/api/version` live (`200 OK`) |

### Observed Ollama Tags (`ollama list`)

- **Local GGUF models on disk:** `gemma3:1b` (`815 MB`), `qwen2.5-coder:3b` (`1.9 GB`), `qwen3-4b-fleet:latest` (`2.5 GB`), `huihui_ai/qwen3-abliterated:4b` (`2.5 GB`), `qwen3-8b-fleet:latest` (`5.0 GB`), `huihui_ai/qwen3-abliterated:8b` (`5.0 GB`), `gemma4:e4b` (`6.6 GB`), `gemma4:latest` (`9.6 GB`), plus local `qwythos-*` tags.
- **Cloud-proxied tags (`SIZE = -` behind localhost):** `deepseek-v4-pro:cloud`, `kimi-k2.6:cloud`, `gpt-oss:20b-cloud`, `qwen3-coder:480b-cloud`. (Must be classified explicitly as **Cloud**, never local.)

## 2. Baseline Verification Metrics (Before Sprint 15 Changes)

| Suite | Command | Result | Details |
|---|---|---|---|
| Python Lint | `ruff check python tests` | **FAILED (1 error)** | Pre-existing `E731` lambda assignment at `python/eeg_worker/research_store.py:183` |
| TypeScript Check | `Push-Location apps/desktop; npx tsc --noEmit` | **PASS** | 0 errors |
| Vitest Unit/Integration | `Push-Location apps/desktop; npx vitest run` | **PASS** | 9 files, **46/46 tests passed** in `57.83s` |
| Playwright E2E + Axe | `Push-Location apps/desktop; npx playwright test --reporter=list` | **PASS** | **24/24 tests passed** in `1.5m` (mocked IPC, viewports `1280x720`/`1440x900`/`1920x1080`) |
| Rust Unit & Integration | `cargo test --workspace --locked` | **PASS** | **16/16 passed** (`4` lib + `2` backend_pipeline_e2e + `5` core_contracts + `3` sprint04 + `2` sprint05) |
| Python Scientific Suite | `python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -q --tb=short` | **PASS** | **114/114 passed** in `289.05s` (`0` failed, `29` warnings: sklearn 1.9 `SVC(probability=True)` & MNE `standard_1020` deprecations) |

## 3. Authorized Real EEG Datasets on Disk (Read-Only, Git-Ignored)

- `A1/`: `EEG32BDFCase`, `EEG32CaseData`, `EEG32EDFCase` (`.BDF:1`, `.EDF:1`).
- `POST KONTROL/`: `POST KONTROL/` (30 participant subfolders incl. `A1`..`B15`, `.EDF:30`, `.BDF:30`), `Output/batch-20261122T025022Z-40680838/` (`27` analyzed participants, `32` channels, `200 Hz`, `1-40 Hz` passband), `Research/research-f9943e713b2c/` (`research.sqlite`, `workspace.json`, `runs/analysis-e68f364d8b1e/evidence/tables.xlsx`). No `qeeg`/`topomap` runs saved yet under `POST KONTROL/`.
- `POST EKSPERIMEN_RUANG B/`: 16+ subfolders (`.BDF:16`, `.EDF:16`).
- `TM EEG/`: `PRE KONTROL/`, `POST KONTROL/`, `PRE EKSPERIMEN/`, `POST EKSPERIMEN_RUANG B/`, `UHIDHSIO/`, `UJI COBA/` (`.EDF:82`, `.BDF:81`, `.rar:2`).

## 4. Production Cleanup & Scientific Gaps Identified

1. **Synthetic Generators Exposed in Production UI/IPC (`S15-001`–`S15-004`):**
   - `FeatureDatasetScreens.tsx:826` renders `Generate 6-Subject Benchmark (SYNTHETIC DEMO)`; lines `649`, `1023`, `1032` expose `Synthetic benchmark` Cohort switcher.
   - `apps/desktop/src-tauri/src/lib.rs:2292,2294,2307` registers `generate_sample_file`, `create_and_import_sample`, `start_synthetic_study_job` in production `tauri::generate_handler!`.
2. **Sidebar, Header & Technical Jargon (`S15-004`–`S15-006`):**
   - `fixtures.ts` uses numeric prefixes (`01 Import`..`10 Settings`) and lacks `AI Research Assistant` & sidebar `Help & Manual`.
   - `App.tsx:558` displays `Tauri Desktop IPC Connected` / `Standalone Preview (Tauri IPC Offline)` in the top header.
   - Internal invariants/impl labels leak into primary researcher headings: `INV-01`, `INV-04`, `INV-07`, `SQLite Participant & Label Inventory`, `Saved SQLite Recordings`, `SQLite Registered Models`, `Saved Statistics Runs (SQLite)`, `Subject-Disjoint Leakage Verifier (INV-04)`.
   - `tauri.conf.json` restricts `"minWidth": 1280`, blocking `1024x768` verification.
3. **Dataset Flexibility & Modeling (`S15-007`–`S15-015`):**
   - `DatasetsLabelsScreen` lacks CSV/Excel external label import, unmatched/duplicate/missing audit reporting, custom research targets (binary/multiclass/regression), and completed batch dataset integration.
   - `trainer.py` replaces NaNs with global `0.0` before CV (`np.nan_to_num`), lacks regression estimators/metrics (`MAE/RMSE/R²`), lacks `roc_auc`/`brier_score`/`precision`/`recall`/participant-level metrics, and `CleanEEGNet` lacks train-only internal validation split / early stopping / per-epoch curves.
   - `ResultsOnnxScreen` restricts confusion matrix rendering to `cm.length === 2` and omits participant-level aggregation + model result export bundles.
4. **AI Research Assistant & Ollama Runtime (`S15-016`–`S15-030`):**
   - No Ollama discovery/runtime management, hardware-aware quantization guidance, `:cloud` tag isolation, Windows DPAPI credential storage, Evidence Adapter, response validation loop, scoped session history, or contextual `Interpret results` entry points exist yet.
