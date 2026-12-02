-- Sprint 15: Flexible Dataset Label Imports, Custom Targets & AI Research Assistant Sessions

CREATE TABLE IF NOT EXISTS dataset_label_imports (
    id TEXT PRIMARY KEY,
    source_path TEXT NOT NULL,
    source_sha256 TEXT NOT NULL,
    target_column TEXT NOT NULL,
    task_type TEXT NOT NULL,
    matched_count INTEGER NOT NULL DEFAULT 0,
    unmatched_count INTEGER NOT NULL DEFAULT 0,
    duplicate_count INTEGER NOT NULL DEFAULT 0,
    audit_json TEXT NOT NULL,
    imported_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS participant_targets (
    id TEXT PRIMARY KEY,
    recording_id TEXT NOT NULL REFERENCES recordings(id) ON DELETE CASCADE,
    participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    target_name TEXT NOT NULL,
    task_type TEXT NOT NULL,
    raw_value TEXT NOT NULL DEFAULT '',
    numeric_value REAL,
    class_label TEXT,
    condition_name TEXT,
    label_source TEXT NOT NULL DEFAULT 'manual',
    threshold_rule TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    UNIQUE(recording_id, target_name)
);

CREATE TABLE IF NOT EXISTS ai_sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    workspace_path TEXT NOT NULL DEFAULT '',
    recording_id TEXT NOT NULL DEFAULT '',
    participant_id TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL DEFAULT '',
    analysis_revision TEXT NOT NULL DEFAULT '',
    model_name TEXT NOT NULL DEFAULT '',
    execution_mode TEXT NOT NULL DEFAULT 'local',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES ai_sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'complete',
    raw_prompt TEXT NOT NULL DEFAULT '',
    response_markdown TEXT NOT NULL DEFAULT '',
    structured_json TEXT NOT NULL DEFAULT '{}',
    evidence_packet_sha256 TEXT NOT NULL DEFAULT '',
    scope_key TEXT NOT NULL DEFAULT '',
    model_name TEXT NOT NULL DEFAULT '',
    execution_mode TEXT NOT NULL DEFAULT 'local',
    created_at TEXT NOT NULL
);
