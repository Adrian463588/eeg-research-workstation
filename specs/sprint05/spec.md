# Sprint 05 Specification — EEG32 Statistical Analysis, Correlation & Exploratory Data Analysis

**Methodology**: Spec Kit + BMAD (`PRD_SPRINT_05_EEG32_STATISTICS_EDA.md`, `AGENTS.md`, `SECURITY.md`).  
**Primary Fixture**: `A1.rar` (`0000888.EDF` & `0000888.BDF` verified at `32` channels, `200 Hz`, `127,600` samples, `638.0 s`).

## 1. Requirements & Contracts (`S5-001` .. `S5-019`)

| ID | Functional Specification | Input Contract | Output Contract |
| --- | --- | --- | --- |
| `S5-001` | Generalized 1–N & 32ch EDF/BDF import + normalized montage inspection | `.edf/.EDF/.bdf/.BDF/.fif/.vhdr/.set/.csv/.xlsx`, optional `.rar` safe extract inside workspace `data/samples/` | Immutable SHA-256 raw copy, canonical FIF, exact N channels (`32` -> `Fp1-A1..T6-A2` + `Add_lead1..16`), parser warnings captured cleanly |
| `S5-002` `S5-003` | Descriptive EDA per raw/clean channel, time window & feature | `fif_path` or `parquet_path`, optional `[start_s, end_s]`, optional `bad_channels` & `condition` | Exact `n_valid`, `missing_count`, `missing_pct`, `mean`, `sd` (`ddof=1`), `var` (`ddof=1`), `min`, `max`, `median`, `q1`, `q3`, `iqr`, histogram bins, units |
| `S5-004` `S5-005` `S5-006` | All-to-all channel correlation matrix, heatmap & pair inspector | `fif_path`, `method: "pearson" | "spearman"`, `[start_s, end_s]`, optional `bad_channels` | Symmetric `N×N` matrix (`32×32`), `496` unique off-diagonal pairs (`N*(N-1)/2`), zero-variance `undefined` flags (never `0`), non-causal/autocorrelation caveat |
| `S5-007` | Persistent SQLite provenance & reproducible run manifest | `statistics_runs`, `statistics_inputs`, `statistics_descriptives`, `statistics_channel_pairs`, `statistics_tests`, `statistics_assumptions`, `statistics_artifacts` (`002_statistics_eda.sql`) | Reopenable saved statistical runs linked to `recording_id`, `raw_sha256`, library versions, and settings |
| `S5-008` `S5-009` `S5-010` `S5-011` `S5-012` `S5-013` `S5-014` | Hypothesis tests, ANOVA, assumptions & multiplicity correction | Explicitly mapped tidy records (`participant_id`, `group`/`condition`, numeric `value`, `design`: `one_sample | welch_t | paired_t | mann_whitney | wilcoxon | one_way_anova | welch_anova | rm_anova | mixed_lm`, optional `ref_mean`, `correction`: `fdr_bh | holm | bonferroni | none`, optional `bad_channels`/exploratory scan) | Structured test record with hypothesis, test name, `stat`, `df`, `p_raw`, `p_adjusted`, `effect_size` (Hedges' `g` / Cohen's `d` / `dz` / `eta2` / `partial_eta2` / rank-biserial), `ci_low`/`ci_high`, assumption diagnostics (`shapiro`, `levene`, `mauchly`/GG-epsilon, `effective_n`), post-hoc table, OR `NOT_ESTIMABLE` + reason |
| `S5-015` | Multi-format reproducible statistical report export | Persisted `statistics_run` payload (`overview`, `descriptives`, `correlation`, `tests`, `provenance`) | Valid offline CSV, multi-sheet Excel (`.xlsx` via `openpyxl`), searchable PDF, and standalone HTML report |
| `S5-016` | Non-blocking async job lifecycle + cancel | Rust `JobManager` + background Python worker (`stats-run` CLI commands) | Immediate `job_id`, `"job-progress"` events, OS child termination on `cancel_job` |
| `S5-017` `S5-018` | Numerical parity against SciPy/statsmodels & offline privacy | Synthetic analytical fixtures + independent `scipy.stats` / `statsmodels` checks | Exact numerical agreement within `<= 1e-6`, pseudoreplication guard (`10k` epochs on `4` subjects cannot inflate `n_participants`), no raw EEG upload |

## 2. Scientific Integrity Guardrails

1. **Zero Pseudoreplication**: Inferential hypothesis tests aggregate strictly to `unit_of_analysis = participant_id` (or explicit subject-condition pair) prior to testing. Passing raw EEG sample timepoints or overlapping epochs without aggregation MUST be rejected or aggregated cleanly per participant with effective `n_participants` displayed prominently.
2. **Missing Condition Metadata**: When an imported recording (such as `0000888.EDF`/`0000888.BDF`) has `0` annotations and single-participant provenance, the inferential tab displays `NOT_ESTIMABLE` with actionable explanation rather than synthesizing Baseline/Stressor labels.
3. **Correlation Caveat**: Sample-level channel pairs report descriptive Pearson `r` / Spearman `rho` coefficients (with block-subsampled permutation/effective-N note rather than naive `N=127,600` p-values) and an explicit warning that sensor-space correlation reflects volume conduction / common reference and does NOT prove causal brain connectivity.
