use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::{Component, Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use thiserror::Error;

const INIT_SQL: &str = include_str!("../migrations/001_init.sql");
const STATISTICS_SQL: &str = include_str!("../migrations/002_statistics_eda.sql");
const SPRINT15_SQL: &str = include_str!("../migrations/003_sprint15_datasets_ai.sql");

const SPRINT04_EXT_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS subject_labels (
    recording_id TEXT PRIMARY KEY REFERENCES recordings(id) ON DELETE CASCADE,
    participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    protocol_stage TEXT NOT NULL DEFAULT 'Baseline',
    pss_score REAL NOT NULL DEFAULT 10.0,
    threshold_cutoff REAL NOT NULL DEFAULT 14.0,
    label_value INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChannelRow {
    pub id: String,
    pub ch_index: i64,
    pub name: String,
    pub ch_type: String,
    pub unit: String,
    pub montage: String,
    pub is_bad: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventRow {
    pub id: String,
    pub onset_s: f64,
    pub duration_s: f64,
    pub code: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessingRunRow {
    pub id: String,
    pub recording_id: String,
    pub params_json: String,
    pub qc_summary_json: String,
    pub qc_passed: bool,
    pub output_path: String,
    pub n_epochs: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeatureRow {
    pub id: String,
    pub processing_run_id: String,
    pub parquet_path: String,
    pub feature_schema_json: String,
    pub sha256: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingSummaryRow {
    pub recording_id: String,
    pub participant_id: String,
    pub consent_ref: String,
    pub session_id: String,
    pub protocol_name: String,
    pub raw_rel_path: String,
    pub format: String,
    pub sha256: String,
    pub sfreq_hz: f64,
    pub duration_s: f64,
    pub n_channels: i64,
    pub read_only_verified: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadedRecordingBundle {
    pub summary: RecordingSummaryRow,
    pub channels: Vec<ChannelRow>,
    pub events: Vec<EventRow>,
    pub latest_run: Option<ProcessingRunRow>,
    pub latest_feature: Option<FeatureRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudySubjectRow {
    pub recording_id: String,
    pub participant_id: String,
    pub consent_ref: String,
    pub session_id: String,
    pub protocol_stage: String,
    pub pss_score: Option<f64>,
    pub threshold_cutoff: f64,
    pub label_value: Option<i64>,
    pub n_epochs: i64,
    pub epochs_fif_path: Option<String>,
    pub epochs_npy_path: Option<String>,
    pub parquet_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelRow {
    pub id: String,
    pub model_name: String,
    pub track: String,
    pub onnx_path: String,
    pub manifest_path: String,
    pub parity_max_diff: f64,
    pub loso_metrics_json: String,
    pub created_at: String,
}

#[derive(Debug, Error)]
pub enum CoreStorageError {
    #[error("path sandbox violation: {0}")]
    PathSandbox(String),
    #[error("invalid SQLite table lookup: {0}")]
    InvalidTable(String),
    #[error("filesystem I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("SQLite database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
}

#[derive(Debug, Clone)]
pub struct ChannelRecord {
    pub ch_index: i64,
    pub name: String,
    pub ch_type: String,
    pub unit: String,
    pub montage: String,
    pub is_bad: bool,
}

#[derive(Debug, Clone)]
pub struct EventRecord {
    pub onset_s: f64,
    pub duration_s: f64,
    pub code: String,
    pub description: String,
}

#[derive(Debug, Clone)]
pub struct RecordingBundleInput {
    pub participant_id: String,
    pub consent_ref: String,
    pub session_id: String,
    pub protocol_name: String,
    pub recording_id: String,
    pub raw_rel_path: String,
    pub format: String,
    pub sha256: String,
    pub sfreq_hz: f64,
    pub duration_s: f64,
    pub channels: Vec<ChannelRecord>,
    pub events: Vec<EventRecord>,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct ProcessingRunInput {
    pub id: String,
    pub recording_id: String,
    pub params_json: String,
    pub qc_summary_json: String,
    pub qc_passed: bool,
    pub pipeline_version: String,
    pub lib_versions_json: String,
    pub output_path: String,
    pub epoch_intervals: Vec<(i64, f64, f64, i64, bool)>,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct FeatureSetInput {
    pub id: String,
    pub processing_run_id: String,
    pub parquet_path: String,
    pub feature_schema_json: String,
    pub sha256: String,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct ModelInput {
    pub id: String,
    pub model_name: String,
    pub track: String,
    pub onnx_path: String,
    pub manifest_path: String,
    pub parity_max_diff: f64,
    pub loso_metrics_json: String,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct PredictionInput {
    pub id: String,
    pub model_id: String,
    pub recording_id: String,
    pub epoch_id: String,
    pub status: String,
    pub abstain_reason: String,
    pub probabilities_json: String,
    pub created_at: String,
}

/// Resolve a workspace-relative path strictly inside `root`, rejecting traversal and UNC/drive escapes.
pub fn resolve_sandboxed_path(root: &Path, rel: &str) -> Result<PathBuf, CoreStorageError> {
    if rel.trim().is_empty() {
        return Err(CoreStorageError::PathSandbox("empty path".into()));
    }
    if rel.starts_with(r"\\") || rel.starts_with("//") {
        return Err(CoreStorageError::PathSandbox("UNC network paths are forbidden".into()));
    }

    let candidate = Path::new(rel);
    if candidate.is_absolute() {
        return Err(CoreStorageError::PathSandbox("absolute paths cannot escape workspace sandbox".into()));
    }

    let mut clean_rel = PathBuf::new();
    for comp in candidate.components() {
        match comp {
            Component::Normal(seg) => clean_rel.push(seg),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(CoreStorageError::PathSandbox(format!(
                    "disallowed path component in '{rel}'"
                )));
            }
        }
    }

    fs::create_dir_all(root)?;
    let canonical_root = fs::canonicalize(root)?;
    let joined = canonical_root.join(&clean_rel);
    if !joined.starts_with(&canonical_root) {
        return Err(CoreStorageError::PathSandbox("resolved path escapes root".into()));
    }
    Ok(joined)
}

/// Compute lowercase hex SHA-256 digest of a local file without modifying it.
pub fn sha256_file(path: &Path) -> Result<String, CoreStorageError> {
    let file = File::open(path)?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = [0_u8; 65_536];
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub struct ResearchDb {
    conn: Connection,
}

impl ResearchDb {
    pub fn open(db_path: &Path) -> Result<Self, CoreStorageError> {
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(db_path)?;
        conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;")?;
        conn.execute_batch(INIT_SQL)?;
        conn.execute_batch(SPRINT04_EXT_SQL)?;
        conn.execute_batch(STATISTICS_SQL)?;
        conn.execute_batch(SPRINT15_SQL)?;
        Ok(Self { conn })
    }

    pub fn list_tables(&self) -> Result<Vec<String>, CoreStorageError> {
        let mut stmt = self
            .conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut tables = Vec::new();
        for name in rows {
            tables.push(name?);
        }
        Ok(tables)
    }

    pub fn count_rows(&self, table: &str) -> Result<i64, CoreStorageError> {
        let valid = match table {
            "participants"
            | "sessions"
            | "recordings"
            | "channels"
            | "events"
            | "processing_runs"
            | "epochs"
            | "labels"
            | "features"
            | "models"
            | "predictions"
            | "audit_logs"
            | "subject_labels"
            | "statistics_runs"
            | "statistics_inputs"
            | "statistics_descriptives"
            | "statistics_channel_pairs"
            | "statistics_tests"
            | "statistics_assumptions"
            | "statistics_artifacts"
            | "dataset_label_imports"
            | "participant_targets"
            | "ai_sessions"
            | "ai_messages" => table,
            _ => return Err(CoreStorageError::InvalidTable(table.to_string())),
        };
        let sql = format!("SELECT COUNT(*) FROM {valid}");
        let count: i64 = self.conn.query_row(&sql, [], |r| r.get(0))?;
        Ok(count)
    }

    pub fn register_imported_recording(&mut self, input: &RecordingBundleInput) -> Result<(), CoreStorageError> {
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO participants (id, pseudonym_code, consent_ref, created_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET consent_ref = excluded.consent_ref",
            params![input.participant_id, input.participant_id, input.consent_ref, input.created_at],
        )?;
        tx.execute(
            "INSERT INTO sessions (id, participant_id, session_date, protocol_name, condition_notes)
             VALUES (?1, ?2, ?3, ?4, '')
             ON CONFLICT(id) DO NOTHING",
            params![input.session_id, input.participant_id, input.created_at, input.protocol_name],
        )?;
        tx.execute(
            "INSERT INTO recordings (id, session_id, raw_rel_path, format, sha256, sfreq_hz, duration_s, n_channels, read_only_verified)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)
             ON CONFLICT(id) DO NOTHING",
            params![
                input.recording_id,
                input.session_id,
                input.raw_rel_path,
                input.format,
                input.sha256,
                input.sfreq_hz,
                input.duration_s,
                input.channels.len() as i64,
            ],
        )?;

        for ch in &input.channels {
            let ch_id = format!("{}-ch-{}", input.recording_id, ch.ch_index);
            tx.execute(
                "INSERT INTO channels (id, recording_id, ch_index, name, ch_type, unit, montage, is_bad)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(id) DO UPDATE SET is_bad = excluded.is_bad",
                params![
                    ch_id,
                    input.recording_id,
                    ch.ch_index,
                    ch.name,
                    ch.ch_type,
                    ch.unit,
                    ch.montage,
                    if ch.is_bad { 1 } else { 0 },
                ],
            )?;
        }

        for (idx, ev) in input.events.iter().enumerate() {
            let ev_id = format!("{}-ev-{}", input.recording_id, idx);
            tx.execute(
                "INSERT INTO events (id, recording_id, onset_s, duration_s, code, description)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(id) DO NOTHING",
                params![ev_id, input.recording_id, ev.onset_s, ev.duration_s, ev.code, ev.description],
            )?;
        }

        let audit_id = format!("audit-import-{}", input.recording_id);
        tx.execute(
            "INSERT INTO audit_logs (id, actor, action, entity_type, entity_id, details_json, created_at)
             VALUES (?1, 'researcher', 'import_recording', 'recording', ?2, ?3, ?4)
             ON CONFLICT(id) DO NOTHING",
            params![audit_id, input.recording_id, format!("{{\"sha256\":\"{}\"}}", input.sha256), input.created_at],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn record_processing_run(&mut self, input: &ProcessingRunInput) -> Result<(), CoreStorageError> {
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO processing_runs (id, recording_id, params_json, qc_summary_json, qc_passed, pipeline_version, lib_versions_json, output_path, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(id) DO NOTHING",
            params![
                input.id,
                input.recording_id,
                input.params_json,
                input.qc_summary_json,
                if input.qc_passed { 1 } else { 0 },
                input.pipeline_version,
                input.lib_versions_json,
                input.output_path,
                input.created_at,
            ],
        )?;

        for (epoch_idx, t_start, t_end, n_samples, qc_ok) in &input.epoch_intervals {
            let ep_id = format!("{}-ep-{}", input.id, epoch_idx);
            tx.execute(
                "INSERT INTO epochs (id, processing_run_id, epoch_index, t_start_s, t_end_s, n_samples, qc_passed)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(id) DO NOTHING",
                params![ep_id, input.id, epoch_idx, t_start, t_end, n_samples, if *qc_ok { 1 } else { 0 }],
            )?;
        }

        let audit_id = format!("audit-prep-{}", input.id);
        tx.execute(
            "INSERT INTO audit_logs (id, actor, action, entity_type, entity_id, details_json, created_at)
             VALUES (?1, 'researcher', 'preprocess_recording', 'processing_run', ?2, ?3, ?4)
             ON CONFLICT(id) DO NOTHING",
            params![audit_id, input.id, input.params_json, input.created_at],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn record_feature_set(&self, input: &FeatureSetInput) -> Result<(), CoreStorageError> {
        self.conn.execute(
            "INSERT INTO features (id, processing_run_id, parquet_path, feature_schema_json, sha256, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO NOTHING",
            params![
                input.id,
                input.processing_run_id,
                input.parquet_path,
                input.feature_schema_json,
                input.sha256,
                input.created_at,
            ],
        )?;
        let audit_id = format!("audit-feat-{}", input.id);
        self.record_audit_log(
            &audit_id,
            "researcher",
            "extract_features",
            "feature_set",
            &input.id,
            &input.parquet_path,
            &input.created_at,
        )?;
        Ok(())
    }

    pub fn register_model(&self, input: &ModelInput) -> Result<(), CoreStorageError> {
        self.conn.execute(
            "INSERT INTO models (id, model_name, track, onnx_path, manifest_path, parity_max_diff, loso_metrics_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO NOTHING",
            params![
                input.id,
                input.model_name,
                input.track,
                input.onnx_path,
                input.manifest_path,
                input.parity_max_diff,
                input.loso_metrics_json,
                input.created_at,
            ],
        )?;
        let audit_id = format!("audit-mdl-{}", input.id);
        self.record_audit_log(
            &audit_id,
            "researcher",
            "register_onnx_model",
            "model",
            &input.id,
            &input.loso_metrics_json,
            &input.created_at,
        )?;
        Ok(())
    }

    pub fn record_prediction(&self, input: &PredictionInput) -> Result<(), CoreStorageError> {
        self.conn.execute(
            "INSERT INTO predictions (id, model_id, recording_id, epoch_id, status, abstain_reason, probabilities_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(id) DO NOTHING",
            params![
                input.id,
                input.model_id,
                input.recording_id,
                input.epoch_id,
                input.status,
                input.abstain_reason,
                input.probabilities_json,
                input.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn backup_to_file(&self, dest: &Path) -> Result<u64, CoreStorageError> {
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)?;
        }
        if dest.exists() {
            fs::remove_file(dest)?;
        }
        let dest_str = dest.to_string_lossy().to_string();
        self.conn.execute("VACUUM INTO ?1", params![dest_str])?;
        Ok(fs::metadata(dest)?.len())
    }

    pub fn record_audit_log(
        &self,
        id: &str,
        actor: &str,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        details_json: &str,
        created_at: &str,
    ) -> Result<(), CoreStorageError> {
        self.conn.execute(
            "INSERT INTO audit_logs (id, actor, action, entity_type, entity_id, details_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO NOTHING",
            [id, actor, action, entity_type, entity_id, details_json, created_at],
        )?;
        Ok(())
    }

    pub fn list_recordings(&self) -> Result<Vec<RecordingSummaryRow>, CoreStorageError> {
        let mut stmt = self.conn.prepare(
            "SELECT r.id, s.participant_id, p.consent_ref, r.session_id, s.protocol_name,
                    r.raw_rel_path, r.format, r.sha256, r.sfreq_hz, r.duration_s,
                    r.n_channels, r.read_only_verified, p.created_at
             FROM recordings r
             JOIN sessions s ON s.id = r.session_id
             JOIN participants p ON p.id = s.participant_id
             ORDER BY r.rowid DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(RecordingSummaryRow {
                recording_id: row.get(0)?,
                participant_id: row.get(1)?,
                consent_ref: row.get(2)?,
                session_id: row.get(3)?,
                protocol_name: row.get(4)?,
                raw_rel_path: row.get(5)?,
                format: row.get(6)?,
                sha256: row.get(7)?,
                sfreq_hz: row.get(8)?,
                duration_s: row.get(9)?,
                n_channels: row.get(10)?,
                read_only_verified: row.get::<_, i64>(11)? != 0,
                created_at: row.get(12)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn load_recording_session(&self, recording_id: &str) -> Result<Option<LoadedRecordingBundle>, CoreStorageError> {
        let summary = self
            .conn
            .query_row(
                "SELECT r.id, s.participant_id, p.consent_ref, r.session_id, s.protocol_name,
                        r.raw_rel_path, r.format, r.sha256, r.sfreq_hz, r.duration_s,
                        r.n_channels, r.read_only_verified, p.created_at
                 FROM recordings r
                 JOIN sessions s ON s.id = r.session_id
                 JOIN participants p ON p.id = s.participant_id
                 WHERE r.id = ?1",
                params![recording_id],
                |row| {
                    Ok(RecordingSummaryRow {
                        recording_id: row.get(0)?,
                        participant_id: row.get(1)?,
                        consent_ref: row.get(2)?,
                        session_id: row.get(3)?,
                        protocol_name: row.get(4)?,
                        raw_rel_path: row.get(5)?,
                        format: row.get(6)?,
                        sha256: row.get(7)?,
                        sfreq_hz: row.get(8)?,
                        duration_s: row.get(9)?,
                        n_channels: row.get(10)?,
                        read_only_verified: row.get::<_, i64>(11)? != 0,
                        created_at: row.get(12)?,
                    })
                },
            )
            .optional()?;

        let Some(summary) = summary else {
            return Ok(None);
        };

        let mut ch_stmt = self.conn.prepare(
            "SELECT id, ch_index, name, ch_type, unit, montage, is_bad
             FROM channels WHERE recording_id = ?1 ORDER BY ch_index ASC",
        )?;
        let channels = ch_stmt
            .query_map(params![recording_id], |row| {
                Ok(ChannelRow {
                    id: row.get(0)?,
                    ch_index: row.get(1)?,
                    name: row.get(2)?,
                    ch_type: row.get(3)?,
                    unit: row.get(4)?,
                    montage: row.get(5)?,
                    is_bad: row.get::<_, i64>(6)? != 0,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut ev_stmt = self.conn.prepare(
            "SELECT id, onset_s, duration_s, code, description
             FROM events WHERE recording_id = ?1 ORDER BY onset_s ASC",
        )?;
        let events = ev_stmt
            .query_map(params![recording_id], |row| {
                Ok(EventRow {
                    id: row.get(0)?,
                    onset_s: row.get(1)?,
                    duration_s: row.get(2)?,
                    code: row.get(3)?,
                    description: row.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let latest_run = self
            .conn
            .query_row(
                "SELECT pr.id, pr.recording_id, pr.params_json, pr.qc_summary_json, pr.qc_passed,
                        pr.output_path, pr.created_at,
                        (SELECT COUNT(*) FROM epochs e WHERE e.processing_run_id = pr.id) AS ep_cnt
                 FROM processing_runs pr
                 WHERE pr.recording_id = ?1
                 ORDER BY pr.rowid DESC LIMIT 1",
                params![recording_id],
                |row| {
                    Ok(ProcessingRunRow {
                        id: row.get(0)?,
                        recording_id: row.get(1)?,
                        params_json: row.get(2)?,
                        qc_summary_json: row.get(3)?,
                        qc_passed: row.get::<_, i64>(4)? != 0,
                        output_path: row.get(5)?,
                        created_at: row.get(6)?,
                        n_epochs: row.get(7)?,
                    })
                },
            )
            .optional()?;

        let latest_feature = self
            .conn
            .query_row(
                "SELECT f.id, f.processing_run_id, f.parquet_path, f.feature_schema_json, f.sha256, f.created_at
                 FROM features f
                 JOIN processing_runs pr ON pr.id = f.processing_run_id
                 WHERE pr.id = (SELECT id FROM processing_runs WHERE recording_id = ?1 ORDER BY rowid DESC LIMIT 1)
                 ORDER BY f.rowid DESC LIMIT 1",
                params![recording_id],
                |row| {
                    Ok(FeatureRow {
                        id: row.get(0)?,
                        processing_run_id: row.get(1)?,
                        parquet_path: row.get(2)?,
                        feature_schema_json: row.get(3)?,
                        sha256: row.get(4)?,
                        created_at: row.get(5)?,
                    })
                },
            )
            .optional()?;

        Ok(Some(LoadedRecordingBundle {
            summary,
            channels,
            events,
            latest_run,
            latest_feature,
        }))
    }

    pub fn set_channel_bad(&self, recording_id: &str, channel_name: &str, is_bad: bool) -> Result<(), CoreStorageError> {
        self.conn.execute(
            "UPDATE channels SET is_bad = ?1 WHERE recording_id = ?2 AND name = ?3",
            params![if is_bad { 1 } else { 0 }, recording_id, channel_name],
        )?;
        Ok(())
    }

    pub fn add_event_annotation(
        &self,
        recording_id: &str,
        onset_s: f64,
        duration_s: f64,
        code: &str,
        description: &str,
        created_at: &str,
    ) -> Result<String, CoreStorageError> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM events WHERE recording_id = ?1",
            params![recording_id],
            |r| r.get(0),
        )?;
        let ev_id = format!("{recording_id}-ev-{count}-{}", created_at.replace([':', '.'], ""));
        self.conn.execute(
            "INSERT INTO events (id, recording_id, onset_s, duration_s, code, description)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![ev_id, recording_id, onset_s, duration_s, code, description],
        )?;
        Ok(ev_id)
    }

    pub fn upsert_subject_label(
        &mut self,
        participant_id: &str,
        recording_id: &str,
        protocol_stage: &str,
        pss_score: f64,
        pss_threshold: f64,
        created_at: &str,
    ) -> Result<i64, CoreStorageError> {
        let label_value = if pss_score >= pss_threshold { 1_i64 } else { 0_i64 };
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO subject_labels (recording_id, participant_id, protocol_stage, pss_score, threshold_cutoff, label_value, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(recording_id) DO UPDATE SET
                protocol_stage = excluded.protocol_stage,
                pss_score = excluded.pss_score,
                threshold_cutoff = excluded.threshold_cutoff,
                label_value = excluded.label_value,
                updated_at = excluded.updated_at",
            params![recording_id, participant_id, protocol_stage, pss_score, pss_threshold, label_value, created_at],
        )?;

        let mut ep_stmt = tx.prepare(
            "SELECT e.id FROM epochs e
             JOIN processing_runs pr ON pr.id = e.processing_run_id
             WHERE pr.recording_id = ?1",
        )?;
        let epoch_ids: Vec<String> = ep_stmt
            .query_map(params![recording_id], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(ep_stmt);

        for ep_id in epoch_ids {
            let lbl_id = format!("lbl-{ep_id}");
            tx.execute(
                "INSERT INTO labels (id, epoch_id, participant_id, label_value, protocol_stage, label_source, questionnaire_score, threshold_spec)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'pss_cutoff', ?6, ?7)
                 ON CONFLICT(id) DO UPDATE SET
                    label_value = excluded.label_value,
                    protocol_stage = excluded.protocol_stage,
                    questionnaire_score = excluded.questionnaire_score,
                    threshold_spec = excluded.threshold_spec",
                params![
                    lbl_id,
                    ep_id,
                    participant_id,
                    label_value,
                    protocol_stage,
                    pss_score,
                    format!(">={pss_threshold}")
                ],
            )?;
        }
        tx.commit()?;
        Ok(label_value)
    }

    pub fn list_study_subjects(&self) -> Result<Vec<StudySubjectRow>, CoreStorageError> {
        let mut stmt = self.conn.prepare(
            "SELECT r.id, s.participant_id, p.consent_ref, r.session_id,
                    COALESCE(sl.protocol_stage, 'Unlabeled') AS stage,
                    sl.pss_score,
                    COALESCE(sl.threshold_cutoff, 14.0) AS cutoff,
                    sl.label_value,
                    COALESCE((
                        SELECT COUNT(*) FROM epochs e
                        JOIN processing_runs pr ON pr.id = e.processing_run_id
                        WHERE pr.recording_id = r.id
                        AND pr.rowid = (SELECT MAX(pr2.rowid) FROM processing_runs pr2 WHERE pr2.recording_id = r.id)
                    ), 0) AS n_epochs,
                    (SELECT pr.output_path FROM processing_runs pr WHERE pr.recording_id = r.id ORDER BY pr.rowid DESC LIMIT 1) AS ep_fif,
                    (SELECT f.parquet_path FROM features f WHERE f.processing_run_id =
                        (SELECT id FROM processing_runs WHERE recording_id = r.id ORDER BY rowid DESC LIMIT 1)
                     ORDER BY f.rowid DESC LIMIT 1) AS pq_path
             FROM recordings r
             JOIN sessions s ON s.id = r.session_id
             JOIN participants p ON p.id = s.participant_id
             LEFT JOIN subject_labels sl ON sl.recording_id = r.id
             ORDER BY s.participant_id ASC, r.rowid ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            let ep_fif: Option<String> = row.get(9)?;
            let ep_npy = ep_fif.as_ref().map(|p| {
                Path::new(p)
                    .with_file_name("epochs_tensor.npy")
                    .to_string_lossy()
                    .to_string()
            });
            Ok(StudySubjectRow {
                recording_id: row.get(0)?,
                participant_id: row.get(1)?,
                consent_ref: row.get(2)?,
                session_id: row.get(3)?,
                protocol_stage: row.get(4)?,
                pss_score: row.get(5)?,
                threshold_cutoff: row.get(6)?,
                label_value: row.get(7)?,
                n_epochs: row.get(8)?,
                epochs_fif_path: ep_fif,
                epochs_npy_path: ep_npy,
                parquet_path: row.get(10)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn list_models(&self) -> Result<Vec<ModelRow>, CoreStorageError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, model_name, track, onnx_path, manifest_path, parity_max_diff, loso_metrics_json, created_at
             FROM models ORDER BY rowid DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ModelRow {
                id: row.get(0)?,
                model_name: row.get(1)?,
                track: row.get(2)?,
                onnx_path: row.get(3)?,
                manifest_path: row.get(4)?,
                parity_max_diff: row.get(5)?,
                loso_metrics_json: row.get(6)?,
                created_at: row.get(7)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }

    pub fn save_statistics_run(&mut self, input: &StatisticsRunInput) -> Result<(), CoreStorageError> {
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO statistics_runs (
                id, recording_id, source_recording_sha256, feature_name, method,
                alpha, correction, result_status, manifest_json, eda_json,
                correlation_json, test_result_json, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
            ON CONFLICT(id) DO UPDATE SET
                recording_id = excluded.recording_id,
                source_recording_sha256 = excluded.source_recording_sha256,
                feature_name = excluded.feature_name,
                method = excluded.method,
                alpha = excluded.alpha,
                correction = excluded.correction,
                result_status = excluded.result_status,
                manifest_json = excluded.manifest_json,
                eda_json = excluded.eda_json,
                correlation_json = excluded.correlation_json,
                test_result_json = excluded.test_result_json,
                created_at = excluded.created_at",
            params![
                input.id,
                input.recording_id,
                input.source_recording_sha256,
                input.feature_name,
                input.method,
                input.alpha,
                input.correction,
                input.result_status,
                input.manifest_json,
                input.eda_json,
                input.correlation_json,
                input.test_result_json,
                input.created_at,
            ],
        )?;

        for tbl in [
            "statistics_inputs",
            "statistics_descriptives",
            "statistics_channel_pairs",
            "statistics_tests",
            "statistics_assumptions",
        ] {
            tx.execute(&format!("DELETE FROM {tbl} WHERE run_id = ?1"), params![input.id])?;
        }

        for (idx, (participant_id, condition_label, recording_id, n_obs)) in
            input.inputs.iter().enumerate()
        {
            tx.execute(
                "INSERT INTO statistics_inputs (
                    id, run_id, participant_id, condition_label, recording_id, n_observations
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    format!("{}-in-{idx}", input.id),
                    input.id,
                    participant_id,
                    condition_label,
                    recording_id,
                    n_obs,
                ],
            )?;
        }

        if let Ok(eda_val) = serde_json::from_str::<Value>(&input.eda_json) {
            if let Some(stats) = eda_val.get("channel_stats").and_then(|v| v.as_array()) {
                let mut stmt = tx.prepare(
                    "INSERT INTO statistics_descriptives (
                        id, run_id, channel, unit, n_valid, missing_count,
                        mean_val, sd_val, variance_val, min_val, max_val,
                        median_val, q1_val, q3_val, iqr_val
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                )?;
                for (idx, row) in stats.iter().enumerate() {
                    stmt.execute(params![
                        format!("{}-desc-{idx}", input.id),
                        input.id,
                        row.get("channel").and_then(|v| v.as_str()).unwrap_or(""),
                        row.get("unit").and_then(|v| v.as_str()).unwrap_or("µV"),
                        row.get("n_valid").and_then(|v| v.as_i64()).unwrap_or(0),
                        row.get("missing_count").and_then(|v| v.as_i64()).unwrap_or(0),
                        row.get("mean").and_then(|v| v.as_f64()),
                        row.get("sd").and_then(|v| v.as_f64()),
                        row.get("variance").and_then(|v| v.as_f64()),
                        row.get("min").and_then(|v| v.as_f64()),
                        row.get("max").and_then(|v| v.as_f64()),
                        row.get("median").and_then(|v| v.as_f64()),
                        row.get("q1").and_then(|v| v.as_f64()),
                        row.get("q3").and_then(|v| v.as_f64()),
                        row.get("iqr").and_then(|v| v.as_f64()),
                    ])?;
                }
            }
        }

        if let Ok(corr_val) = serde_json::from_str::<Value>(&input.correlation_json) {
            if let Some(pairs) = corr_val.get("pairs").and_then(|v| v.as_array()) {
                let mut stmt = tx.prepare(
                    "INSERT INTO statistics_channel_pairs (
                        id, run_id, channel_a, channel_b, method, coefficient, n_valid, status
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                )?;
                for (idx, pair) in pairs.iter().enumerate() {
                    stmt.execute(params![
                        format!("{}-pair-{idx}", input.id),
                        input.id,
                        pair.get("channel_a").and_then(|v| v.as_str()).unwrap_or(""),
                        pair.get("channel_b").and_then(|v| v.as_str()).unwrap_or(""),
                        pair.get("method").and_then(|v| v.as_str()).unwrap_or("pearson"),
                        pair.get("coefficient").and_then(|v| v.as_f64()),
                        pair.get("n_valid").and_then(|v| v.as_i64()).unwrap_or(0),
                        pair.get("status").and_then(|v| v.as_str()).unwrap_or("ok"),
                    ])?;
                }
            }
        }

        if let Ok(test_val) = serde_json::from_str::<Value>(&input.test_result_json) {
            if let Some(test_name) = test_val.get("test_name").and_then(|v| v.as_str()) {
                let eff = test_val.get("effect_size");
                let eff_name = eff
                    .and_then(|v| v.get("name"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let eff_val = eff.and_then(|v| v.get("value")).and_then(|v| v.as_f64());
                let df_json = test_val
                    .get("df")
                    .map(|v| v.to_string())
                    .unwrap_or_else(|| "null".to_string());
                tx.execute(
                    "INSERT INTO statistics_tests (
                        id, run_id, design, test_name, hypothesis, statistic, df_json,
                        p_raw, p_adjusted, effect_size_name, effect_size_value,
                        ci_low, ci_high, effective_n, raw_observation_count
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                    params![
                        format!("{}-test-0", input.id),
                        input.id,
                        test_val.get("design").and_then(|v| v.as_str()).unwrap_or(""),
                        test_name,
                        test_val.get("hypothesis").and_then(|v| v.as_str()).unwrap_or(""),
                        test_val.get("statistic").and_then(|v| v.as_f64()),
                        df_json,
                        test_val.get("p_raw").and_then(|v| v.as_f64()),
                        test_val.get("p_adjusted").and_then(|v| v.as_f64()),
                        eff_name,
                        eff_val,
                        test_val.get("ci_low").and_then(|v| v.as_f64()),
                        test_val.get("ci_high").and_then(|v| v.as_f64()),
                        test_val.get("effective_n").and_then(|v| v.as_i64()).unwrap_or(0),
                        test_val
                            .get("raw_observation_count")
                            .and_then(|v| v.as_i64())
                            .unwrap_or(0),
                    ],
                )?;

                if let Some(assumptions) = test_val.get("assumptions") {
                    if !assumptions.is_null() {
                        tx.execute(
                            "INSERT INTO statistics_assumptions (id, run_id, diagnostic_type, details_json)
                             VALUES (?1, ?2, ?3, ?4)",
                            params![
                                format!("{}-assume-0", input.id),
                                input.id,
                                "statistical_assumptions",
                                assumptions.to_string(),
                            ],
                        )?;
                    }
                }
            }
        }

        tx.commit()?;
        Ok(())
    }

    pub fn record_statistics_artifact(
        &self,
        input: &StatisticsArtifactInput,
    ) -> Result<(), CoreStorageError> {
        self.conn.execute(
            "INSERT INTO statistics_artifacts (id, run_id, format, artifact_path, sha256, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
                format = excluded.format,
                artifact_path = excluded.artifact_path,
                sha256 = excluded.sha256,
                created_at = excluded.created_at",
            params![
                input.id,
                input.run_id,
                input.format,
                input.artifact_path,
                input.sha256,
                input.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_statistics_runs(&self) -> Result<Vec<StatisticsRunSummary>, CoreStorageError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, recording_id, source_recording_sha256, feature_name, method, result_status, created_at
             FROM statistics_runs ORDER BY created_at DESC, rowid DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(StatisticsRunSummary {
                id: row.get(0)?,
                recording_id: row.get(1)?,
                source_recording_sha256: row.get(2)?,
                feature_name: row.get(3)?,
                method: row.get(4)?,
                result_status: row.get(5)?,
                created_at: row.get(6)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn load_statistics_run(
        &self,
        run_id: &str,
    ) -> Result<Option<StatisticsRunBundle>, CoreStorageError> {
        let row = self
            .conn
            .query_row(
                "SELECT id, recording_id, source_recording_sha256, feature_name, method, result_status,
                        manifest_json, eda_json, correlation_json, test_result_json, created_at
                 FROM statistics_runs WHERE id = ?1",
                params![run_id],
                |r| {
                    Ok((
                        StatisticsRunSummary {
                            id: r.get(0)?,
                            recording_id: r.get(1)?,
                            source_recording_sha256: r.get(2)?,
                            feature_name: r.get(3)?,
                            method: r.get(4)?,
                            result_status: r.get(5)?,
                            created_at: r.get(10)?,
                        },
                        r.get::<_, String>(6)?,
                        r.get::<_, String>(7)?,
                        r.get::<_, String>(8)?,
                        r.get::<_, String>(9)?,
                    ))
                },
            )
            .optional()?;

        let Some((summary, manifest_json, eda_json, correlation_json, test_result_json)) = row else {
            return Ok(None);
        };

        let mut stmt = self.conn.prepare(
            "SELECT id, run_id, format, artifact_path, sha256, created_at
             FROM statistics_artifacts WHERE run_id = ?1 ORDER BY rowid ASC",
        )?;
        let art_rows = stmt.query_map(params![run_id], |r| {
            Ok(StatisticsArtifactRow {
                id: r.get(0)?,
                run_id: r.get(1)?,
                format: r.get(2)?,
                artifact_path: r.get(3)?,
                sha256: r.get(4)?,
                created_at: r.get(5)?,
            })
        })?;
        let artifacts = art_rows.collect::<Result<Vec<_>, _>>()?;

        Ok(Some(StatisticsRunBundle {
            summary,
            manifest_json,
            eda_json,
            correlation_json,
            test_result_json,
            artifacts,
        }))
    }

    pub fn record_label_import_and_targets(
        &mut self,
        import_row: &LabelImportInput,
        targets: &[ParticipantTargetInput],
    ) -> Result<(), CoreStorageError> {
        let tx = self.conn.transaction()?;
        tx.execute(
            "INSERT INTO dataset_label_imports (id, source_path, source_sha256, target_column, task_type, matched_count, unmatched_count, duplicate_count, audit_json, imported_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                import_row.id,
                import_row.source_path,
                import_row.source_sha256,
                import_row.target_column,
                import_row.task_type,
                import_row.matched_count,
                import_row.unmatched_count,
                import_row.duplicate_count,
                import_row.audit_json,
                import_row.imported_at,
            ],
        )?;
        for t in targets {
            tx.execute(
                "INSERT INTO participant_targets (id, recording_id, participant_id, session_id, target_name, task_type, raw_value, numeric_value, class_label, condition_name, label_source, threshold_rule, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
                 ON CONFLICT(recording_id, target_name) DO UPDATE SET
                    task_type = excluded.task_type,
                    raw_value = excluded.raw_value,
                    numeric_value = excluded.numeric_value,
                    class_label = excluded.class_label,
                    condition_name = excluded.condition_name,
                    label_source = excluded.label_source,
                    threshold_rule = excluded.threshold_rule,
                    updated_at = excluded.updated_at",
                params![
                    t.id,
                    t.recording_id,
                    t.participant_id,
                    t.session_id,
                    t.target_name,
                    t.task_type,
                    t.raw_value,
                    t.numeric_value,
                    t.class_label,
                    t.condition_name,
                    t.label_source,
                    t.threshold_rule,
                    t.updated_at,
                ],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn list_participant_targets(&self, target_name: Option<&str>) -> Result<Vec<ParticipantTargetRow>, CoreStorageError> {
        let mut out = Vec::new();
        let sql = if target_name.is_some() {
            "SELECT id, recording_id, participant_id, session_id, target_name, task_type, raw_value, numeric_value, class_label, condition_name, label_source, threshold_rule, updated_at
             FROM participant_targets WHERE target_name = ?1 ORDER BY participant_id ASC, rowid ASC"
        } else {
            "SELECT id, recording_id, participant_id, session_id, target_name, task_type, raw_value, numeric_value, class_label, condition_name, label_source, threshold_rule, updated_at
             FROM participant_targets ORDER BY participant_id ASC, rowid ASC"
        };
        let mut stmt = self.conn.prepare(sql)?;
        let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<ParticipantTargetRow> {
            Ok(ParticipantTargetRow {
                id: r.get(0)?,
                recording_id: r.get(1)?,
                participant_id: r.get(2)?,
                session_id: r.get(3)?,
                target_name: r.get(4)?,
                task_type: r.get(5)?,
                raw_value: r.get(6)?,
                numeric_value: r.get(7)?,
                class_label: r.get(8)?,
                condition_name: r.get(9)?,
                label_source: r.get(10)?,
                threshold_rule: r.get(11)?,
                updated_at: r.get(12)?,
            })
        };
        if let Some(name) = target_name {
            for r in stmt.query_map(params![name], map_row)? {
                out.push(r?);
            }
        } else {
            for r in stmt.query_map([], map_row)? {
                out.push(r?);
            }
        }
        Ok(out)
    }

    pub fn clear_participant_target(&self, recording_id: &str, target_name: &str) -> Result<(), CoreStorageError> {
        self.conn.execute(
            "DELETE FROM participant_targets WHERE recording_id = ?1 AND target_name = ?2",
            params![recording_id, target_name],
        )?;
        Ok(())
    }

    pub fn upsert_ai_session(&self, input: &AiSessionInput) -> Result<(), CoreStorageError> {
        self.conn.execute(
            "INSERT INTO ai_sessions (id, title, scope_key, workspace_path, recording_id, participant_id, session_id, analysis_revision, model_name, execution_mode, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                scope_key = excluded.scope_key,
                analysis_revision = excluded.analysis_revision,
                model_name = excluded.model_name,
                execution_mode = excluded.execution_mode,
                updated_at = excluded.updated_at",
            params![
                input.id,
                input.title,
                input.scope_key,
                input.workspace_path,
                input.recording_id,
                input.participant_id,
                input.session_id,
                input.analysis_revision,
                input.model_name,
                input.execution_mode,
                input.created_at,
                input.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn append_ai_message(&self, input: &AiMessageInput) -> Result<(), CoreStorageError> {
        self.conn.execute(
            "INSERT INTO ai_messages (id, session_id, role, status, raw_prompt, response_markdown, structured_json, evidence_packet_sha256, scope_key, model_name, execution_mode, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                input.id,
                input.session_id,
                input.role,
                input.status,
                input.raw_prompt,
                input.response_markdown,
                input.structured_json,
                input.evidence_packet_sha256,
                input.scope_key,
                input.model_name,
                input.execution_mode,
                input.created_at,
            ],
        )?;
        self.conn.execute(
            "UPDATE ai_sessions SET updated_at = ?2 WHERE id = ?1",
            params![input.session_id, input.created_at],
        )?;
        Ok(())
    }

    pub fn list_ai_sessions(&self) -> Result<Vec<AiSessionRow>, CoreStorageError> {
        let mut stmt = self.conn.prepare(
            "SELECT id, title, scope_key, workspace_path, recording_id, participant_id, session_id, analysis_revision, model_name, execution_mode, created_at, updated_at
             FROM ai_sessions ORDER BY updated_at DESC, rowid DESC LIMIT 60",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(AiSessionRow {
                id: r.get(0)?,
                title: r.get(1)?,
                scope_key: r.get(2)?,
                workspace_path: r.get(3)?,
                recording_id: r.get(4)?,
                participant_id: r.get(5)?,
                session_id: r.get(6)?,
                analysis_revision: r.get(7)?,
                model_name: r.get(8)?,
                execution_mode: r.get(9)?,
                created_at: r.get(10)?,
                updated_at: r.get(11)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn load_ai_session(&self, session_id: &str) -> Result<Option<(AiSessionRow, Vec<AiMessageRow>)>, CoreStorageError> {
        let session = self
            .conn
            .query_row(
                "SELECT id, title, scope_key, workspace_path, recording_id, participant_id, session_id, analysis_revision, model_name, execution_mode, created_at, updated_at
                 FROM ai_sessions WHERE id = ?1",
                params![session_id],
                |r| {
                    Ok(AiSessionRow {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        scope_key: r.get(2)?,
                        workspace_path: r.get(3)?,
                        recording_id: r.get(4)?,
                        participant_id: r.get(5)?,
                        session_id: r.get(6)?,
                        analysis_revision: r.get(7)?,
                        model_name: r.get(8)?,
                        execution_mode: r.get(9)?,
                        created_at: r.get(10)?,
                        updated_at: r.get(11)?,
                    })
                },
            )
            .optional()?;
        let Some(session) = session else {
            return Ok(None);
        };
        let mut stmt = self.conn.prepare(
            "SELECT id, session_id, role, status, raw_prompt, response_markdown, structured_json, evidence_packet_sha256, scope_key, model_name, execution_mode, created_at
             FROM ai_messages WHERE session_id = ?1 ORDER BY rowid ASC",
        )?;
        let msgs = stmt
            .query_map(params![session_id], |r| {
                Ok(AiMessageRow {
                    id: r.get(0)?,
                    session_id: r.get(1)?,
                    role: r.get(2)?,
                    status: r.get(3)?,
                    raw_prompt: r.get(4)?,
                    response_markdown: r.get(5)?,
                    structured_json: r.get(6)?,
                    evidence_packet_sha256: r.get(7)?,
                    scope_key: r.get(8)?,
                    model_name: r.get(9)?,
                    execution_mode: r.get(10)?,
                    created_at: r.get(11)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Some((session, msgs)))
    }

    pub fn delete_ai_session(&self, session_id: &str) -> Result<(), CoreStorageError> {
        self.conn.execute("DELETE FROM ai_sessions WHERE id = ?1", params![session_id])?;
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatisticsRunInput {
    pub id: String,
    pub recording_id: String,
    pub source_recording_sha256: String,
    pub feature_name: String,
    pub method: String,
    pub alpha: f64,
    pub correction: String,
    pub result_status: String,
    pub manifest_json: String,
    pub eda_json: String,
    pub correlation_json: String,
    pub test_result_json: String,
    pub inputs: Vec<(String, String, String, i64)>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatisticsArtifactInput {
    pub id: String,
    pub run_id: String,
    pub format: String,
    pub artifact_path: String,
    pub sha256: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatisticsRunSummary {
    pub id: String,
    pub recording_id: String,
    pub source_recording_sha256: String,
    pub feature_name: String,
    pub method: String,
    pub result_status: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatisticsArtifactRow {
    pub id: String,
    pub run_id: String,
    pub format: String,
    pub artifact_path: String,
    pub sha256: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatisticsRunBundle {
    pub summary: StatisticsRunSummary,
    pub manifest_json: String,
    pub eda_json: String,
    pub correlation_json: String,
    pub test_result_json: String,
    pub artifacts: Vec<StatisticsArtifactRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LabelImportInput {
    pub id: String,
    pub source_path: String,
    pub source_sha256: String,
    pub target_column: String,
    pub task_type: String,
    pub matched_count: i64,
    pub unmatched_count: i64,
    pub duplicate_count: i64,
    pub audit_json: String,
    pub imported_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParticipantTargetInput {
    pub id: String,
    pub recording_id: String,
    pub participant_id: String,
    pub session_id: String,
    pub target_name: String,
    pub task_type: String,
    pub raw_value: String,
    pub numeric_value: Option<f64>,
    pub class_label: Option<String>,
    pub condition_name: Option<String>,
    pub label_source: String,
    pub threshold_rule: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParticipantTargetRow {
    pub id: String,
    pub recording_id: String,
    pub participant_id: String,
    pub session_id: String,
    pub target_name: String,
    pub task_type: String,
    pub raw_value: String,
    pub numeric_value: Option<f64>,
    pub class_label: Option<String>,
    pub condition_name: Option<String>,
    pub label_source: String,
    pub threshold_rule: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiSessionInput {
    pub id: String,
    pub title: String,
    pub scope_key: String,
    pub workspace_path: String,
    pub recording_id: String,
    pub participant_id: String,
    pub session_id: String,
    pub analysis_revision: String,
    pub model_name: String,
    pub execution_mode: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiSessionRow {
    pub id: String,
    pub title: String,
    pub scope_key: String,
    pub workspace_path: String,
    pub recording_id: String,
    pub participant_id: String,
    pub session_id: String,
    pub analysis_revision: String,
    pub model_name: String,
    pub execution_mode: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiMessageInput {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub status: String,
    pub raw_prompt: String,
    pub response_markdown: String,
    pub structured_json: String,
    pub evidence_packet_sha256: String,
    pub scope_key: String,
    pub model_name: String,
    pub execution_mode: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiMessageRow {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub status: String,
    pub raw_prompt: String,
    pub response_markdown: String,
    pub structured_json: String,
    pub evidence_packet_sha256: String,
    pub scope_key: String,
    pub model_name: String,
    pub execution_mode: String,
    pub created_at: String,
}
