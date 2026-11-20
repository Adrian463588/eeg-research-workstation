# Sprint 06 Verification (`004-batch-eeg`)

## Real Windows Worker Runs (Recorded in `9334ed8` Local QA)

The local QA run selected BDF when a BDF alternative was present and the single available source otherwise. No condition or participant alignment was inferred. The research preset used 2 s epochs, 50% overlap, a 1–40 Hz band pass, and amplitude QC. The four batches were independent (note the RAR fixture may repeat an acquisition already in another batch and is not added to a subject total).

| Source type | Processed / selected | Epochs retained | Channel × epoch features | Elapsed worker time |
| --- | ---: | ---: | ---: | ---: |
| Control ZIP | 30 / 30 | 19,615 | 627,680 | 383.69 s |
| Room A folder | 17 / 17 | 10,320 | 330,240 | 207.49 s |
| Room B folder | 16 / 16 | 10,298 | 329,536 | 253.94 s |
| Single-record RAR | 1 / 1 | 637 | 20,384 | 17.72 s |

Workers were started in two separate QA processes running one recording at a time. Peak observed worker working set was `845,455,360` bytes (excluding any separate archive extractor). Timings include local disk writes, genuine feature extraction, and aggregation and are not throughput targets.

## Story & Acceptance Criteria Traceability

| Story / Check | Status | Verified Evidence |
| --- | --- | --- |
| `S6-01` Safe Source Preflight (`batch_sources.py`) | **PASS** | `scan_batch` groups `.EDF`/`.BDF` equivalents with `selected=None`, catalogs EEG32/EEGLAB companions & nested archives without recursive extraction, and rejects traversal (`..`), reserved names (`CON`), and case-insensitive collisions (`tests/test_batch_eeg.py`: `test_archive_scan_groups_alternates_and_ignores_nested`, `test_archive_unsafe_entries_rejected`). |
| `S6-02` Background Runner & Resume (`batch.py`, `preprocess.py`) | **PASS** | `run_batch` stages in isolated temp dirs under exclusive `.lock`, saves `cleaned_raw.fif`, `cleaned_qc`, `epoch_decisions`, `epochs_index.parquet`, `features.parquet`, isolates failing siblings (`COMPLETED_WITH_ERRORS`), and resumes idempotently (`reused == 1`) with SHA-256 artifact checks (`test_batch_continuous_epochs_features_and_resume`, `test_batch_fault_isolation_and_blocked_statistics`). |
| `S6-03` Cohort EDA & Inferential Guards (`batch_analysis.py`) | **PASS** | Aggregates participant means without fabricating missing labels or channels; returns `BLOCKED` on unverified study tests/ML/alignment; computes `fdr_bh`-corrected `welch_t` and sample-aligned cross-participant waveform Pearson correlations (`test_batch_verified_labels_fdr_and_aligned_waveform_correlation`, `test_verified_cross_participant_alignment_and_reference_test`). |
| `S6-04` Desktop IPC & Sidecar Resolution (`lib.rs`, `sidecar.rs`) | **PASS** | Tauri commands (`pick_batch_paths`, `scan_batch_sources`, `start_batch_job`, `open_batch_result`) compile cleanly and `resolve_sidecar_paths_from` resolves bundled `.venv`, ancestor workspace `.venv`, and standalone `resources/python` (`cargo test --workspace`: `12 passed`). |
| `S6-05` FigCraft & Persistent `BatchScreen` UI | **PASS** | [`BatchScreen.tsx`](../../apps/desktop/src/screens/BatchScreen.tsx) mounted persistently in [`App.tsx`](../../apps/desktop/src/App.tsx) enforces EDF/BDF disambiguation and approval checkbox before enabling `Run approved batch`, displays honest `BLOCKED` statuses, and triggers `open_batch_result` (`app.test.tsx`: `9/9` passed). |
| Study Tests / Cross-Alignment / Supervised ML | **BLOCKED (By Design Guard)** | Unverified batches leave inferential comparisons, aligned waveform correlations, and `supervised_ml` at `BLOCKED` until researcher-supplied CSV/XLSX mappings & validated splits are provided. Standalone ONNX parity & abstain gates pass (`tests/test_training_onnx_parity.py`, `core_contracts.rs`). |
| Hard termination and low-space preflight | **PASS** | Terminated a real Windows worker after its first recording was published. Resume finished both recordings and reused the first. A second resume reused both recordings and the same cohort. A simulated zero-free-space check refused to start processing. |
| Portable Windows package | **PASS** | Extracted the tagged portable ZIP, provisioned its locked Python environment from the local cache with `uv sync --locked --offline --no-dev`, and exercised RAR review, approval, cancellation, resume and artifact reuse through Tauri. Separately tested RAR streaming with the Windows `tar.exe` fallback. |
| Numerical cohort EDA | **PASS** | Independently recomputed RMS mean, sample SD, minima and maxima and checked all 496 RMS channel pairs in each output. For one recording per batch, recalculated all 496 cleaned-signal Pearson coefficients using the union of retained sample indices. The single-participant cohort correctly had no estimable across-participant coefficient. |
| Physical disk failure / fresh offline host | **NOT RUN** | Physical disk exhaustion during writes, termination inside an active MNE computation, and installing on a fresh disconnected host were not tested. Batch adapters are limited to EDF/BDF/FIF. |

## Post-Edit Automated Suite Results

## Published Windows package

Tag `v0.3.0` points to implementation commit `9334ed87e6ea6fc59429a37599f6b2e4119cb8c6`. The locally tested NSIS and portable packages were published to the [v0.3.0 release](https://github.com/Adrian463588/eeg-research-workstation/releases/tag/v0.3.0). An authenticated download of both assets matched the published SHA-256 file, and GitHub returned v0.3.0 as latest. The tag's frontend, Python and Rust steps completed successfully before publication.

- `uv lock --project python/eeg_worker --check`: Resolved 114 packages (exit `0`)
- `.\python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501`: `All checks passed!` (exit `0`)
- `.\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -v --tb=short`: **`52 passed`** (`0 failed`, including `8` cases in `tests/test_batch_eeg.py`)
- `cargo test --workspace`: **`12 passed`** (`0 failed`: `backend_pipeline_e2e` `2`, `core_contracts` `5`, `sprint04_jobs_and_db` `3`, `sprint05_stats_db` `2`)
- `npm --prefix apps/desktop run typecheck`: `0` errors (`exit 0`)
- `npm --prefix apps/desktop test`: **`9 passed`** (`0 failed`, `14.53s`)
- `npm --prefix apps/desktop run build`: `363.87 kB` JS bundle built cleanly (`exit 0`)
