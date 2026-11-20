# Architectural Plan — Sprint 06 Batch Multi-Participant EEG (`004-batch-eeg`)

**Methodology**: Spec Kit + BMAD Architecture (`KISS`, `DRY`, `SOLID`, Clean Architecture, Offline-First DevSecOps).
**Feature Spec**: [`spec.md`](./spec.md) · **OpenSpec**: [`openspec/specs/11-batch-eeg.md`](../../openspec/specs/11-batch-eeg.md)

## 1. System Architecture & Module Boundaries

1. **Preflight Source Inventory & Security Sandbox (`python/eeg_worker/batch_sources.py`)**:
   - `BatchSources` accepts `1–500` distinct native recording files (`.edf`, `.bdf`, `.fif`), one directory, or one `.zip`/`.rar` archive.
   - `checked_member`, `local_path`, and `_linked` reject UNC shares (`\\`, `//`), symlinks, Windows reparse points (`0x400`), path traversal (`..`), reserved Windows device names, control characters, paths `> 220` chars, case-insensitive `NFC.casefold()` collisions, > `5000` members, compression ratios `> 1000x` (above `1 MiB`), encrypted/multi-volume RAR archives, per-member size `> 2 GiB`, and total expanded size `> 20 GiB`.
   - Companion EEG32 / BrainVision / EEGLAB sidecar extensions (`.eeg`, `.vmrk`, `.fdt`, `.dhf`, `.gtr`, `.ifo`) and nested archives (`.zip`, `.rar`) are inventoried without auto-execution or recursive auto-extraction.
   - `review()` groups equivalent `.EDF`/`.BDF` candidates by folder + normalized stem (`_CASE_FOLDERS`: `eeg32edfcase`, `eeg32bdfcase`, `eeg32casedata`), leaving multi-option pairs unselected (`selected = None`) until explicitly resolved by the researcher.

2. **Durable Batch Execution & Atomic Publication (`python/eeg_worker/batch.py`)**:
   - Acquires an exclusive `.lock` (`msvcrt.locking` on Windows, `fcntl.flock` on POSIX) in the user-chosen output folder (required to be outside any source folder).
   - Validates source inventory SHA-256 signature (`signature_of`), reviewed selections (`_reviewed`), optional CSV/XLSX condition + alignment mapping (`_labels`), and sufficient free disk space (`estimated + 128 MiB`).
   - Processes each recording in an isolated temporary sandbox under `TemporaryDirectory` using existing single-recording primitives (`import_recording(..., protocol_name="Unlabeled")`, `preprocess_recording(..., save_cleaned=True)`, `extract_features_to_parquet`, `compute_welch_psd`) before atomic rename to `participants/<participant_id>/<session_id>/`.
   - Enforces SHA-256 source immutability before and after processing, compares alternate EDF/BDF headers (`_compare_exports`), records per-recording status in `batch.sqlite3`, isolates individual failures (`FAILED` does not abort other participants), and verifies SHA-256 artifact checksums (`_checkpoint`) on `resume`.

3. **Cohort Aggregation & Inferential Guardrails (`python/eeg_worker/batch_analysis.py`, `preprocess.py`)**:
   - Aggregates participant-level means (`participant_channel_means.csv`, `cohort_eda.csv`, `cohort_channel_correlations.csv` with Pearson & Spearman `min_periods=3`) alongside epoch lineage (`cohort_features.parquet`, `cohort_features_long.parquet`, `raw_epoch_index.parquet`, `channel_schema.json` using `exact_channel_name_union` — no fabricated/interpolated channels).
   - Guards inferential tests (`_write_tests`): returns `BLOCKED` if verified labels are missing/incomplete for non-`one_sample_t` designs; applies Benjamini-Hochberg FDR (`fdr_bh`) across tested channels via `statsmodels`.
   - Guards cross-participant waveform correlation (`_cross_participant`): returns `BLOCKED` unless explicit `alignment_group` and sample-aligned `alignment_offset_s` are verified and matching sampling rates + `>= 3` common retained samples exist.
   - Keeps `supervised_ml` at `BLOCKED` without verified labels or `READY_FOR_REVIEW` with verified labels. Folder names and notes are recorded independently of experimental conditions.

4. **Desktop Control Plane & UI (`crates/core/`, `apps/desktop/src-tauri/`, `apps/desktop/src/`)**:
   - [`cli.py`](../../python/eeg_worker/cli.py) exposes `batch-scan` and `batch-run` JSON subcommands; [`pyproject.toml`](../../python/eeg_worker/pyproject.toml) pins `"rarfile==4.2"` synced in [`uv.lock`](../../python/eeg_worker/uv.lock).
   - [`lib.rs`](../../apps/desktop/src-tauri/src/lib.rs) adds `pick_batch_paths`, `scan_batch_sources`, `start_batch_job` (cancellable background runner, `14_400s` timeout), and `open_batch_result` (verifies `batch_manifest.json` before opening explorer/browser).
   - [`sidecar.rs`](../../crates/core/src/sidecar.rs) prioritizes bundled `.venv` over ancestor workspace `.venv` over fallback `resources/python`, fixing packaged-vs-workspace test resolution cleanly.
   - [`BatchScreen.tsx`](../../apps/desktop/src/screens/BatchScreen.tsx), [`App.tsx`](../../apps/desktop/src/App.tsx), [`fixtures.ts`](../../apps/desktop/src/data/fixtures.ts), [`eeg.ts`](../../apps/desktop/src/types/eeg.ts), [`WorkstationPrimitives.tsx`](../../apps/desktop/src/components/WorkstationPrimitives.tsx), and [`EEG-Research-Workstation.figcraft`](../../design/EEG-Research-Workstation.figcraft) expose `Batch EEG` navigation while preserving active job progress across screen switches and requiring explicit approval before running.

## 2. Threat Model & DevSecOps Mitigations

| Risk | Mitigation | Verification |
| --- | --- | --- |
| Zip/RAR traversal, symlinks, bombs, case collisions | `checked_member`, `_linked`, `_archive` caps (`5000` members, `1000x` ratio, `2 GiB`/`20 GiB`), byte-count enforcement in `materialize` | [`test_batch_eeg.py`](../../tests/test_batch_eeg.py) |
| Duplicate participant inflation from EDF+BDF pairs | Ambiguous stems default to `selected=None`; UI & `_reviewed` require explicit choice; runtime SHA-256 deduplication | `test_archive_scan_groups_alternates_and_ignores_nested` + Vitest |
| Label fabrication / cross-subject pseudoreplication | Folder names excluded from labels; participant-level aggregation before tests; `_write_tests` & `_cross_participant` return `BLOCKED` | `test_batch_fault_isolation_and_blocked_statistics` |
| Mid-batch crash corrupting published outputs | Per-recording temp sandbox + `os.replace` manifests + SQLite checkpoints + SHA-256 `_checkpoint` audit | `test_batch_continuous_epochs_features_and_resume` |
| Raw EEG / credential leak to Git | `.gitignore` excludes `*.rar`, `*.edf`, `*.bdf`, `*.fif`, `data/`, `batch-*/`, `target/`; CI workflow scans tracked paths and secret patterns | `.github/workflows/devsecops.yml` |
