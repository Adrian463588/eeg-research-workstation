# Requirement and contract trace

| Gate | Frontend | Tauri / worker | Persistence | Test |
| --- | --- | --- | --- | --- |
| FS-A | Import, Overview, Viewer, Preprocessing, Feature Explorer | `probe_file`, `import_recording`, `read_signal_window`, `start_preprocessing_job`, `start_feature_extraction_job`, `export_clean_eeg` | SQLite, raw SHA-256, continuous and epoch FIF, NPY and features | Native single flow, Python import/viewer/EDA/unit tests |
| FS-B | Import, Batch EEG, Workbench sources | `stage_recording_archive`, `scan_batch_sources`, `start_batch_job`, `BatchSources`, `run_batch` | Staged recordings, batch SQLite, source hashes, immutable selection and checkpoint manifests | Staging regression, real archive and recursive inventory, unsafe member rejection |
| FS-C | Timeline and Metadata | Research IPC, `timeline_workbook`, `timeline_alignment`, `timeline_signal` | Reviewed SQLite version, sample interval/segment and artifact hashes | Real workbook audit, approved synthetic timeline, negative timing cases |
| FS-D | Statistics, signal and feature panels, evidence report | `start_eda_correlation_job`, `start_statistical_test_job`, research IPC, `statistics.py`, `features.py` | Numeric Parquet, review snapshot, report artifacts | Numeric regressions and real measured Windows analysis |
| FS-E | Datasets and Models, Research Workbench Overview | `start_research_job` → `dataset_unlabeled`; `build_dataset_snapshot`; `start_training_job`; `infer_onnx_verify` | Verified wide feature Parquet and epoch NPY; independent fold audit; pseudonymized unlabeled export; training metadata, ONNX and SQLite registry | Unlabeled dataset guard, feature row order, split tampering, Windows extended path and three-model ONNX parity |
| FS-F | Settings, error/retry and cancellation | Job registry, archive guards, SQLite backup and hygiene | Rejected partial results, bounded diagnostics, protected sources | Cancel/kill, retries, corrupt data, Git guard |
| FS-R | Native launcher/installers | Release scripts and sidecar resolver | ZIP/NSIS, manifest/checksums | Relocated build smoke and clean host where available |

## Dataset invariants

- Long features must match the selected participant and recording. Each epoch/channel pair must be unique and complete across the featured channels. Rows are ordered by numerical epoch index before pairing with the tensor.
- Training requires binary labels, consistent labels per participant, matching tensor channel order, units and sampling rate, and matching predictor columns. Saved fold membership is resolved from dataset rows before fitting. Every row must appear exactly once in held-out results.
- The Workbench export includes only recordings included by QC review. Paths are relative, identifiers are export-local aliases, conditions and classifications are absent, and each source and derivative has SHA-256 provenance. The bundle contains sensitive EEG derivatives and stays in local research storage.
- ONNX metadata reports recorded preprocessing when shared across the dataset and includes all recorded preprocessing configurations for audit. Held-out scores are computed from out-of-fold predictions. ONNX parity is an implementation check.

## Desktop integration exercised

| Screen | Operational contract | Acceptance evidence |
| --- | --- | --- |
| Import and Overview | Read actual probe metadata, checksum and persisted recording state | EDF UI, BDF IPC, recursive discovery and archive staging regression |
| Signal Explorer | Read measured samples for the selected time and recording | Independent traced windows and native scrubber |
| Preprocessing | Persist QC, cleaning manifest and retained epochs | Native cleaning and worker clean ZIP readback |
| Feature Explorer | Inspect persisted feature metadata for the latest preprocessing run | Time-domain and Parquet panes on real EDF |
| Batch EEG | Validate selected sources, retain progress checkpoints and publish cohort artifacts | Real RAR, mixed run and checkpoint tests |
| Statistics & EDA | Calculate local descriptive and inference values using explicit observational units | Numerical suite and guarded native Workbench analysis |
| Research Workbench | Resolve timeline, QC decisions, analysis and local exports through the worker | Workbook, alignment, scoped correlation, evidence pack and unlabeled export |
| Datasets & Labels and Models | Build and verify subject-disjoint snapshots before fitting | Native synthetic snapshot, leakage-negative tests, three verified models |
| Results | Resolve stored model and run ONNX reference or mismatch check. Export registered result and inference outcome | Native reference, mismatch and abstention report; probability is null for abstentions |
| Settings | Read local SQLite and sidecar diagnostics | Native diagnostic IPC from relocated portable runtime |
