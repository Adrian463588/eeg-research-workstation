-- Offline EEG Research Workstation: 12-Table Provenance Schema (specs/plan.md §4)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS participants (
    id TEXT PRIMARY KEY,
    pseudonym_code TEXT NOT NULL UNIQUE,
    consent_ref TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    session_date TEXT NOT NULL,
    protocol_name TEXT NOT NULL,
    condition_notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS recordings (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    raw_rel_path TEXT NOT NULL,
    format TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    sfreq_hz REAL NOT NULL,
    duration_s REAL NOT NULL,
    n_channels INTEGER NOT NULL,
    read_only_verified INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
    ch_index INTEGER NOT NULL,
    name TEXT NOT NULL,
    ch_type TEXT NOT NULL,
    unit TEXT NOT NULL,
    montage TEXT NOT NULL DEFAULT '10-20',
    is_bad INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
    onset_s REAL NOT NULL,
    duration_s REAL NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS processing_runs (
    id TEXT PRIMARY KEY,
    recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
    params_json TEXT NOT NULL,
    qc_summary_json TEXT NOT NULL,
    qc_passed INTEGER NOT NULL,
    pipeline_version TEXT NOT NULL,
    lib_versions_json TEXT NOT NULL,
    output_path TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS epochs (
    id TEXT PRIMARY KEY,
    processing_run_id TEXT NOT NULL REFERENCES processing_runs(id) ON DELETE CASCADE,
    epoch_index INTEGER NOT NULL,
    t_start_s REAL NOT NULL,
    t_end_s REAL NOT NULL,
    n_samples INTEGER NOT NULL,
    qc_passed INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS labels (
    id TEXT PRIMARY KEY,
    epoch_id TEXT NOT NULL REFERENCES epochs(id) ON DELETE CASCADE,
    participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    label_value INTEGER NOT NULL,
    protocol_stage TEXT NOT NULL,
    label_source TEXT NOT NULL,
    questionnaire_score REAL,
    threshold_spec TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS features (
    id TEXT PRIMARY KEY,
    processing_run_id TEXT NOT NULL REFERENCES processing_runs(id) ON DELETE CASCADE,
    parquet_path TEXT NOT NULL,
    feature_schema_json TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS models (
    id TEXT PRIMARY KEY,
    model_name TEXT NOT NULL,
    track TEXT NOT NULL,
    onnx_path TEXT NOT NULL,
    manifest_path TEXT NOT NULL,
    parity_max_diff REAL NOT NULL,
    loso_metrics_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS predictions (
    id TEXT PRIMARY KEY,
    model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
    recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
    epoch_id TEXT NOT NULL REFERENCES epochs(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    abstain_reason TEXT NOT NULL DEFAULT '',
    probabilities_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
