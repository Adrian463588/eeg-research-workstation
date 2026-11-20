# Sprint 05 Verification Report — EEG32 Data Integration, Correlation, Statistical Testing & EDA

**Project**: EEG Research Workstation (Windows Offline Desktop App)  
**Scope**: `PRD_SPRINT_05_EEG32_STATISTICS_EDA.md` (`S5-001`..`S5-019`) · `AGENTS.md` · `SECURITY.md`  
**Methodology**: Spec-Driven Development (Spec Kit `specs/sprint05/` + OpenSpec `09-sprint05-statistics-eda.md` + FigCraft-first UI design) & RED -> GREEN -> KEEP TDD

---

## 1. Status Matrix (`PASS / FAIL / BLOCKED / NOT RUN`)

| Area | Status | Evidence & Exact Observation |
| --- | --- | --- |
| `A1.rar` Archive & EEG32 Fixture Inspection | **PASS** | `A1.rar` (`8,454,609` B, SHA-256 `531DF202...9F37517`), `UnRAR 6.23 x64` test `All OK`. Extracted cleanly into `.gitignore`d `data/samples/A1_extracted/`. Verified both `0000888.EDF` (`8,174,848` B) & `0000888.BDF` (`12,258,048` B): `32` `eeg` channels (`Fp1-A1..T6-A2` + `Add_lead1..16`), `200.0 Hz`, `127,600` samples (`638.0 s`), `0` NaN/Inf/flatline, `0` annotations, EDF/BDF `r = 0.999982–0.999985`. |
| Git Hygiene & DevSecOps Privacy | **PASS** | `.gitignore` blocks `/A1/`, `*.rar`, `*.EDF`, `*.BDF`, `/data/`, `/docs/sprint05/evidence/`. `git status --short` confirms zero EEG recordings or secrets tracked; nothing pushed to remote. |
| Python Scientific Computing (`ruff` + `pytest`) | **PASS** | `ruff check python tests` (`All checks passed!`) & `pytest tests -v` (`30 passed, 0 failed` in `35.52s`), including all 5 Sprint 05 suites in `tests/test_sprint05_statistics.py` matching independent SciPy/statsmodels values (`< 1e-5` / `< 1e-12`). |
| Rust Core & SQLite Migration `002_statistics_eda.sql` | **PASS** | `cargo test --workspace` passed `12/12` integration tests (`2` `backend_pipeline_e2e`, `5` `core_contracts`, `3` `sprint04_jobs_and_db`, `2` `sprint05_stats_db` verifying all 7 `statistics_*` tables and real sidecar CLI execution). |
| Frontend UI (`Statistics & EDA`) & Async IPC | **PASS** | FigCraft screen `10 / Statistics & EDA` designed and exported (`design/exports/10-statistics-eda.png`). `tsc --noEmit` exit `0`, `vitest run --run` (`7 passed, 0 failed` in `4.74s`), `vite build` clean (`347.93 kB`). |
| E2E Pipeline on Real `0000888.EDF` & `0000888.BDF` | **PASS** | Immutability verified (`edf_immutable=true`, `bdf_immutable=true`); 32ch `preprocess_recording` -> `[637, 32, 400]` (`100.0%` retention); `extract_features_to_parquet` -> `20,384` rows (`faa_status="computed"` via linked-ear `F3-A1`/`F4-A2` normalization); `compute_channel_eda` (`32` ch); Pearson & Spearman `32x32` (`496` pairs); unlabeled single-file guard returned `NOT_ESTIMABLE`; 6-subject `rm_anova` returned `ESTIMATED` (`F=433.23`, `p=1.93e-10`, `partial_eta_squared=0.98859`); 4 exports (`CSV` `18,954` B, `XLSX` `30,258` B, `PDF` `2,352` B, `HTML` `6,642` B) created cleanly. |
| Release Binary & Windows NSIS Installer | **PASS** | `powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1` built `target/release/eeg-research-workstation.exe` & `target/release/bundle/nsis/EEG Research Workstation_0.1.0_x64-setup.exe` (`2.93 MiB`). Launch test (`Start-Process`) verified `PID=22400 ALIVE=True RESPONDING=True MEMORY_MB=44.84` without `Not Responding`. |
| Clean Windows 11 VM Installer Execution | **NOT RUN** | NSIS installer produced (`2.93 MiB`), not executed inside a fresh isolated Windows 11 VM in this session. |
| Live Physical EEG Device Acquisition (`FR-10` / P2) | **DEFERRED** | Kept intentionally gated behind explicit `P2` hardware opt-in per `AGENTS.md`. |

---

## 2. Requirements Traceability (`S5-001` .. `S5-019`)

| Req ID | Deliverable / Module | Verification Test / Check |
| --- | --- | --- |
| `S5-001` | `importer.py` (warning capture), `features.py` (`resolve_electrode_name`), `viewer.py`, `lib.rs` (`extract_a1_rar`), `ImportOverviewScreens.tsx` | `test_real_a1_edf_and_bdf_32ch_import_and_channel_normalization` |
| `S5-002` `S5-003` | `python/eeg_worker/eda_corr.py` (`compute_channel_eda`), `StatisticsEdaScreen.tsx` (`Descriptive EDA` + SVG histogram & Q1/Median/Q3) | `test_eda_descriptive_stats_parity_with_missing_and_windowing` |
| `S5-004` `S5-005` `S5-006` | `eda_corr.py` (`compute_channel_correlation`: 32x32, `496` pairs, zero-variance `None` flag, non-causal caveat), `StatisticsEdaScreen.tsx` (`Correlation Matrix` + Pair Inspector) | `test_32ch_pearson_and_spearman_and_zero_variance_flag`, `app.test.tsx` |
| `S5-007` | `crates/core/migrations/002_statistics_eda.sql` + `crates/core/src/storage.rs` (`save_statistics_run`, `load_statistics_run`, `list_statistics_runs`, `record_statistics_artifact`) | `sqlite_migration_002_creates_statistics_tables_and_persists_full_run_bundle` |
| `S5-008`..`S5-014` | `python/eeg_worker/statistics.py` (`one_sample_t`, `welch_t`, `paired_t`, `mann_whitney`, `wilcoxon`, `one_way_anova`, `welch_anova`, `rm_anova`, `mixed_lm`, Tukey HSD, `fdr_bh`/`holm`/`bonferroni`, pseudoreplication guard, `NOT_ESTIMABLE`) | `test_inferential_tests_anova_multiplicity_and_pseudoreplication_guard` |
| `S5-015` | `python/eeg_worker/reports_stats.py` (`export_statistics_bundle` CSV/XLSX/PDF/HTML), `lib.rs` (`export_statistics_report`) | `test_statistical_reports_export_csv_xlsx_pdf_html`, E2E A1 bundle |
| `S5-016`..`S5-019` | `apps/desktop/src-tauri/src/lib.rs` (`start_eda_correlation_job`, `start_statistical_test_job`), `StatisticsEdaScreen.tsx`, `RESEARCH_DISCLAIMER` banner | `sidecar_cli_computes_real_32ch_eda_and_correlation_when_fixture_exists`, `app.test.tsx`, release `.exe` launch check |

---

## 3. Acceptance Checklist (Sprint 05)

- [x] `A1.rar` checksum, integrity (`UnRAR`), EDF & BDF compatibility report verified di local audit `docs/sprint05/a1-eeg32-audit.md` (dikecualikan dari Git demi privasi metadata).
- [x] Channel count normalized for both `1..N` and real `32`-channel EEG32 montages (`Fp1-A1..T6-A2` + `Add_lead1..16`), without renaming or falsifying channel headers.
- [x] Exploratory Data Analysis (`EDA` = Exploratory Data Analysis, explicitly distinct from Electrodermal Activity) computes real per-channel metrics (`mean`, `sd` ddof=1, `variance`, `min`, `max`, `median`, `q1`, `q3`, `iqr`, `missing_count`, histogram bins).
- [x] `32x32` (`496` unique pairs) Pearson & Spearman correlation heatmaps compute cleanly on real signals, mark flatline/zero-variance pairs safely (`undefined_zero_variance`), and display non-causal volume-conduction caveats.
- [x] Participant-level inferential suite (`t`-tests, non-parametric tests, 1-way / Welch / Repeated-Measures ANOVA, Mixed LM, Tukey HSD, FDR-BH / Holm / Bonferroni) matches SciPy/statsmodels and rejects pseudoreplication / missing-label inference (`NOT_ESTIMABLE` on single unlabeled `0000888`).
- [x] SQLite migration `002_statistics_eda.sql` + Rust async background Tauri commands wired to React `06 Statistics & EDA` view cleanly with `Cancel Job`.
- [x] CSV, multi-sheet XLSX, PDF, and HTML reports generated and verified on disk.
- [x] Python (`30/30`), Rust (`12/12`), TypeScript (`0` errors), Vitest (`7/7`), Vite production bundle, and Windows release `.exe` + NSIS installer built and verified responsive after the final code edit.
- [ ] Clean Windows 11 VM NSIS installer run (`NOT RUN`) & live physical EEG hardware capture (`DEFERRED`).

## Regression verification for the reported Windows workflow

| Check | Status | Evidence |
| --- | --- | --- |
| `A1` folder import and Overview | PASS | Selected both EDF and BDF in the Tauri UI. Both opened with 32 channels, 200 Hz, and 638 s. SHA-256 for the original EDF, BDF, and archive still matches the source audit. |
| Signal Explorer scrubber | PASS | Drag-equivalent input changed the displayed EDF window from 0–10 s to 449–459 s. The SVG traces changed with the window. |
| Time Domain and Parquet | PASS | EDF preprocessing retained 637 epochs of 32 channels × 400 samples. Reopened the exported 20,384 × 34 feature table. Mean, SD, variance, RMS, min, and max for the first epoch/channel agreed with NumPy within the test tolerances. |
| Research LOSO from `A1` | BLOCKED | The files represent one case. The research cohort has insufficient distinct labeled participants for subject-disjoint binary training. |
| Synthetic LOSO, Models, and Results | PASS | Six synthetic participants produced six folds with zero shared participants and zero shared sessions. CPU ONNX max absolute differences were `5.96e-8` (RBF-SVM) and `1.67e-6` (EEGNet). Reference-sample prediction, channel mismatch ABSTAIN, snapshot and model reopening, and legacy ONNX manifest recovery passed. |
| Research report export | PASS | The Results screen produced CSV, Parquet, and PDF for the synthetic benchmark. PdfCraft rendered and extracted the provenance hash, cohort, CV method, metrics, and prediction from the PDF. |
| Project checks | PASS | `pytest tests` 34 passed, Ruff clean, `cargo test --workspace --offline` 12 passed, Vitest 7 passed, and Vite/Windows release build passed. |
| Fresh NSIS installation | NOT RUN | The verified executable was built under `target/verified-build/release` to keep the open executable in `target/release` available. The build uses the local workspace Python sidecar. |

## Ruang A recording verification

| Check | Status | Evidence |
| --- | --- | --- |
| Folder discovery | PASS | The Windows UI found 17 EDF and 16 BDF files three directories below the supplied root. The scanner now searches nested folders. |
| Source compatibility | PASS with one rejected export | MNE read 32 of 33 EEG files. Every readable file had 32 channels at 200 Hz and a duration of 132–876 s. One EDF contained only 256 bytes against 8,448 declared header bytes. Its matching BDF was used. One other EDF/BDF pair differed in duration (664 s vs 214 s). |
| Processing | PASS | Processed one usable file per recording code (16 EDF and one BDF). The first EDF ran the desktop's default Auto-Cleaning workflow. The remaining recordings ran via Tauri IPC with ICA disabled. All 17 passed pipeline QC and produced 10,772 retained epochs and 344,704 Parquet rows. Mean, SD, variance, RMS, minimum, and maximum for the first epoch/channel of every export matched NumPy. |
| UI and source integrity | PASS | The scrubber changed the waveform to the 120–130 s window. Time-Domain and Parquet Schema showed actual data. A representative recording produced a 32×32 Pearson heatmap with 496 channel pairs. All 33 source EEG SHA-256 values matched before and after processing. |
| Real-data LOSO and Models | BLOCKED | There is no verified participant/class mapping or PSS data. The backend rejected the snapshot with zero labeled participants. |
| Ruang B | NOT RUN | Reserved for user manual testing. |

The local QA workspace is `data/qa-ruang-a/` with the per-case summary in `ringkasan-uji.csv` and a separate BDF imported for format comparison. The full Python suite passed 35 tests. Ruff and `git diff --check` passed.
