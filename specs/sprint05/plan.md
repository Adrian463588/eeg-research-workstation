# Sprint 05 Implementation Plan (`Statistics & EDA` + EEG32)

**Methodology**: Spec Kit + BMAD Architecture (`KISS`, `DRY`, `SOLID`, Clean Architecture).

## 1. Python Scientific Modules (`python/eeg_worker/`)

1. **EEG32 Importer & Montage Normalization (`importer.py`, `viewer.py`, `features.py`)**:
   - Parse `.edf`/`.EDF`/`.bdf`/`.BDF` safely capturing MNE `RuntimeWarning`s inside `"warnings"` metadata field instead of failing or hiding truncated-record header repairs.
   - Normalize channel-name matching (`strip_reference("F3-A1") -> "F3"`) for frontal pair checks (`F3`/`F4`, `Fp1`/`Fp2`) while preserving full verbatim electrode display labels (`F3-A1`, `Add_lead1..Add_lead16`).
2. **EDA & Correlation Module (`python/eeg_worker/eda_corr.py`)**:
   - `compute_channel_eda(fif_path, start_s=None, end_s=None, feature_parquet=None, bad_channels=None, bins=20)`:
     - Computes per-channel (`[channels, samples]` read via MNE mmap slice in `µV`) descriptive stats (`n_valid`, `missing_count`, `missing_pct`, `mean`, `sd` with `ddof=1`, `var` with `ddof=1`, `min`, `max`, `median`, `q1`, `q3`, `iqr`, `ci95_low`, `ci95_high`, `histogram_counts`, `histogram_edges`, boxplot stats).
     - When `feature_parquet` is supplied, also computes feature-level & condition-level descriptive tables (grouping by explicit `protocol_stage` / condition without fabricating labels).
   - `compute_channel_correlation(fif_path, method="pearson", start_s=None, end_s=None, bad_channels=None, correction="fdr_bh")`:
     - Computes full `N×N` matrix (`32×32` -> `496` unique upper-triangle pairs).
     - Handles constant / flat / all-NaN channels gracefully: marks pair `status = "undefined_zero_variance"` and stores `null` (`None`) instead of `NaN` or `0.0`.
     - Reports block-averaged effective sample correlation note (`n_raw_samples` vs autocorrelation-aware warning) cleanly.
3. **Statistical Hypothesis Testing & ANOVA (`python/eeg_worker/statistics.py`)**:
   - Supports: `one_sample_t`, `welch_t`, `paired_t`, `mann_whitney`, `wilcoxon`, `one_way_anova`, `welch_anova`, `rm_anova` (`statsmodels.stats.anova.AnovaRM`), and explicit `mixed_lm` (`statsmodels.formula.api.mixedlm`) + multiple-testing correction (`statsmodels.stats.multitest.multipletests` for `fdr_bh`, `holm`, `bonferroni`) + post-hoc pairwise comparisons (`Tukey HSD` / pairwise `t` with multiplicity adjustment).
   - Enforces strict participant-level aggregation (`participant_id` x `condition`) so `10,000` overlapping epochs from `4` subjects never act as `n=10,000` degrees of freedom (`effective_n = 4`).
   - Returns `status = "NOT_ESTIMABLE"` cleanly with explicit `reason` on insufficient n (`< 2` per group or `< 3` paired differences), missing condition labels, singular covariance, zero variance across all groups, or imbalanced repeated-measures cells.
4. **Statistical Report Exporter (`python/eeg_worker/reports_stats.py`)**:
   - Generates CSV, multi-sheet Excel (`.xlsx` via `openpyxl` with `Overview_Provenance`, `Descriptive_EDA`, `Correlation_Pairs`, `Hypothesis_Tests`, `Assumptions` tabs), searchable PDF (`1.4`), and standalone clean offline HTML report embedding caveats and `SHA-256` provenance.

## 2. Database & Rust Control Plane (`crates/core/`, `apps/desktop/src-tauri/`)

1. **Versioned Migration (`crates/core/migrations/002_statistics_eda.sql`)**:
   - Adds the 7 Sprint 05 tables cleanly (`statistics_runs`, `statistics_inputs`, `statistics_channel_pairs`, `statistics_descriptives`, `statistics_tests`, `statistics_assumptions`, `statistics_artifacts`) executed in `ResearchDb::open`.
   - Exposes Rust storage helpers (`save_statistics_run`, `list_statistics_runs`, `load_statistics_run`, `register_statistics_artifact`) with full roundtrip persistence.
2. **Async Tauri Commands (`apps/desktop/src-tauri/src/lib.rs`)**:
   - `start_eda_correlation_job(fif_path, feature_parquet, recording_id, config_json)` -> async background job returning `JobAccepted` + emitting `"job-progress"`.
   - `start_statistical_test_job(recording_id, study_records_json, config_json)` -> async background job running hypothesis/ANOVA tests + persisting SQLite `statistics_*` rows.
   - `list_statistics_runs()` / `load_statistics_run(run_id)`.
   - `export_statistics_report(run_id, output_dir?)` -> writes CSV + `.xlsx` + `.pdf` + `.html` and registers in `statistics_artifacts`.
   - `extract_rar_edf_bdf(rar_path)` (optional safe extraction helper using UnRAR into `data/samples/` preventing path traversal) -> cleanly supports selecting `A1.rar` or individual `.EDF`/`.BDF` files natively!

## 3. UI/UX (`FigCraft` -> `React + Tailwind`)

- Design `10 Statistics & EDA` screen in `design/EEG-Research-Workstation.figcraft` first, export PNG (`design/exports/10-statistics-eda.png`), visually inspect.
- Add `06 Statistics & EDA` navigation route in [`fixtures.ts`](../../apps/desktop/src/data/fixtures.ts) and [`App.tsx`](../../apps/desktop/src/App.tsx) preserving the exact obsidian/crimson layout (`#0B0C0F` / `#17191E` / `#E5484D`) with 5 clean subtabs: `Overview`, `Descriptive EDA`, `Correlation Matrix`, `Statistical Tests`, and `Export & Report`.
