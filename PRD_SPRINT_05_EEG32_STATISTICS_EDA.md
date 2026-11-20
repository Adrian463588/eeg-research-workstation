# PRD — Sprint 05: EEG32 Statistical Analysis & Exploratory Data Analysis

**Product:** EEG Research Workstation · **Date:** 20 November 2026 · **Status:** Draft awaiting scientific validation  
**Methodology:** Spec-Driven Development (Spec Kit-style / BMAD-compatible) · **Mode:** Windows 11, offline only  
**Dependencies:** Sprint 04 import/preprocessing/feature extraction must be functional and verified; see `AGENTS.md`, `SECURITY.md`, `PRD.md`, `architecture.md`, `design.md`, `PRD_SPRINT_04_BACKEND_INTEGRATION.md` where available.

## 1. Background and intended use

Extend the EEG workstation with scientifically transparent **32-channel EEG statistical workflows** for psychologists, psychophysiology researchers and EEG research assistants. Following import, source verification and preprocessing, users should inspect descriptive statistics (mean, standard deviation, minimum, maximum), all-to-all channel associations, comparison-of-means tests and ANOVA for research cohorts or repeated conditions, then export exact tables and reproducible reports.

**EEG32 assumption:** 32 EEG channels, not a specific confirmed hardware/vendor or file format. The app must detect actual channels and accept 1–N channels; do not invent missing Fp1→last electrodes. EDA means **Exploratory Data Analysis** in this sprint, not electrodermal activity. If future input includes skin-conductance EDA, treat that as a separate biosignal module.

Scientific boundary: EEG channel correlation is *statistical association*, not direct neural connectivity/causality, diagnosis or indication of brain pathology. Clinical interpretation requires expert validation. This remains research-only/non-diagnostic software.

## 2. Sprint outcomes / acceptance

1. Load a verified EEG recording (EDF/EDF+, BDF, BrainVision, EEGLAB, FIF or mapped CSV/XLSX) and show available channels, montage, units, sampling rate, bad channel flags and preprocessing lineage.
2. Build a full pairwise channel correlation matrix for valid EEG channels, with numeric and visual outputs, windows, methods, missing-data policies and warnings.
3. Compute EDA descriptive tables for every channel and selected feature, at recording/session/window/condition level, including mean, sample SD, min, max, median, Q1/Q3, n and missing counts.
4. Offer valid **one-sample, independent, paired and repeated-measures** comparisons according to an explicit experiment design and user-selected unit of analysis—not automatically by raw samples.
5. Offer one-way and repeated-measures ANOVA; optional mixed-effects only after model specification is defined, not as an automatic magic alternative.
6. Export results (CSV, XLSX, PDF/HTML) with method, effect sizes, corrections, provenance, selected subjects, preprocessing config and limitations.
7. Tests ensure numeric parity with independently computed reference results, realistic negative cases and no UI freeze or dummy p-values.

## 3. Users and workflows

| Persona | Primary objective | Expected flow |
| --- | --- | --- |
| Psychology scientist | Compare EEG features between baseline, stress-task and recovery | Select experiment → participant IDs → feature/regions → paired/repeated test → interpretation notes → report |
| EEG technician | Inspect channel-level behavior and bad electrodes | Import → QC → channel statistics → matrix → bad-channel review |
| Biostatistician | Reproduce inferential results | Set unit and hypothesis → assumptions → test → multiplicity adjustment → export method table |
| Clinical research supervisor | Review findings and provenance | Open saved analysis → inspect reproducibility/audit → export anonymized report |

## 4. Analysis input contract

- `recordings`: participant ID (pseudonym), session, condition, sample rate, channel list, units, recording intervals, reference/montage, events, QC and processing run ID.
- `epochs`: `[n_epochs, n_channels, n_samples]` with start/end timestamp and reject flags.
- `feature_table`: tidy rows `[participant_id, session_id, condition, epoch_id, channel, feature_name, value, unit, window_start_s, window_end_s, processing_hash]`.
- `channel_pair_table`: `[recording_id, condition, channel_a, channel_b, method, window_id, coefficient, p_value?, n_samples, qc_flags]`.
- Support ordered channel name normalization case-insensitively while preserving display name and actual montage; warn if expected Fp1/Fp2/F3/F4 absent. A 32-channel set has `32×31/2 = 496` unique pairs and a 32×32 display matrix.
- Reject attempts to compute statistics without defined signal units, proper time alignment, sufficient clean observations, group labels or independent observational units.

## 5. Functional requirements

| ID | Priority | Requirement | Verifiable acceptance |
| --- | --- | --- | --- |
| S5-001 | P0 | EEG32 channel discovery and data integrity | Actual channel count/names, reference, unit, Fs, bad channels visible; works for 8, 16, 32 and noncanonical layouts |
| S5-002 | P0 | EDA summary per raw channel | n, missing%, mean, sample SD (ddof=1), min, max, median, Q1, Q3 and units correct on known fixtures |
| S5-003 | P0 | EDA summary per time window/feature | Window and channel selectors; exports retain timestamps and QC exclusions |
| S5-004 | P0 | Pearson channel-pair correlation | Matrix symmetric, diagonal 1 where variance nonzero, coefficients match SciPy within tolerance; invalid zero-variance cells flagged |
| S5-005 | P0 | Spearman correlation | Rank-based output and correct handling of ties, missing data and insufficient observations |
| S5-006 | P0 | Heatmap + pair inspector | Full 32×32 searchable heatmap, selectable Fp1–Fp2 etc, colorblind-readable diverging scale [-1,+1], matrix/table export |
| S5-007 | P0 | Analysis scope and preprocessing provenance | Choose full recording/window/condition, artifact exclusion, common reference; persist all selections, hashes, library versions |
| S5-008 | P0 | Mean test selector | One-sample t, Welch independent t, paired t only when design is suitable; optional Mann–Whitney/Wilcoxon if explicitly selected and assumptions assessed |
| S5-009 | P0 | One-way between-group ANOVA | Compare participant-level feature values across 3+ independent groups; report F, df, p, effect size and post-hoc when appropriate |
| S5-010 | P0 | Within-subject repeated-measures ANOVA | Support same participants measured across conditions, valid balanced cases; missingness restrictions displayed, not silently imputed |
| S5-011 | P1 | Mixed-effects / robust alternatives | Explicit model with participant random effect for longitudinal/unbalanced cases after validated specification; no silent fallback |
| S5-012 | P0 | Statistical assumptions & validity warnings | Independent unit, pairing, sample size, normality of residual/differences, heteroskedasticity, sphericity when relevant; applicable assumptions documented |
| S5-013 | P0 | Multiple testing correction | FDR Benjamini–Hochberg and/or Holm for correlation pairs/channels/features; show raw and adjusted p + correction family |
| S5-014 | P0 | Effect sizes and uncertainty | Mean difference with CI, Cohen's d/dz as appropriate, η²/partial η² for ANOVA where valid; do not reduce interpretation to p<0.05 |
| S5-015 | P0 | Results and exports | CSV/XLSX + PDF/HTML with table, plots, data scope, exclusions, settings, algorithm version, reproducible run ID |
| S5-016 | P0 | Background processing and cancellation | Tauri UI responsive while processing 32 channels; real progress, cancel/timeout/recovery, no fake output on failure |
| S5-017 | P0 | Tests against trusted reference values | Synthetic datasets and independent SciPy/statsmodels calculations; equality thresholds, edge cases, reproducibility seed |
| S5-018 | P0 | Privacy/offline governance | Pseudonymized outputs, role-appropriate access, no network upload, no raw-identifiable data in logs |
| S5-019 | P1 | Adjacent-channel/region comparison | Optional montage-based left/right frontal and region summaries only after actual montage and analyst-selected definitions |

## 6. Statistical analysis rules

### 6.1 Correlation of all EEG channels

Default **Pearson r** for synchronized continuous channel time series; **Spearman ρ** as a rank-based alternative. Show channel matrix by selected data range/condition plus sample count and validity flags. Compute window-level matrices when requested, but do not treat adjacent overlapping windows or successive autocorrelated samples as independent evidence for naive p-values. For sample-level association significance, either use an appropriate autocorrelation-aware/blocked resampling method approved in the analysis plan or report **descriptive coefficients only**. Preprocessing, re-referencing and volume conduction can induce correlations; explicit warning: high sensor-space r is not causal neural connectivity. Advanced phase-lag measures are separate P1 proposals.

For 32 valid channels there are 496 unique off-diagonal pairs. If performing inferential tests on those pairs, define multiplicity family and correct p-values; list pair exclusions for flat, contaminated, disjoint, or unaligned channels.

### 6.2 Descriptive EDA

Three tabs: `Signals`, `Features`, `Conditions`. Per signal/feature show: participant count or sample count **with proper unit label**, mean, sample SD, minimum, maximum, median, IQR, valid n, missing n/%, and confidence interval when interpretable. Plot histogram/density, box/violin (adequate n), individual paired dots and summary tables. Mean raw EEG amplitude is not interchangeable with RMS or band power; labels and units must explicitly distinguish them.

### 6.3 Mean tests and uji beda

| Design/question | Default candidate | Unit of analysis |
| --- | --- | --- |
| One condition vs prespecified reference | One-sample t | Participant/session aggregate |
| Two distinct participant groups | Welch independent t | One independent participant aggregate per group |
| Same participant baseline vs task | Paired t | Per-participant difference |
| Two paired nonparametric condition distributions | Wilcoxon signed-rank if justified | Per-participant paired values |
| Multiple independent groups | Welch/ordinary one-way ANOVA depending assumptions; report chosen variant | Independent participant aggregates |
| Same people in 3+ conditions | Repeated-measures ANOVA or prespecified mixed-effects alternative | Subject-condition aggregates |

No automatic t-test of Fp1 raw samples vs Fp2 raw samples as if thousands of EEG time points were independent people. If comparing channels within participants, formulate a **within-subject factor** or explicitly descriptive analysis. Predefine hypothesis and feature of interest; optional exploratory scans must be labeled exploratory.

### 6.4 ANOVA and post hoc

- Between-subject one-way: report factor levels, per-group participant n, homogeneity/normality diagnostics, F/df/p, effect size, adjusted pairwise contrasts when permitted.
- Within-subject repeated-measures: participant ID mandatory; report sphericity diagnostics and correction where supported, or use appropriately specified mixed-effects model; do not assert statsmodels `AnovaRM` handles every unbalanced/between-subject configuration.
- Multiple features/channels/condition contrasts require family-level multiplicity accounting and a disclosed exploratory/confirmatory distinction.
- If too few participants, singular model, invalid group mapping or incomplete repeated measures, return `NOT_ESTIMABLE` plus reason—not fabricated p-values.

## 7. Design: black/red clinical card UI

Extend the existing ArtCraft **FigCraft CLI/MCP** design, not Figma. Do not rework navigation or create AI-slop cards. New navigation entry: `Statistics & EDA` after `Feature Explorer` (or as subtab if current architecture supports it). Reuse `#0B0C0F` canvas, `#17191E` surface and restrained `#E5484D` accent.

### Proposed screens

1. **Statistics Overview:** dataset/session selection, channels and available conditions; four compact cards: subjects, channels, valid epochs, QC exclusions. Show data provenance and unit.
2. **Descriptive EDA:** sortable table per channel and feature, histogram/boxplot by condition, export, missing-data warning.
3. **Correlation Explorer:** centered 32×32 heatmap, right-side pair inspector with scatter/time overlay, Pearson/Spearman selector and selected time range; quick filter `Fp1–Fp2` etc.
4. **Statistical Tests:** plain-language experiment design wizard (independent/paired/repeated), feature/factor/unit selector, assumptions, run action.
5. **Results & Report:** test summary, effect sizes, confidence intervals, corrected p, participant n, reasoned limitations, downloadable report.

Usability: no results until a real analysis completes; empty/error states; explicit progress/cancel; keyboard focus; no decorative labels/animations; never use red to imply 'brain abnormality'. Design files must be rendered and reviewed via FigCraft before React changes.

## 8. Technical design and persistence

- React/Tauri page ↔ Rust typed commands ↔ async Python worker (`scipy.stats`, `statsmodels`, NumPy/pandas, MNE) ↔ persisted SQLite analysis runs and Parquet/CSV results.
- IPC messages contain run ID/config/manifest paths, not full sample arrays. Use memory-mapped data or files for large tensors. CPU background worker keeps Windows UI responsive.
- Tables to add via versioned, reversible migration: `statistics_runs`, `statistics_inputs`, `statistics_channel_pairs`, `statistics_descriptives`, `statistics_tests`, `statistics_assumptions`, `statistics_artifacts`.
- Manifest fields: `run_id`, `source_recording_sha256`, `processing_hash`, `participant_scope`, `condition_levels`, `unit_of_analysis`, `feature_name`, `channel_set`, `method`, `alpha`, `correction`, `library_versions`, `seed`, `timestamp`, `result_status`.
- One analysis job is idempotent for a given manifest and data fingerprint. Preserve raw data and previous runs; never overwrite or mutate clinical source files.

## 9. Test cases / user acceptance

| TC | Scenario | Expected |
| --- | --- | --- |
| TC-S5-001 | Import 32 channels, 256Hz, valid montage | 32 detected, 496 unique pairs, sample mapping correct |
| TC-S5-002 | Same signal in two channels | Pearson r≈1, symmetric matrix, diagonal correct |
| TC-S5-003 | One flat channel | Correlation undefined with clear flag; no NaN rendered as 0 |
| TC-S5-004 | Paired baseline/task with known differences | Paired t result, n subjects, CI and effect size match reference |
| TC-S5-005 | 3 independent groups synthetic known distributions | ANOVA F/df/p match trusted calculation |
| TC-S5-006 | Same participants in 3 conditions | Repeated-measures correctly models within-person factor |
| TC-S5-007 | 10k epochs from only 4 subjects | No artificial inflated participant n; warn about low effective n |
| TC-S5-008 | Multiple pair tests on 32ch | Correction applied to correct family, raw/adjusted p visible |
| TC-S5-009 | Missing columns/units/condition labels | Action blocked with actionable explanation; no crash |
| TC-S5-010 | Run/cancel/reopen offline Windows | UI responsive, cancelled result not presented as complete |
| TC-S5-011 | Export and reimport result report | All provenance/config and numeric values retained |
| TC-S5-012 | Display EEG and EDA terminology | Exploratory EDA not confused with electrodermal sensor |

## 10. Sprint execution: Spec Kit-style

**Stage 0** — Inventory: read repository, `AGENTS.md` and `SECURITY.md`; audit actual format, feature tables and current stability. Do not assume Sprint 04 passed.

**Stage 1** — Specify: create `specs/sprint05/{spec,plan,tasks,tests}.md`, align FR IDs and hypothesis/unit/correction choice; review with subject-matter expert before inferential claims.

**Stage 2** — FigCraft-first: create/edit native design with statistics tabs, interactions and all loading/empty/invalid states. Review screenshots at 1280×720 and 1440×900.

**Stage 3** — Build: first descriptive statistics, then correlation; then design-driven statistical tests/ANOVA; persist and export. Integrate Rust jobs and Python worker with cancellation and audited provenance.

**Stage 4** — Verify: unit/integration/e2e, SciPy/statsmodels parity, autocorrelation and pseudoreplication warnings, 32-channel benchmark, Windows offline packaging.

**Stage 5** — Report: show `PASS / FAIL / BLOCKED / NOT RUN` per requirement with evidence, not a blanket 'all done'.

## 11. Definition of Done checklist (unchecked until implementation)

- [ ] Source EEG32 channel metadata verified; no assumptions of missing channels.
- [ ] Descriptive mean, sample SD, min, max, quantiles, missingness correct per channel/feature.
- [ ] 32×32 correlation heatmap and 496 unique pair records validated for full 32ch data.
- [ ] Pearson/Spearman calculations validated and autocorrelation caveat displayed.
- [ ] Uji mean/uji beda selector respects independence and pairing.
- [ ] Between-group and repeated-measures ANOVA return correct F/df/p/effect sizes.
- [ ] Multiple testing correction, CI and assumptions are visible and exported.
- [ ] Raw samples or overlapping windows never counted as independent subjects.
- [ ] Native FigCraft design reviewed, no fake values or UI clutter.
- [ ] Backend computation integrated end-to-end, async, cancellation works.
- [ ] Offline import→EDA→correlation→test→report e2e passes.
- [ ] Pseudonymization, logs, raw immutability and provenance/security checked.

## 12. Primary technical references

- SciPy statistical tests: https://docs.scipy.org/doc/scipy/reference/stats.html
- SciPy Pearson: https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.pearsonr.html
- SciPy Spearman: https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.spearmanr.html
- statsmodels repeated ANOVA: https://www.statsmodels.org/stable/generated/statsmodels.stats.anova.AnovaRM.html
- statsmodels linear mixed effects: https://www.statsmodels.org/stable/mixed_linear.html
- MNE-Connectivity and interpretation: https://mne.tools/mne-connectivity/stable/generated/mne_connectivity.spectral_connectivity_time.html

**Scientific sign-off needed:** actual EEG32 vendor/device and channel layout, experimental factor definition (baseline/stress/recovery or other), participant/sample counts, whether comparison is within-person or between-group, and which EEG features (RMS, band power, etc.) are primary outcomes.
