use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::{Component, Path, PathBuf};

use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use thiserror::Error;

const INIT_SQL: &str = include_str!("../migrations/001_init.sql");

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
            "participants" | "sessions" | "recordings" | "channels" | "events"
            | "processing_runs" | "epochs" | "labels" | "features" | "models"
            | "predictions" | "audit_logs" => table,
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

    pub fn connection(&self) -> &Connection {
        &self.conn
    }
}
