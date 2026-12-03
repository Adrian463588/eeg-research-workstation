# Sprint 16 Automatic Analysis JSON Data Contract (`DATA_CONTRACT.md`)

**Schema Version:** `1.0` | **Canonical Module:** `python/eeg_worker/analysis_artifacts.py`

## 1. Storage Layout
Every completed single or batch analysis automatically persists a versioned, atomically written (`tmp` + `os.replace`) bundle inside the workspace:

```text
analyses/
  <analysis_id>/
    manifest.json               # Immutable ID, revision, source_hash, software/method versions, SHA-256 artifact index
    cleaning_summary.json       # Auto-generated when Preprocessing completes
    qeeg_analysis.json          # Auto-generated when QEEG (single or batch cohort) completes
    eda_analysis.json           # Auto-generated when Statistics & EDA completes
    deterministic_summary.json  # Bilingual EN/ID human-readable factual summary usable offline without Ollama
    interpretation.json         # Optional persisted AI interpretation bound to analysis_id + revision + kb_sha256 + model_digest
```

## 2. Canonical JSON Contract (`qeeg_analysis.json` / `eda_analysis.json` / `cleaning_summary.json`)
- **Unavailable values:** Always `null` (never `NaN`, `Infinity`, or fabricated `0`).
- **Required fields:**
  - `schema_version` (`"1.0"`), `analysis_id`, `revision` (SHA-256 of canonical content), `source_hash`
  - `scope`: `{ kind: "recording" | "cohort", participant_id, session_id, condition, start_s, end_s }`
  - `processing`: `{ sampling_hz, reference, montage_id, passband_hz, psd_method, config_hash }`
  - `qc`: `{ status, retained_epochs, excluded_channels }`
  - `bands`: `[{ name, fmin_hz, fmax_hz, relative_denominator_hz, status }]`
  - `channel_power`: `[{ channel, band, absolute_uv2, relative_percent, log_power_db, status }]`
  - `regional_summaries`: `[{ region, band, mean_uv2, n_channels }]`
  - `comparisons`: deterministic arithmetic comparisons (`direction`, `comparator`, `difference`, `unit`, `observation_ids`) so LLM never computes primary math
  - `statistical_tests`: `[{ test_name, effective_n, statistic, p_raw, p_adjusted, effect_size, ci_low, ci_high, status }]`
  - `map_scale`: `{ normalization, vmin, vmax, colormap, extrapolation, coordinate_source, constant_field }`
  - `evidence`: `[{ id, metric, value, unit, aggregation, channel_or_region, time_scope, method, qc_status, source_artifact, row_pointer }]`
  - `limitations`: explicit array of scientific scope boundaries
  - `artifact_refs`: `[{ name, path, sha256 }]`

## 3. Validation & Stale Invalidation Invariants
1. Validation runs **before** updating `manifest.json` or emitting completion. Rejects `NaN`/`Infinity`, duplicate evidence IDs, missing units, or invalid `schema_version`.
2. Re-running preprocessing, QEEG, or EDA generates a new `revision` hash; any prior AI chat turn referencing a previous `revision` is explicitly flagged as stale.
3. Batch runs persist per-participant evidence JSON plus a cohort summary computed strictly across comparable (matching passband/montage/eligible) participants, keeping failed/skipped items strictly separated.
