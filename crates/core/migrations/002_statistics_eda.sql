-- Sprint 05: EEG32 Statistical Analysis, Correlation & EDA Provenance Schema (Reversible)

CREATE TABLE IF NOT EXISTS statistics_runs (
    id TEXT PRIMARY KEY,
    recording_id TEXT NOT NULL,
    source_recording_sha256 TEXT NOT NULL,
    feature_name TEXT NOT NULL,
    method TEXT NOT NULL,
    alpha REAL NOT NULL DEFAULT 0.05,
    correction TEXT NOT NULL DEFAULT 'fdr_bh',
    result_status TEXT NOT NULL,
    manifest_json TEXT NOT NULL,
    eda_json TEXT NOT NULL DEFAULT '{}',
    correlation_json TEXT NOT NULL DEFAULT '{}',
    test_result_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS statistics_inputs (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES statistics_runs(id) ON DELETE CASCADE,
    participant_id TEXT NOT NULL,
    condition_label TEXT NOT NULL,
    recording_id TEXT NOT NULL,
    n_observations INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS statistics_descriptives (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES statistics_runs(id) ON DELETE CASCADE,
    channel TEXT NOT NULL,
    unit TEXT NOT NULL,
    n_valid INTEGER NOT NULL,
    missing_count INTEGER NOT NULL,
    mean_val REAL,
    sd_val REAL,
    variance_val REAL,
    min_val REAL,
    max_val REAL,
    median_val REAL,
    q1_val REAL,
    q3_val REAL,
    iqr_val REAL
);

CREATE TABLE IF NOT EXISTS statistics_channel_pairs (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES statistics_runs(id) ON DELETE CASCADE,
    channel_a TEXT NOT NULL,
    channel_b TEXT NOT NULL,
    method TEXT NOT NULL,
    coefficient REAL,
    n_valid INTEGER NOT NULL,
    status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS statistics_tests (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES statistics_runs(id) ON DELETE CASCADE,
    design TEXT NOT NULL,
    test_name TEXT NOT NULL,
    hypothesis TEXT NOT NULL,
    statistic REAL,
    df_json TEXT NOT NULL DEFAULT 'null',
    p_raw REAL,
    p_adjusted REAL,
    effect_size_name TEXT NOT NULL DEFAULT '',
    effect_size_value REAL,
    ci_low REAL,
    ci_high REAL,
    effective_n INTEGER NOT NULL DEFAULT 0,
    raw_observation_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS statistics_assumptions (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES statistics_runs(id) ON DELETE CASCADE,
    diagnostic_type TEXT NOT NULL,
    details_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS statistics_artifacts (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES statistics_runs(id) ON DELETE CASCADE,
    format TEXT NOT NULL,
    artifact_path TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    created_at TEXT NOT NULL
);
