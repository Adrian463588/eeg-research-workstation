use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use eeg_workstation_core::acquisition::{DeferredHardwareAdapter, LiveAcquisitionAdapter};
use eeg_workstation_core::inference::RESEARCH_DISCLAIMER;
use eeg_workstation_core::jobs::{JobAccepted, JobManager, JobSnapshot};
use eeg_workstation_core::sidecar::{resolve_sidecar_paths_from, SidecarError, SidecarRunner};
use eeg_workstation_core::storage::{
    sha256_file, ChannelRecord, EventRecord, FeatureSetInput, LabelImportInput, ModelInput,
    ParticipantTargetInput, ProcessingRunInput, RecordingBundleInput, ResearchDb,
    StatisticsArtifactInput, StatisticsRunInput,
};
use serde_json::{json, Value};
use tauri::Emitter;

mod ai;
mod qeeg;

#[derive(Default)]
struct AppState {
    jobs: Arc<JobManager>,
    ai_cancels: Arc<std::sync::Mutex<std::collections::HashMap<String, Arc<AtomicBool>>>>,
}

fn unix_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn utc_timestamp_iso() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let sod = secs.rem_euclid(86_400);
    // Howard Hinnant civil-from-days algorithm (zero extra crates)
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = mp + if mp < 10 { 3 } else { -9 };
    let yr = y + if m <= 2 { 1 } else { 0 };
    let hh = sod / 3600;
    let mm = (sod % 3600) / 60;
    let ss = sod % 60;
    format!("{yr:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}Z")
}

fn is_protected_install_dir(dir: &Path) -> bool {
    let normalized = display_local_path(dir).to_ascii_lowercase().replace('/', "\\");
    if normalized.contains(r"\program files\")
        || normalized.ends_with(r"\program files")
        || normalized.contains(r"\program files (x86)\")
        || normalized.ends_with(r"\program files (x86)")
        || normalized.contains(r"\windows\")
    {
        return true;
    }
    for env_key in ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "SystemRoot"] {
        if let Ok(val) = std::env::var(env_key) {
            let prefix = val.trim().to_ascii_lowercase().replace('/', "\\");
            if !prefix.is_empty() && (normalized == prefix || normalized.starts_with(&format!("{prefix}\\"))) {
                return true;
            }
        }
    }
    false
}

fn dir_is_writable(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    let probe = dir.join(format!(".eeg_ws_probe_{}", std::process::id()));
    match fs::OpenOptions::new().write(true).create_new(true).open(&probe) {
        Ok(file) => {
            drop(file);
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

fn resolve_workspace_root_with(
    env_root: Option<&str>,
    exe_dir: &Path,
    cwd: Option<&Path>,
    local_app_data: Option<&Path>,
    writable_check: &dyn Fn(&Path) -> bool,
) -> PathBuf {
    if let Some(raw) = env_root {
        let p = PathBuf::from(raw);
        if p.exists() {
            return p;
        }
    }
    if exe_dir.join("resources").join("python").exists() {
        if !is_protected_install_dir(exe_dir) && writable_check(exe_dir) {
            return exe_dir.to_path_buf();
        }
        if let Some(lad) = local_app_data {
            return lad.join("org.eegresearch.workstation").join("workspace");
        }
    }
    for ancestor in exe_dir.ancestors() {
        if ancestor.join("AGENTS.md").exists() && ancestor.join("python").join("eeg_worker").exists() {
            return ancestor.to_path_buf();
        }
    }
    if let Some(cwd_path) = cwd {
        for ancestor in cwd_path.ancestors() {
            if ancestor.join("AGENTS.md").exists() {
                return ancestor.to_path_buf();
            }
        }
        if !is_protected_install_dir(cwd_path) && writable_check(cwd_path) {
            return cwd_path.to_path_buf();
        }
    }
    if let Some(lad) = local_app_data {
        return lad.join("org.eegresearch.workstation").join("workspace");
    }
    PathBuf::from(".")
}

fn workspace_root() -> PathBuf {
    let env_root = std::env::var("EEG_WORKSPACE_ROOT").ok();
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."));
    let cwd = std::env::current_dir().ok();
    let local_app_data = std::env::var_os("LOCALAPPDATA")
        .or_else(|| std::env::var_os("XDG_DATA_HOME"))
        .map(PathBuf::from);
    let root = resolve_workspace_root_with(
        env_root.as_deref(),
        &exe_dir,
        cwd.as_deref(),
        local_app_data.as_deref(),
        &dir_is_writable,
    );
    if !root.exists() {
        let _ = fs::create_dir_all(&root);
    }
    root
}

fn open_db(root: &Path) -> Result<ResearchDb, String> {
    ResearchDb::open(&root.join("database").join("research.sqlite")).map_err(|e| e.to_string())
}

fn make_runner(root: &Path) -> SidecarRunner {
    SidecarRunner::new(resolve_sidecar_paths_from(root))
}

fn canonical_fif_for(root: &Path, recording_id: &str) -> String {
    root.join("data")
        .join("processed")
        .join(recording_id)
        .join("canonical_raw.fif")
        .to_string_lossy()
        .to_string()
}

fn register_python_import_in_db(db: &mut ResearchDb, root: &Path, val: &Value, created_at: &str) -> Result<(), String> {
    let rec_id = val["recording_id"].as_str().unwrap_or("rec-unknown").to_string();
    let part_id = val["participant_id"].as_str().unwrap_or("sub-001").to_string();
    let consent_ref = val["consent_ref"].as_str().unwrap_or("").to_string();
    let protocol_name = val["protocol_name"].as_str().unwrap_or("Stroop Cognitive Stress Protocol").to_string();
    let raw_abs = val["raw_copy_path"].as_str().unwrap_or("");
    let raw_rel = Path::new(raw_abs)
        .strip_prefix(root)
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|_| raw_abs.to_string());

    let channels: Vec<ChannelRecord> = val["channels"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .enumerate()
                .map(|(i, c)| ChannelRecord {
                    ch_index: c["index"].as_i64().unwrap_or(i as i64),
                    name: c["name"].as_str().unwrap_or("EEG").to_string(),
                    ch_type: c["ch_type"].as_str().unwrap_or("eeg").to_string(),
                    unit: "µV".to_string(),
                    montage: "10-20".to_string(),
                    is_bad: c["is_bad"].as_bool().unwrap_or(false),
                })
                .collect()
        })
        .unwrap_or_default();

    let events: Vec<EventRecord> = val["events"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|e| EventRecord {
                    onset_s: e["onset_s"].as_f64().unwrap_or(0.0),
                    duration_s: e["duration_s"].as_f64().unwrap_or(1.0),
                    code: e["description"].as_str().unwrap_or("Event").to_string(),
                    description: e["description"].as_str().unwrap_or("Event").to_string(),
                })
                .collect()
        })
        .unwrap_or_default();

    db.register_imported_recording(&RecordingBundleInput {
        participant_id: part_id,
        consent_ref,
        session_id: format!("ses-{rec_id}"),
        protocol_name,
        recording_id: rec_id,
        raw_rel_path: raw_rel,
        format: val["format"].as_str().unwrap_or("edf").to_string(),
        sha256: val["sha256"].as_str().unwrap_or("").to_string(),
        sfreq_hz: val["sfreq_hz"].as_f64().unwrap_or(256.0),
        duration_s: val["duration_s"].as_f64().unwrap_or(0.0),
        channels,
        events,
        created_at: created_at.to_string(),
    })
    .map_err(|e| e.to_string())
}

fn spawn_background_job<F>(
    app: tauri::AppHandle,
    jobs: Arc<JobManager>,
    kind: &str,
    work_fn: F,
) -> JobAccepted
where
    F: FnOnce(&str, &Arc<AtomicBool>, &dyn Fn(&str, u64, u64, &str)) -> Result<(Value, Vec<String>, Value), (String, String)>
        + Send
        + 'static,
{
    let (accepted, cancel_flag) = jobs.submit(kind);
    let job_id = accepted.job_id.clone();

    std::thread::Builder::new()
        .name(format!("eeg-job-{job_id}"))
        .spawn(move || {
            jobs.mark_running(&job_id);
            let _ = app.emit(
                "job-progress",
                json!({ "job_id": job_id, "status": "running", "stage": "starting", "completed_units": 0, "total_units": 1, "message": "Starting background worker..." }),
            );

            let jobs_ref = Arc::clone(&jobs);
            let app_ref = app.clone();
            let job_id_ref = job_id.clone();
            let emit_fn = move |stage: &str, completed: u64, total: u64, message: &str| {
                if let Some(prog) = jobs_ref.update_progress(&job_id_ref, stage, completed, total, message) {
                    let _ = app_ref.emit(
                        "job-progress",
                        json!({
                            "job_id": prog.job_id,
                            "status": "running",
                            "stage": prog.stage,
                            "completed_units": prog.completed_units,
                            "total_units": prog.total_units,
                            "message": prog.message,
                        }),
                    );
                }
            };

            match work_fn(&job_id, &cancel_flag, &emit_fn) {
                Ok((result, artifact_ids, checksums)) => {
                    if let Some(outcome) = jobs.complete(&job_id, result, artifact_ids, checksums) {
                        let _ = app.emit("job-progress", json!({ "job_id": job_id, "status": "completed", "outcome": outcome }));
                    }
                }
                Err((code, msg)) => {
                    if code == "CANCELED" {
                        if let Some(outcome) = jobs.mark_canceled(&job_id, Some(&msg)) {
                            let _ = app.emit("job-progress", json!({ "job_id": job_id, "status": "canceled", "outcome": outcome }));
                        }
                    } else if let Some(outcome) = jobs.fail(&job_id, &code, &msg) {
                        let _ = app.emit("job-progress", json!({ "job_id": job_id, "status": "failed", "outcome": outcome }));
                    }
                }
            }
        })
        .expect("spawn job worker thread");

    accepted
}

fn map_sidecar_err(err: SidecarError) -> (String, String) {
    match err {
        SidecarError::Canceled => ("CANCELED".into(), "Job canceled by user; child worker terminated.".into()),
        SidecarError::Timeout(s) => ("TIMEOUT".into(), format!("Worker exceeded {s}s watchdog timeout and was terminated.")),
        SidecarError::WorkerFailed { code, message } => ("WORKER_ERROR".into(), format!("Exit {code}: {message}")),
        other => ("SIDECAR_ERROR".into(), other.to_string()),
    }
}

#[tauri::command]
async fn get_job_status(state: tauri::State<'_, AppState>, job_id: String) -> Result<Option<JobSnapshot>, String> {
    Ok(state.jobs.get_snapshot(&job_id))
}

#[tauri::command]
async fn cancel_job(state: tauri::State<'_, AppState>, job_id: String) -> Result<bool, String> {
    Ok(state.jobs.request_cancel(&job_id))
}

#[tauri::command]
async fn list_jobs(state: tauri::State<'_, AppState>) -> Result<Vec<JobSnapshot>, String> {
    Ok(state.jobs.list_jobs())
}

fn resolve_local_folder_target(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Folder path is empty.".into());
    }
    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err("UNC network paths are blocked by offline security policy.".into());
    }
    let candidate = Path::new(trimmed);
    if candidate.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("Parent directory traversal ('..') is not allowed.".into());
    }
    let canonical = candidate.canonicalize().map_err(|e| format!("Path not found: {e}"))?;
    let dir = if canonical.is_file() {
        canonical
            .parent()
            .ok_or_else(|| "Cannot resolve parent directory.".to_string())?
            .to_path_buf()
    } else {
        canonical
    };
    if !dir.is_dir() {
        return Err("Target path is not an accessible directory.".into());
    }
    Ok(dir)
}

#[tauri::command]
async fn open_local_folder(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = resolve_local_folder_target(&path)?;
        #[cfg(windows)]
        let program = "explorer.exe";
        #[cfg(not(windows))]
        let program = "xdg-open";
        Command::new(program).arg(display_local_path(&dir)).spawn().map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn display_local_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    #[cfg(windows)]
    {
        raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_string()
    }
    #[cfg(not(windows))]
    {
        raw.into_owned()
    }
}

fn validate_safe_local_path(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim().trim_matches('"').trim_matches('\'');
    if trimmed.is_empty() {
        return Err("Path is empty.".into());
    }
    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err("UNC network paths are blocked by offline security policy.".into());
    }
    let candidate = Path::new(trimmed);
    if candidate.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("Parent directory traversal ('..') is not allowed.".into());
    }
    Ok(candidate.to_path_buf())
}

fn is_symlink_or_reparse(path: &Path) -> bool {
    fs::symlink_metadata(path)
        .map(|meta| meta.file_type().is_symlink())
        .unwrap_or(false)
}

fn workspace_links_file(root: &Path) -> PathBuf {
    root.join("database").join("workspace_links.json")
}

fn read_workspace_links(root: &Path) -> Vec<Value> {
    let file = workspace_links_file(root);
    fs::read_to_string(file)
        .ok()
        .and_then(|txt| serde_json::from_str::<Value>(&txt).ok())
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
}

fn register_workspace_link_in(root: &Path, batch_path: &str, batch_id: &str, workspace_path: &str) -> Result<Value, String> {
    let batch_dir = resolve_local_folder_target(batch_path)?;
    let ws_dir = resolve_local_folder_target(workspace_path)?;
    if is_symlink_or_reparse(&ws_dir) || !ws_dir.join("workspace.json").is_file() {
        return Err("Target workspace does not contain workspace.json.".into());
    }
    let db_dir = root.join("database");
    fs::create_dir_all(&db_dir).map_err(|e| e.to_string())?;
    let ws_display = display_local_path(&ws_dir);
    let batch_display = display_local_path(&batch_dir);

    let mut entries: Vec<Value> = read_workspace_links(root)
        .into_iter()
        .filter(|item| item["workspace_path"].as_str() != Some(ws_display.as_str()))
        .collect();
    let entry = json!({
        "batch_id": batch_id.trim(),
        "batch_path": batch_display,
        "workspace_path": ws_display,
        "linked_at": utc_timestamp_iso(),
    });
    entries.insert(0, entry.clone());
    entries.truncate(50);

    let links_path = workspace_links_file(root);
    let tmp_path = db_dir.join(format!("workspace_links.{}.tmp", std::process::id()));
    let body = serde_json::to_string_pretty(&entries).map_err(|e| e.to_string())?;
    fs::write(&tmp_path, body).map_err(|e| e.to_string())?;
    fs::rename(&tmp_path, &links_path).map_err(|e| e.to_string())?;
    Ok(entry)
}

fn collect_research_children(dir: &Path, out: &mut Vec<(PathBuf, bool)>) {
    if !dir.is_dir() || is_symlink_or_reparse(dir) {
        return;
    }
    if let Ok(read_dir) = fs::read_dir(dir) {
        for item in read_dir.flatten() {
            let p = item.path();
            if p.is_dir()
                && !is_symlink_or_reparse(&p)
                && p.file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.starts_with("research-"))
                    .unwrap_or(false)
            {
                out.push((p, false));
            }
        }
    }
}

fn find_linked_research_workspaces_from(
    root: &Path,
    batch_path: &str,
    known_workspaces: &[String],
) -> Result<Value, String> {
    let batch_dir = resolve_local_folder_target(batch_path)?;
    if is_symlink_or_reparse(&batch_dir) {
        return Err("Symbolic links are not permitted for batch folders.".into());
    }
    let manifest_file = batch_dir.join("batch_manifest.json");
    if !manifest_file.is_file() {
        return Err("Selected folder does not contain batch_manifest.json.".into());
    }
    let manifest_text = fs::read_to_string(&manifest_file).map_err(|e| e.to_string())?;
    let manifest: Value = serde_json::from_str(&manifest_text).map_err(|e| e.to_string())?;
    let batch_id = manifest["batch_id"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            batch_dir
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "batch".into())
        });
    let batch_sha = sha256_file(&manifest_file).map_err(|e| e.to_string())?;
    let batch_display = display_local_path(&batch_dir);

    let mut raw_candidates: Vec<(PathBuf, bool)> = Vec::new();
    for entry in read_workspace_links(root) {
        let same_id = entry["batch_id"].as_str() == Some(batch_id.as_str());
        let same_path = entry["batch_path"]
            .as_str()
            .and_then(|p| Path::new(p).canonicalize().ok())
            .map(|p| p == batch_dir)
            .unwrap_or(false);
        if same_id || same_path {
            if let Some(ws_path) = entry["workspace_path"].as_str() {
                if let Ok(safe) = validate_safe_local_path(ws_path) {
                    raw_candidates.push((safe, true));
                }
            }
        }
    }
    for known in known_workspaces {
        if let Ok(safe) = validate_safe_local_path(known) {
            raw_candidates.push((safe, true));
        }
    }

    if let Some(parent) = batch_dir.parent() {
        collect_research_children(parent, &mut raw_candidates);
        collect_research_children(&parent.join("Research"), &mut raw_candidates);
        collect_research_children(&parent.join("research"), &mut raw_candidates);
        collect_research_children(&parent.join("research-workspaces"), &mut raw_candidates);
        if let Some(grandparent) = parent.parent() {
            collect_research_children(grandparent, &mut raw_candidates);
            collect_research_children(&grandparent.join("Research"), &mut raw_candidates);
            collect_research_children(&grandparent.join("research"), &mut raw_candidates);
        }
    }
    collect_research_children(&root.join("data").join("research-workspaces"), &mut raw_candidates);

    let mut seen: std::collections::HashMap<String, (PathBuf, bool)> = std::collections::HashMap::new();
    for (cand, explicit) in raw_candidates {
        let key_path = cand.canonicalize().unwrap_or_else(|_| cand.clone());
        let key = display_local_path(&key_path).to_lowercase();
        seen.entry(key)
            .and_modify(|e| {
                e.1 = e.1 || explicit;
            })
            .or_insert((cand, explicit));
    }

    let mut valid_matches: Vec<(u128, Value)> = Vec::new();
    let mut recovery_matches: Vec<Value> = Vec::new();

    for (_, (cand, explicit)) in seen {
        if !cand.exists() {
            if explicit {
                let ws_id = cand
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "research-workspace".into());
                recovery_matches.push(json!({
                    "workspace_path": display_local_path(&cand),
                    "workspace_id": ws_id,
                    "batch_id": batch_id,
                    "status": "MISSING",
                    "batch_hash_match": false,
                    "modified_at_ms": 0,
                    "reason": "Previously linked research workspace folder was moved or deleted.",
                }));
            }
            continue;
        }
        if is_symlink_or_reparse(&cand) || !cand.is_dir() {
            continue;
        }
        let canon_cand = cand.canonicalize().unwrap_or(cand);
        let ws_display = display_local_path(&canon_cand);
        let fallback_id = canon_cand
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "research-workspace".into());

        let ws_json_path = canon_cand.join("workspace.json");
        let parsed_ws = fs::read_to_string(&ws_json_path)
            .ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok());
        let Some(ws) = parsed_ws else {
            if explicit {
                recovery_matches.push(json!({
                    "workspace_path": ws_display,
                    "workspace_id": fallback_id,
                    "batch_id": batch_id,
                    "status": "CORRUPT",
                    "batch_hash_match": false,
                    "modified_at_ms": 0,
                    "reason": "workspace.json is missing or unreadable.",
                }));
            }
            continue;
        };

        let ws_batch_id = ws["batch_id"].as_str().unwrap_or("");
        let ws_batch_matches_path = ws["batch_path"]
            .as_str()
            .and_then(|p| Path::new(p).canonicalize().ok())
            .map(|p| p == batch_dir)
            .unwrap_or(false);
        if ws_batch_id != batch_id && !ws_batch_matches_path {
            continue;
        }

        let ws_id = ws["id"].as_str().unwrap_or(&fallback_id).to_string();
        let sqlite_path = canon_cand.join("research.sqlite");
        if !sqlite_path.is_file() {
            recovery_matches.push(json!({
                "workspace_path": ws_display,
                "workspace_id": ws_id,
                "batch_id": batch_id,
                "status": "CORRUPT",
                "batch_hash_match": false,
                "modified_at_ms": 0,
                "reason": "research.sqlite review ledger is missing from this workspace.",
            }));
            continue;
        }

        let modified_at_ms = fs::metadata(&sqlite_path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis())
            .unwrap_or(0);

        let ws_batch_hash = ws["source_hashes"]["batch"].as_str().unwrap_or("");
        if ws_batch_hash != batch_sha {
            recovery_matches.push(json!({
                "workspace_path": ws_display,
                "workspace_id": ws_id,
                "batch_id": batch_id,
                "status": "STALE",
                "batch_hash_match": false,
                "modified_at_ms": modified_at_ms,
                "reason": "Batch manifest checksum changed after this workspace was created.",
            }));
            continue;
        }

        valid_matches.push((
            modified_at_ms,
            json!({
                "workspace_path": ws_display,
                "workspace_id": ws_id,
                "batch_id": batch_id,
                "status": "VALID",
                "batch_hash_match": true,
                "modified_at_ms": modified_at_ms,
            }),
        ));
    }

    valid_matches.sort_by(|a, b| b.0.cmp(&a.0));
    let valid_values: Vec<Value> = valid_matches.into_iter().map(|(_, v)| v).collect();

    let default_dest = if let Some(parent) = batch_dir.parent() {
        let is_output_dir = parent
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| matches!(n.to_ascii_lowercase().as_str(), "output" | "outputs" | "batch_output"))
            .unwrap_or(false);
        if is_output_dir {
            parent
                .parent()
                .map(|gp| gp.join("Research"))
                .unwrap_or_else(|| parent.join("Research"))
        } else {
            parent.join("Research")
        }
    } else {
        root.join("data").join("research-workspaces")
    };

    Ok(json!({
        "batch_id": batch_id,
        "batch_path": batch_display,
        "batch_manifest_sha256": batch_sha,
        "default_destination": display_local_path(&default_dest),
        "valid_matches": valid_values,
        "recovery_matches": recovery_matches,
    }))
}

#[tauri::command]
async fn find_linked_research_workspaces(
    batch_path: String,
    known_workspaces: Option<Vec<String>>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        find_linked_research_workspaces_from(&root, &batch_path, &known_workspaces.unwrap_or_default())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn register_workspace_link(
    batch_path: String,
    batch_id: String,
    workspace_path: String,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        register_workspace_link_in(&root, &batch_path, &batch_id, &workspace_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn resolve_user_manual_path(root: &Path) -> Option<PathBuf> {
    let exe_candidate = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("resources").join("docs").join("EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf")));
    if let Some(p) = exe_candidate {
        if p.is_file() {
            return Some(p);
        }
    }
    let repo_candidate = root.join("docs").join("manual").join("EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf");
    if repo_candidate.is_file() {
        return Some(repo_candidate);
    }
    None
}

#[tauri::command]
async fn get_user_manual_info() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        if let Some(path) = resolve_user_manual_path(&root) {
            let size_bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            let sha256 = sha256_file(&path).map_err(|e| e.to_string())?;
            Ok(json!({
                "exists": true,
                "path": display_local_path(&path),
                "size_bytes": size_bytes,
                "sha256": sha256,
                "version": env!("CARGO_PKG_VERSION"),
            }))
        } else {
            Ok(json!({
                "exists": false,
                "path": display_local_path(&root.join("docs").join("manual").join("EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf")),
                "size_bytes": 0,
                "sha256": Value::Null,
                "version": env!("CARGO_PKG_VERSION"),
            }))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_user_manual() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let path = resolve_user_manual_path(&root).ok_or_else(|| {
            "Bundled PDF User Manual was not found in resources/docs or docs/manual.".to_string()
        })?;
        #[cfg(windows)]
        let program = "explorer.exe";
        #[cfg(not(windows))]
        let program = "xdg-open";
        Command::new(program).arg(display_local_path(&path)).spawn().map_err(|e| e.to_string())?;
        Ok(json!({
            "opened": true,
            "path": display_local_path(&path),
            "version": env!("CARGO_PKG_VERSION"),
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_batch_paths(kind: String) -> Result<Vec<String>, String> {
    let dialog = rfd::AsyncFileDialog::new();
    let files = match kind.as_str() {
        "folder" => dialog.pick_folder().await.into_iter().collect(),
        "labels" => dialog.add_filter("Verified labels", &["csv", "xlsx"]).pick_file().await.into_iter().collect(),
        "research_metadata" => dialog.add_filter("Study metadata", &["csv", "tsv", "xlsx"]).pick_file().await.into_iter().collect(),
        "timeline_sources" => dialog.add_filter("EEG projects and timeline workbooks", &["zip", "rar", "edf", "bdf", "fif", "xlsx", "xls", "csv", "tsv"])
            .pick_files().await.unwrap_or_default(),
        "sources" => dialog.add_filter("EEG recordings, archives and workbooks", &["edf", "bdf", "fif", "zip", "rar", "xlsx"])
            .pick_files().await.unwrap_or_default(),
        _ => return Err("Unknown batch picker type.".into()),
    };
    Ok(files.into_iter().map(|item| item.path().to_string_lossy().into_owned()).collect())
}

fn batch_request_file(root: &Path, kind: &str, request: &Value) -> Result<PathBuf, String> {
    static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let directory = root.join("data").join("batch-requests");
    fs::create_dir_all(&directory).map_err(|err| err.to_string())?;
    let sequence = SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let path = directory.join(format!("{kind}-{}-{}-{sequence}.json", std::process::id(), unix_ms()));
    let payload = serde_json::to_vec(request).map_err(|err| err.to_string())?;
    fs::write(&path, payload).map_err(|err| err.to_string())?;
    Ok(path)
}

#[tauri::command]
async fn scan_batch_sources(sources: Vec<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let request = batch_request_file(&root, "scan", &json!(sources))?;
        let result = make_runner(&root).run_subcommand(&["batch-scan", "--request", &request.to_string_lossy()]);
        let _ = fs::remove_file(request);
        result.map_err(|err| err.to_string())
    }).await.map_err(|err| err.to_string())?
}

#[tauri::command]
async fn start_batch_job(app: tauri::AppHandle, state: tauri::State<'_, AppState>, request: Value) -> Result<JobAccepted, String> {
    let root = workspace_root();
    Ok(spawn_background_job(app, Arc::clone(&state.jobs), "batch", move |id, cancel, emit| {
        let request_file = batch_request_file(&root, id, &request).map_err(|err| ("BATCH_IO".into(), err))?;
        let result = make_runner(&root).run_subcommand_with_events(
            &["batch-run", "--request", &request_file.to_string_lossy()], Duration::from_secs(14_400), cancel,
            &mut |event| emit(event["stage"].as_str().unwrap_or("batch"),
                event["completed"].as_u64().unwrap_or(0), event["total"].as_u64().unwrap_or(1),
                event["message"].as_str().unwrap_or("Processing batch")),
        );
        let _ = fs::remove_file(request_file);
        result.map(|value| (value, vec![], json!({}))).map_err(map_sidecar_err)
    }))
}

#[tauri::command]
async fn research_command(request: Value) -> Result<Value, String> {
    let action = request["action"].as_str().unwrap_or_default();
    if !matches!(action, "overview" | "metadata" | "clinical_score" | "qc" | "qc_many" | "catalog" | "trajectory" |
        "result" | "figure" | "table" | "review_report" | "timeline_workbook" | "timeline_markers" |
        "timeline_review" | "timeline_open" | "timeline_candidates") {
        return Err("Unknown interactive research action.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let path = batch_request_file(&root, "research", &request)?;
        let result = make_runner(&root).run_subcommand(&["research-command", "--request", &path.to_string_lossy()]);
        let _ = fs::remove_file(path);
        result.map_err(|err| err.to_string())
    }).await.map_err(|err| err.to_string())?
}

#[tauri::command]
async fn start_research_job(app: tauri::AppHandle, state: tauri::State<'_, AppState>, mut request: Value) -> Result<JobAccepted, String> {
    if !matches!(request["action"].as_str(), Some("create" | "run" | "share" | "dataset_unlabeled" | "experiment_overview"
        | "experiment_export" | "external_predict" | "experiment_training_dataset" | "timeline_discover" | "timeline_signal" | "timeline_segments")) {
        return Err("Unknown background research action.".into());
    }
    let root = workspace_root();
    Ok(spawn_background_job(app, Arc::clone(&state.jobs), "research", move |id, cancel, emit| {
        let dataset = (request["action"].as_str() == Some("experiment_training_dataset")).then(|| {
            root.join("data").join("datasets").join(format!("snapshot-{:020}-{id}", unix_ms()))
        });
        if let Some(folder) = &dataset {
            request["output"] = json!(folder.to_string_lossy());
        }
        let path = batch_request_file(&root, id, &request).map_err(|err| ("RESEARCH_IO".into(), err))?;
        let result = make_runner(&root).run_subcommand_with_events(
            &["research-command", "--request", &path.to_string_lossy()], Duration::from_secs(7_200), cancel,
            &mut |event| emit(event["stage"].as_str().unwrap_or("research"),
                event["completed"].as_u64().unwrap_or(0), event["total"].as_u64().unwrap_or(1),
                event["message"].as_str().unwrap_or("Processing reviewed EEG evidence")),
        );
        let _ = fs::remove_file(path);
        let value = result.map_err(map_sidecar_err)?;
        if let Some(folder) = dataset {
            fs::write(folder.join("outcome.tmp"), value.to_string())
                .and_then(|_| fs::rename(folder.join("outcome.tmp"), folder.join("outcome.json")))
                .map_err(|err| ("DATASET_IO".into(), err.to_string()))?;
        }
        Ok((value, vec![], json!({})))
    }))
}

#[tauri::command]
async fn open_batch_result(folder: String, report: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(folder).canonicalize().map_err(|err| err.to_string())?;
        if !root.join("batch_manifest.json").is_file() {
            return Err("Choose a batch result folder.".into());
        }
        let target = if report { root.join("batch_report.html") } else { root };
        if !target.exists() {
            return Err("The batch report is unavailable.".into());
        }
        #[cfg(windows)]
        let program = "explorer.exe";
        #[cfg(not(windows))]
        let program = "xdg-open";
        Command::new(program).arg(display_local_path(&target)).spawn().map_err(|err| err.to_string())?;
        Ok(())
    }).await.map_err(|err| err.to_string())?
}

#[tauri::command]
async fn pick_eeg_file() -> Result<Option<String>, String> {
    let picked = rfd::AsyncFileDialog::new()
        .add_filter(
            "EEG Recordings & Archives",
            &["edf", "bdf", "vhdr", "set", "fif", "csv", "tsv", "xlsx", "dat", "rar", "zip"],
        )
        .pick_file()
        .await;
    Ok(picked.map(|fh| fh.path().to_string_lossy().to_string()))
}

#[tauri::command]
async fn stage_recording_archive(archive_path: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let staging = root.join("data").join("samples").join("archives");
        make_runner(&root)
            .run_subcommand(&["stage-recording-archive", "--archive", &archive_path, "--output", &staging.to_string_lossy()])
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn workspace_diagnostics() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let tables = db.list_tables().map_err(|e| e.to_string())?;
        let sidecar = resolve_sidecar_paths_from(&root);
        let p2 = DeferredHardwareAdapter::default().probe_stream();
        Ok(json!({
            "workspaceRoot": root.to_string_lossy(),
            "pythonExe": sidecar.python_exe.to_string_lossy(),
            "pythonRoot": sidecar.python_root.to_string_lossy(),
            "sqliteTables": tables,
            "recordingsCount": db.count_rows("recordings").unwrap_or(0),
            "processingRunsCount": db.count_rows("processing_runs").unwrap_or(0),
            "modelsCount": db.count_rows("models").unwrap_or(0),
            "offlineMode": true,
            "liveHardwareStatus": format!("{p2:?}"),
            "disclaimer": RESEARCH_DISCLAIMER,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn sidecar_health() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        make_runner(&root).health().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn probe_file(source_path: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        make_runner(&root)
            .run_subcommand(&["probe", "--path", &source_path])
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_partial_recording(
    source_path: String,
    expected_sha256: String,
    reviewer: String,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let workspace = root.join("data");
        make_runner(&root)
            .run_subcommand(&[
                "save-partial-recording",
                "--source",
                &source_path,
                "--workspace",
                &workspace.to_string_lossy(),
                "--expected-sha256",
                &expected_sha256,
                &format!("--reviewer={reviewer}"),
            ])
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn import_recording(
    source_path: String,
    participant_id: String,
    consent_ref: Option<String>,
    protocol_name: Option<String>,
    mapping_json: Option<String>,
    allow_partial: Option<bool>,
    partial_reviewer: Option<String>,
    expected_sha256: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let data_dir = root.join("data");
        let rec_id = format!("rec-{}", unix_ms());
        let consent = consent_ref.unwrap_or_default();
        let protocol = protocol_name.unwrap_or_else(|| "Unspecified protocol".into());

        let mut args = vec![
            "import-recording".to_string(),
            "--source".into(),
            source_path,
            "--workspace".into(),
            data_dir.to_string_lossy().to_string(),
            "--participant".into(),
            participant_id,
            "--consent-ref".into(),
            consent,
            "--protocol-name".into(),
            protocol,
            "--recording-id".into(),
            rec_id,
        ];
        if let Some(m) = mapping_json {
            args.push("--mapping-json".into());
            args.push(m);
        }
        if allow_partial == Some(true) {
            args.push("--allow-partial".into());
            if let Some(reviewer) = partial_reviewer {
                args.push(format!("--partial-reviewer={reviewer}"));
            }
            if let Some(sha) = expected_sha256 {
                args.push(format!("--expected-sha256={sha}"));
            }
        }
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let val = make_runner(&root)
            .run_subcommand(&arg_refs)
            .map_err(|e| e.to_string())?;

        let mut db = open_db(&root)?;
        register_python_import_in_db(&mut db, &root, &val, &utc_timestamp_iso())?;
        Ok(val)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_recordings() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let rows = db.list_recordings().map_err(|e| e.to_string())?;
        Ok(json!(rows))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn load_recording_session(recording_id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let bundle = db
            .load_recording_session(&recording_id)
            .map_err(|e| e.to_string())?;
        match bundle {
            Some(b) => {
                let canon = canonical_fif_for(&root, &b.summary.recording_id);
                let preprocessing = b.latest_run.as_ref().and_then(|run| {
                    let path = Path::new(&run.output_path).with_file_name("preprocessing_result.json");
                    let bytes = fs::read(path).ok()?;
                    let mut result: Value = serde_json::from_slice(&bytes).ok()?;
                    if result["recording_id"].as_str() != Some(b.summary.recording_id.as_str())
                        || result["epochs_fif_path"].as_str() != Some(run.output_path.as_str())
                    {
                        return None;
                    }
                    result["processing_run_id"] = json!(run.id);
                    Some(result)
                });
                Ok(json!({
                    "summary": b.summary,
                    "channels": b.channels,
                    "events": b.events,
                    "latest_run": b.latest_run,
                    "latest_feature": b.latest_feature,
                    "preprocessing": preprocessing,
                    "canonical_raw_path": canon,
                }))
            }
            None => Err(format!("Recording '{recording_id}' not found in SQLite")),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_signal_window(
    fif_path: String,
    start_s: f64,
    duration_s: f64,
    montage: Option<String>,
    bad_channels: Option<Vec<String>>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let start_str = start_s.to_string();
        let dur_str = duration_s.to_string();
        let montage_str = montage.unwrap_or_else(|| "10-20 Standard".into());
        let bads_json = serde_json::to_string(&bad_channels.unwrap_or_default()).unwrap_or_else(|_| "[]".into());
        make_runner(&root)
            .run_subcommand(&[
                "window",
                "--fif",
                &fif_path,
                "--start",
                &start_str,
                "--duration",
                &dur_str,
                "--buckets",
                "400",
                "--montage",
                &montage_str,
                "--bads-json",
                &bads_json,
            ])
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn compute_psd(fif_path: String, fmax_hz: Option<f64>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let fmax_str = fmax_hz.unwrap_or(45.0).to_string();
        make_runner(&root)
            .run_subcommand(&["psd", "--fif", &fif_path, "--fmax", &fmax_str])
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn set_channel_bad(recording_id: String, channel_name: String, is_bad: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        db.set_channel_bad(&recording_id, &channel_name, is_bad)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn add_event_annotation(
    recording_id: String,
    onset_s: f64,
    duration_s: f64,
    code: String,
    description: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        db.add_event_annotation(
            &recording_id,
            onset_s,
            duration_s,
            &code,
            &description,
            &utc_timestamp_iso(),
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn start_preprocessing_job(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    raw_fif: String,
    recording_id: String,
    config_json: String,
) -> Result<JobAccepted, String> {
    let accepted = spawn_background_job(app, Arc::clone(&state.jobs), "preprocess", move |_, cancel_flag, emit| {
        let root = workspace_root();
        let run_id = format!("run-{recording_id}-{}", unix_ms());
        let out_dir = root.join("data").join("processed").join(&recording_id).join(&run_id);
        let out_str = out_dir.to_string_lossy().to_string();
        let runner = make_runner(&root);
        let val = runner
            .run_subcommand_with_events(
                &[
                    "preprocess",
                    "--raw-fif",
                    &raw_fif,
                    "--output-dir",
                    &out_str,
                    "--recording-id",
                    &recording_id,
                    "--config-json",
                    &config_json,
                    "--save-cleaned",
                ],
                Duration::from_secs(900),
                cancel_flag,
                &mut |evt| {
                    let stage = evt["stage"].as_str().unwrap_or("preprocess");
                    let completed = evt["completed"].as_u64().unwrap_or(1);
                    let total = evt["total"].as_u64().unwrap_or(7);
                    let msg = evt["message"].as_str().unwrap_or("Processing...");
                    emit(stage, completed, total, msg);
                },
            )
            .map_err(map_sidecar_err)?;

        let ep_fif = val["epochs_fif_path"].as_str().unwrap_or_default().to_string();
        let npy_sha = val["npy_sha256"].as_str().unwrap_or_default().to_string();
        let time_intervals = val["manifest"]["time_intervals_s"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .enumerate()
                    .map(|(idx, pair)| {
                        let t0 = pair[0].as_f64().unwrap_or(0.0);
                        let t1 = pair[1].as_f64().unwrap_or(t0 + 2.0);
                        let n_samp = val["epochs_shape"][2].as_i64().unwrap_or(512);
                        (idx as i64, t0, t1, n_samp, true)
                    })
                    .collect()
            })
            .unwrap_or_default();

        let mut db = open_db(&root).map_err(|e| ("SQLITE_ERROR".into(), e))?;
        db.record_processing_run(&ProcessingRunInput {
            id: run_id.clone(),
            recording_id: recording_id.clone(),
            params_json: config_json,
            qc_summary_json: val["qc_summary"].to_string(),
            qc_passed: val["qc_summary"]["qc_passed"].as_bool().unwrap_or(true),
            pipeline_version: val["manifest"]["pipeline_version"].as_str().unwrap_or("1.0.0").into(),
            lib_versions_json: json!({ "mne": val["manifest"]["mne_version"] }).to_string(),
            output_path: ep_fif.clone(),
            epoch_intervals: time_intervals,
            created_at: utc_timestamp_iso(),
        })
        .map_err(|e| ("SQLITE_ERROR".into(), e.to_string()))?;

        let mut enriched = val;
        if let Some(obj) = enriched.as_object_mut() {
            obj.insert("processing_run_id".into(), Value::String(run_id.clone()));
        }
        Ok((enriched, vec![run_id, ep_fif], json!({ "npy_sha256": npy_sha })))
    });
    Ok(accepted)
}

#[tauri::command]
async fn export_clean_eeg(
    recording_id: String,
    processing_run_id: String,
) -> Result<Option<Value>, String> {
    let root = workspace_root();
    let lookup_root = root.clone();
    let (recording_id, processing_run_id, epochs_path, source_sha256) = tauri::async_runtime::spawn_blocking(move || {
        let db = open_db(&lookup_root)?;
        let bundle = db.load_recording_session(&recording_id).map_err(|e| e.to_string())?
            .ok_or_else(|| "Recording not found in the workspace.".to_string())?;
        let run = bundle.latest_run
            .filter(|run| run.id == processing_run_id && run.qc_passed)
            .ok_or_else(|| "Select a recording with a current, QC-passing preprocessing run.".to_string())?;
        Ok::<_, String>((bundle.summary.recording_id, run.id, run.output_path, bundle.summary.sha256))
    }).await.map_err(|e| e.to_string())??;

    let picked = rfd::AsyncFileDialog::new()
        .set_title("Save Clean EEG Package")
        .set_file_name("clean-eeg.zip")
        .add_filter("EEG ZIP package", &["zip"])
        .save_file()
        .await;
    let Some(file) = picked else {
        return Ok(None);
    };
    let mut destination = file.path().to_path_buf();
    if destination.extension().is_none() {
        destination.set_extension("zip");
    }
    tauri::async_runtime::spawn_blocking(move || {
        make_runner(&root).run_subcommand(&[
            "export-clean-eeg", "--epochs-fif", &epochs_path, "--output",
            &destination.to_string_lossy(), "--recording-id", &recording_id,
            "--run-id", &processing_run_id, "--source-sha256", &source_sha256,
        ]).map(Some).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn start_feature_extraction_job(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    epochs_fif: String,
    recording_id: String,
    participant_id: String,
    processing_run_id: String,
    label: Option<i64>,
    stage: Option<String>,
) -> Result<JobAccepted, String> {
    let accepted = spawn_background_job(app, Arc::clone(&state.jobs), "features", move |_, cancel_flag, emit| {
        let root = workspace_root();
        let db = open_db(&root).map_err(|e| ("SQLITE_ERROR".into(), e))?;
        let run = db.load_recording_session(&recording_id)
            .map_err(|e| ("SQLITE_ERROR".into(), e.to_string()))?
            .and_then(|bundle| bundle.latest_run)
            .filter(|run| run.id == processing_run_id && run.output_path == epochs_fif)
            .ok_or_else(|| ("FEATURE_SOURCE_MISMATCH".into(), "Reopen Feature Explorer to use the current preprocessing run.".into()))?;
        let feat_id = format!("feat-{recording_id}-{}", unix_ms());
        let pq_path = root.join("data").join("features").join(format!("{feat_id}.parquet"));
        let pq_str = pq_path.to_string_lossy().to_string();
        let stage_str = stage.unwrap_or_else(|| "unlabeled".into());
        let mut args = vec![
            "extract-features".to_string(),
            "--epochs-fif".into(),
            run.output_path,
            "--output-parquet".into(),
            pq_str.clone(),
            "--recording-id".into(),
            recording_id.clone(),
            "--processing-run-id".into(),
            processing_run_id.clone(),
            "--participant".into(),
            participant_id,
            "--stage".into(),
            stage_str,
            "--export-csv".into(),
        ];
        if let Some(lbl) = label {
            args.push("--label".into());
            args.push(lbl.to_string());
        }
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let val = make_runner(&root)
            .run_subcommand_with_events(&arg_refs, Duration::from_secs(300), cancel_flag, &mut |evt| {
                emit(
                    evt["stage"].as_str().unwrap_or("features"),
                    evt["completed"].as_u64().unwrap_or(1),
                    evt["total"].as_u64().unwrap_or(2),
                    evt["message"].as_str().unwrap_or("Extracting EEG features"),
                );
            })
            .map_err(map_sidecar_err)?;

        let pq_sha = val["parquet_sha256"]
            .as_str()
            .map(|s| s.to_string())
            .unwrap_or_else(|| sha256_file(&pq_path).unwrap_or_default());

        db.record_feature_set(&FeatureSetInput {
            id: feat_id.clone(),
            processing_run_id,
            parquet_path: pq_str,
            feature_schema_json: val["schema_metadata"].to_string(),
            sha256: pq_sha.clone(),
            created_at: utc_timestamp_iso(),
        })
        .map_err(|e| ("SQLITE_ERROR".into(), e.to_string()))?;

        Ok((val, vec![feat_id], json!({ "parquet_sha256": pq_sha })))
    });
    Ok(accepted)
}

#[tauri::command]
async fn inspect_feature_parquet(recording_id: String, processing_run_id: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let bundle = open_db(&root)?
            .load_recording_session(&recording_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Recording not found.".to_string())?;
        let run = bundle.latest_run
            .filter(|run| processing_run_id.as_ref().is_none_or(|id| id == &run.id))
            .ok_or_else(|| "Reopen Feature Explorer to use the current preprocessing run.".to_string())?;
        let feature = bundle.latest_feature.filter(|feature| feature.processing_run_id == run.id)
            .ok_or_else(|| "No Parquet exported for this processing run.".to_string())?;
        let digest = sha256_file(Path::new(&feature.parquet_path))
            .map_err(|e| format!("Could not read the saved Parquet. Export features again. {e}"))?;
        if digest != feature.sha256 {
            return Err("Saved Parquet checksum changed. Export features again.".into());
        }
        let result = make_runner(&root)
            .run_subcommand(&["inspect-features", "--parquet", &feature.parquet_path])
            .map_err(|e| e.to_string())?;
        let metadata = &result["schema_metadata"];
        if metadata["source_recording_id"].as_str().is_some_and(|id| id != recording_id)
            || metadata["processing_run_id"].as_str().is_some_and(|id| id != run.id)
        {
            return Err("Saved Parquet belongs to a different source. Export features again.".into());
        }
        if let Some(expected) = metadata["epochs_fif_sha256"].as_str() {
            let actual = sha256_file(Path::new(&run.output_path))
                .map_err(|e| format!("Could not read the cleaned epochs. Run Auto-Cleaning again. {e}"))?;
            if expected != actual {
                return Err("Cleaned epoch checksum changed. Export features again.".into());
            }
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_study_subjects() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let rows = db.list_study_subjects().map_err(|e| e.to_string())?;
        Ok(json!(rows))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn upsert_subject_label(
    participant_id: String,
    recording_id: String,
    protocol_stage: String,
    pss_score: f64,
    pss_threshold: f64,
) -> Result<i64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let mut db = open_db(&root)?;
        db.upsert_subject_label(
            &participant_id,
            &recording_id,
            &protocol_stage,
            pss_score,
            pss_threshold,
            &utc_timestamp_iso(),
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn inspect_label_file(path: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let clean = path.trim().trim_matches('"').to_string();
        make_runner(&root)
            .run_subcommand(&["inspect-label-file", "--path", &clean])
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_participant_labels(
    label_path: String,
    participant_col: String,
    target_col: String,
    task_type: String,
    session_col: Option<String>,
    recording_col: Option<String>,
    condition_col: Option<String>,
    threshold_cutoff: Option<f64>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let mut db = open_db(&root)?;
        let subjects = db.list_study_subjects().map_err(|e| e.to_string())?;
        let inventory: Vec<Value> = subjects
            .iter()
            .map(|s| {
                json!({
                    "recording_id": s.recording_id,
                    "participant_id": s.participant_id,
                    "session_id": s.session_id,
                })
            })
            .collect();

        let audit_dir = root.join("data").join("labels");
        fs::create_dir_all(&audit_dir).map_err(|e| e.to_string())?;
        let payload_path = audit_dir.join(format!("import-req-{}.json", unix_ms()));
        let req_payload = json!({
            "label_path": label_path.trim().trim_matches('"'),
            "inventory": inventory,
            "participant_col": participant_col,
            "target_col": target_col,
            "task_type": task_type,
            "session_col": session_col,
            "recording_col": recording_col,
            "condition_col": condition_col,
            "threshold_cutoff": threshold_cutoff,
            "output_dir": audit_dir.to_string_lossy(),
        });
        fs::write(&payload_path, req_payload.to_string()).map_err(|e| e.to_string())?;

        let outcome = make_runner(&root)
            .run_subcommand(&["import-labels", "--payload-json", &payload_path.to_string_lossy()])
            .map_err(|e| e.to_string())?;

        let ts = utc_timestamp_iso();
        let audit = &outcome["audit"];
        let mut target_inputs = Vec::new();
        if let Some(arr) = outcome["matched_targets"].as_array() {
            for row in arr {
                let rec_id = row["recording_id"].as_str().unwrap_or_default().to_string();
                let tgt_name = row["target_name"].as_str().unwrap_or(&target_col).to_string();
                target_inputs.push(ParticipantTargetInput {
                    id: format!("pt-{rec_id}-{tgt_name}"),
                    recording_id: rec_id,
                    participant_id: row["participant_id"].as_str().unwrap_or_default().to_string(),
                    session_id: row["session_id"].as_str().unwrap_or_default().to_string(),
                    target_name: tgt_name,
                    task_type: row["task_type"].as_str().unwrap_or(&task_type).to_string(),
                    raw_value: row["raw_value"].as_str().unwrap_or_default().to_string(),
                    numeric_value: row["numeric_value"].as_f64(),
                    class_label: row["class_label"].as_str().map(|s| s.to_string()),
                    condition_name: row["condition_name"].as_str().map(|s| s.to_string()),
                    label_source: row["label_source"].as_str().unwrap_or("csv_import").to_string(),
                    threshold_rule: row["threshold_rule"].as_str().unwrap_or_default().to_string(),
                    updated_at: ts.clone(),
                });
            }
        }
        db.record_label_import_and_targets(
            &LabelImportInput {
                id: format!("imp-{}", unix_ms()),
                source_path: outcome["source_path"].as_str().unwrap_or(&label_path).to_string(),
                source_sha256: outcome["source_sha256"].as_str().unwrap_or_default().to_string(),
                target_column: target_col,
                task_type,
                matched_count: audit["matched_count"].as_i64().unwrap_or(0),
                unmatched_count: audit["unmatched_recording_count"].as_i64().unwrap_or(0)
                    + audit["unmatched_label_count"].as_i64().unwrap_or(0),
                duplicate_count: audit["duplicate_count"].as_i64().unwrap_or(0),
                audit_json: audit.to_string(),
                imported_at: ts,
            },
            &target_inputs,
        )
        .map_err(|e| e.to_string())?;
        Ok(outcome)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_participant_targets(target_name: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let rows = db
            .list_participant_targets(target_name.as_deref())
            .map_err(|e| e.to_string())?;
        Ok(json!(rows))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn clear_participant_target(recording_id: String, target_name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        db.clear_participant_target(&recording_id, &target_name)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn build_dataset_snapshot(
    strategy: Option<String>,
    target_name: Option<String>,
    task_type: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let subjects = db.list_study_subjects().map_err(|e| e.to_string())?;
        let active_target = target_name.filter(|s| !s.trim().is_empty());
        let resolved_task = task_type.unwrap_or_else(|| "binary".into());
        let custom_targets: std::collections::HashMap<String, _> = if let Some(ref tname) = active_target {
            db.list_participant_targets(Some(tname))
                .map_err(|e| e.to_string())?
                .into_iter()
                .map(|r| (r.recording_id.clone(), r))
                .collect()
        } else {
            std::collections::HashMap::new()
        };

        let mut records_payload = Vec::new();
        let mut distinct_parts = std::collections::HashSet::new();
        for s in subjects {
            let resolved_label: Option<Value> = if active_target.is_some() {
                custom_targets.get(&s.recording_id).and_then(|t| {
                    if resolved_task == "regression" {
                        t.numeric_value.map(Value::from)
                    } else if !t.threshold_rule.is_empty() {
                        t.class_label.as_ref().and_then(|c| c.parse::<i64>().ok()).map(Value::from)
                    } else {
                        t.numeric_value.map(|v| Value::from(v as i64))
                    }
                })
            } else {
                let _unused = active_target.as_ref();
                s.label_value.map(Value::from)
            };
            if let (Some(pq), Some(npy), Some(lbl)) = (s.parquet_path, s.epochs_npy_path, resolved_label) {
                if Path::new(&pq).exists() && Path::new(&npy).exists() {
                    distinct_parts.insert(s.participant_id.clone());
                    records_payload.push(json!({
                        "participant_id": s.participant_id,
                        "session_id": s.session_id,
                        "recording_id": s.recording_id,
                        "label": lbl,
                        "parquet_path": pq,
                        "epochs_npy_path": npy,
                    }));
                }
            }
        }
        if distinct_parts.len() < 2 {
            return Err("Participant-grouped snapshot requires at least 2 distinct labeled participants with extracted Parquet features and cleaned epoch tensors.".into());
        }

        let ds_dir = root.join("data").join("datasets").join(format!("snapshot-{:020}", unix_ms()));
        fs::create_dir_all(&ds_dir).map_err(|e| e.to_string())?;
        let rec_file = ds_dir.join("records.json");
        fs::write(&rec_file, serde_json::to_string_pretty(&records_payload).unwrap_or_default())
            .map_err(|e| e.to_string())?;

        let strat = strategy.unwrap_or_else(|| "loso".into());
        let target_arg = active_target.unwrap_or_else(|| "participant_classification".into());
        let mut snapshot = make_runner(&root)
            .run_subcommand(&[
                "build-dataset",
                "--records-json",
                &rec_file.to_string_lossy(),
                "--output-dir",
                &ds_dir.to_string_lossy(),
                "--strategy",
                &strat,
                "--task-type",
                &resolved_task,
                "--target-name",
                &target_arg,
            ])
            .map_err(|e| e.to_string())?;
        snapshot["split_strategy"] = json!(strat);
        snapshot["task_type"] = json!(resolved_task);
        snapshot["target"] = json!(target_arg);
        fs::write(ds_dir.join("outcome.json"), snapshot.to_string()).map_err(|e| e.to_string())?;
        Ok(snapshot)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn load_latest_dataset_snapshot() -> Result<Option<Value>, String> {
    let dir = workspace_root().join("data").join("datasets");
    if !dir.exists() {
        return Ok(None);
    }
    let newest = fs::read_dir(dir).map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .filter(|entry| entry.file_name().to_string_lossy().starts_with("snapshot-"))
        .map(|entry| entry.path().join("outcome.json"))
        .filter(|path| path.is_file())
        .max();
    newest
        .map(|path| fs::read(&path).map_err(|e| e.to_string())
            .and_then(|bytes| serde_json::from_slice(&bytes).map_err(|e| e.to_string())))
        .transpose()
}

#[tauri::command]
async fn list_models() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let mut models = db.list_models().map_err(|e| e.to_string())?;
        for model in &mut models {
            if model.manifest_path.is_empty() {
                let adjacent = Path::new(&model.onnx_path).with_file_name("pipeline_manifest.json");
                if adjacent.is_file() {
                    model.manifest_path = adjacent.to_string_lossy().into_owned();
                }
            }
        }
        Ok(json!(models))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn start_training_job(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    manifest_path: String,
    track: String,
    algorithm: String,
    seed: Option<i64>,
    max_epochs: Option<i64>,
    prefer_cuda: Option<bool>,
) -> Result<JobAccepted, String> {
    if !matches!((track.as_str(), algorithm.as_str()),
        ("classical_ml", "svm_rbf" | "random_forest" | "lda" | "logreg") | ("deep_learning", "eegnet"))
        || !(0..=i64::from(u32::MAX)).contains(&seed.unwrap_or(42))
        || !(1..=200).contains(&max_epochs.unwrap_or(15))
    {
        return Err("Invalid training algorithm, seed, or epoch count.".into());
    }
    let accepted = spawn_background_job(app, Arc::clone(&state.jobs), "train", move |_, cancel_flag, emit| {
        let root = workspace_root();
        let validate = || -> Result<(PathBuf, Value), String> {
            let datasets = root.join("data").join("datasets").canonicalize().map_err(|e| e.to_string())?;
            let path = Path::new(&manifest_path).canonicalize().map_err(|e| e.to_string())?;
            if !path.starts_with(&datasets) || path.file_name().and_then(|name| name.to_str()) != Some("dataset_manifest.json") {
                return Err("Choose a dataset snapshot registered in this workspace.".into());
            }
            let snapshot: Value = serde_json::from_slice(&fs::read(path.with_file_name("outcome.json"))
                .map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
            let registered = snapshot["manifest_path"].as_str().ok_or("Snapshot registration is incomplete.")?;
            if Path::new(registered).canonicalize().map_err(|e| e.to_string())? != path {
                return Err("Dataset snapshot does not match its registration.".into());
            }
            Ok((path, snapshot))
        };
        let (manifest, snapshot) = validate().map_err(|e| ("DATASET_INVALID".into(), e))?;
        let ts_ms = unix_ms();
        let model_dir = root.join("models").join(format!("{algorithm}-{ts_ms}"));
        let seed_str = seed.unwrap_or(42).to_string();
        let ep_str = max_epochs.unwrap_or(15).to_string();
        let mut args = vec![
            "train".to_string(),
            "--manifest".into(),
            manifest.to_string_lossy().into_owned(),
            "--output-dir".into(),
            model_dir.to_string_lossy().to_string(),
            "--track".into(),
            track.clone(),
            "--algorithm".into(),
            algorithm.clone(),
            "--seed".into(),
            seed_str,
            "--epochs".into(),
            ep_str,
        ];
        if prefer_cuda.unwrap_or(false) {
            args.push("--prefer-cuda".into());
        }
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let runner = make_runner(&root);
        let train_res = runner
            .run_subcommand_with_events(&arg_refs, Duration::from_secs(900), cancel_flag, &mut |evt| {
                emit(
                    "training",
                    evt["completed"].as_u64().unwrap_or(0),
                    evt["total"].as_u64().unwrap_or(1),
                    evt["message"].as_str().unwrap_or("Training model..."),
                );
            })
            .map_err(map_sidecar_err)?;

        emit("onnx_export", 0, 1, "Exporting ONNX bundle and verifying CPU parity (<= 1e-5)");
        let onnx_res = runner
            .run_subcommand_with_events(
                &["export-onnx", "--training-dir", &model_dir.to_string_lossy()],
                Duration::from_secs(300),
                cancel_flag,
                &mut |_| {},
            )
            .map_err(map_sidecar_err)?;

        let model_id = format!("mdl-{algorithm}-{ts_ms}");
        let mut metrics = train_res["loso_metrics"].clone();
        if let Some(m) = metrics.as_object_mut() {
            m.insert("device".into(), train_res["device"].clone());
            m.insert("ref_sample_path".into(), train_res["ref_sample_path"].clone());
            m.insert("oof_predictions_path".into(), train_res["oof_predictions_path"].clone());
            m.insert("synthetic".into(), snapshot["synthetic"].clone());
        }
        let onnx_manifest = onnx_res["pipeline_manifest_path"].as_str()
            .ok_or_else(|| ("ONNX_EXPORT_ERROR".into(), "ONNX manifest was not returned.".into()))?;
        let db = open_db(&root).map_err(|e| ("SQLITE_ERROR".into(), e))?;
        db.register_model(&ModelInput {
            id: model_id.clone(),
            model_name: format!("{algorithm}-seed{}", seed.unwrap_or(42)),
            track,
            onnx_path: onnx_res["onnx_path"].as_str().unwrap_or_default().into(),
            manifest_path: onnx_manifest.into(),
            parity_max_diff: onnx_res["max_abs_diff"].as_f64().unwrap_or(1.0),
            loso_metrics_json: metrics.to_string(),
            created_at: utc_timestamp_iso(),
        })
        .map_err(|e| ("SQLITE_ERROR".into(), e.to_string()))?;

        Ok((
            json!({ "model_id": model_id, "training": train_res, "onnx": onnx_res }),
            vec![model_id],
            json!({ "parity_max_diff": onnx_res["max_abs_diff"] }),
        ))
    });
    Ok(accepted)
}

#[tauri::command]
async fn infer_onnx_verify(
    onnx_path: String,
    manifest_path: String,
    simulate_mismatch: bool,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let onnx_p = Path::new(&onnx_path);
        let bundle_dir = onnx_p
            .parent()
            .ok_or_else(|| "Invalid ONNX bundle path".to_string())?;
        let train_dir = bundle_dir
            .parent()
            .ok_or_else(|| "Invalid model training dir".to_string())?;
        let ref_npy = train_dir.join("ref_sample.npy");
        if !ref_npy.exists() {
            return Err("Reference verification sample not found on disk.".into());
        }
        let manifest_text = fs::read_to_string(&manifest_path).map_err(|e| e.to_string())?;
        let manifest_val: Value = serde_json::from_str(&manifest_text).map_err(|e| e.to_string())?;
        let mut ch_order: Vec<String> = manifest_val["channel_order"]
            .as_array()
            .map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect())
            .unwrap_or_default();
        if simulate_mismatch {
            if ch_order.len() >= 2 {
                ch_order.swap(0, 1);
            } else {
                ch_order.clear();
            }
        }
        let ch_json = serde_json::to_string(&ch_order).unwrap_or_else(|_| "[]".into());
        make_runner(&root)
            .run_subcommand(&[
                "infer-verify",
                "--bundle-dir",
                &bundle_dir.to_string_lossy(),
                "--epoch-npy",
                &ref_npy.to_string_lossy(),
                "--channels-json",
                &ch_json,
                "--training-reference",
            ])
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_research_report(
    study_title: String,
    raw_sha256: Option<String>,
    loso_metrics_json: Option<String>,
    predictions_json: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let reports_dir = root.join("reports").join(format!("report-{}", unix_ms()));
        fs::create_dir_all(&reports_dir).map_err(|e| e.to_string())?;
        let loso: Value = loso_metrics_json
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| json!({}));
        let mut preds: Value = predictions_json
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| json!([]));
        if preds.as_array().map(|a| a.is_empty()).unwrap_or(true) {
            if let Some(oof_str) = loso.get("oof_predictions_path").and_then(|v| v.as_str()) {
                let oof_path = Path::new(oof_str);
                if oof_path.exists() {
                    if let Ok(raw) = fs::read_to_string(oof_path) {
                        if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
                            if parsed.is_array() {
                                preds = parsed;
                            }
                        }
                    }
                }
            }
        }
        if preds.as_array().map(|a| a.is_empty()).unwrap_or(true) {
            preds = json!([{
                "epoch_index": 0,
                "recording_id": "study_summary",
                "status": "METRICS_SUMMARY",
                "predicted_label": "",
                "abstain_reason": ""
            }]);
        }
        let payload = json!({
            "output_dir": reports_dir.to_string_lossy(),
            "study_title": study_title,
            "raw_sha256": raw_sha256.unwrap_or_else(|| "workspace_study".into()),
            "pipeline_params": {},
            "loso_metrics": loso,
            "predictions": preds,
        });
        let payload_path = reports_dir.join("report_payload.json");
        fs::write(&payload_path, serde_json::to_string_pretty(&payload).unwrap_or_default())
            .map_err(|e| e.to_string())?;

        make_runner(&root)
            .run_subcommand(&["export-report", "--payload-json", &payload_path.to_string_lossy()])
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn start_eda_correlation_job(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    recording_id: String,
    fif_path: Option<String>,
    sha256: Option<String>,
    feature_parquet: Option<String>,
    method: Option<String>,
    start_s: Option<f64>,
    end_s: Option<f64>,
    bins: Option<u32>,
    bad_channels: Option<Vec<String>>,
) -> Result<JobAccepted, String> {
    let accepted = spawn_background_job(app, Arc::clone(&state.jobs), "eda_correlation", move |_, cancel_flag, emit| {
        let root = workspace_root();
        let resolved_fif = fif_path
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| canonical_fif_for(&root, &recording_id));
        if !Path::new(&resolved_fif).exists() {
            return Err(("MISSING_FILE".into(), format!("Canonical EEG file not found: {resolved_fif}")));
        }

        let rec_sha = sha256
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| sha256_file(Path::new(&resolved_fif)).unwrap_or_default());
        let corr_method = match method.as_deref() {
            Some("spearman") => "spearman".to_string(),
            _ => "pearson".to_string(),
        };
        let bad_json = serde_json::to_string(&bad_channels.unwrap_or_default()).unwrap_or_else(|_| "[]".into());
        let resolved_pq = feature_parquet.filter(|s| !s.trim().is_empty()).or_else(|| {
            let candidate = root.join("data").join("features").join(format!("{recording_id}.parquet"));
            candidate.exists().then(|| candidate.to_string_lossy().to_string())
        });

        let mut eda_args = vec![
            "compute-eda".to_string(),
            "--fif".into(),
            resolved_fif.clone(),
            "--bins".into(),
            bins.unwrap_or(24).clamp(6, 64).to_string(),
            "--bads-json".into(),
            bad_json.clone(),
        ];
        if let Some(s) = start_s {
            eda_args.push("--start".into());
            eda_args.push(s.to_string());
        }
        if let Some(e) = end_s {
            eda_args.push("--end".into());
            eda_args.push(e.to_string());
        }
        if let Some(pq) = resolved_pq {
            eda_args.push("--feature-parquet".into());
            eda_args.push(pq);
        }

        let eda_refs: Vec<&str> = eda_args.iter().map(|s| s.as_str()).collect();
        let eda = make_runner(&root)
            .run_subcommand_with_events(&eda_refs, Duration::from_secs(300), cancel_flag, &mut |evt| {
                emit(
                    evt["stage"].as_str().unwrap_or("eda"),
                    evt["completed"].as_u64().unwrap_or(1),
                    evt["total"].as_u64().unwrap_or(3),
                    evt["message"].as_str().unwrap_or("Computing channel EDA"),
                );
            })
            .map_err(map_sidecar_err)?;

        let mut corr_args = vec![
            "compute-correlation".to_string(),
            "--fif".into(),
            resolved_fif,
            "--method".into(),
            corr_method.clone(),
            "--bads-json".into(),
            bad_json,
        ];
        if let Some(s) = start_s {
            corr_args.push("--start".into());
            corr_args.push(s.to_string());
        }
        if let Some(e) = end_s {
            corr_args.push("--end".into());
            corr_args.push(e.to_string());
        }
        let corr_refs: Vec<&str> = corr_args.iter().map(|s| s.as_str()).collect();
        let corr = make_runner(&root)
            .run_subcommand_with_events(&corr_refs, Duration::from_secs(300), cancel_flag, &mut |evt| {
                emit(
                    evt["stage"].as_str().unwrap_or("correlation"),
                    evt["completed"].as_u64().unwrap_or(1),
                    evt["total"].as_u64().unwrap_or(3),
                    evt["message"].as_str().unwrap_or("Computing channel correlation matrix"),
                );
            })
            .map_err(map_sidecar_err)?;

        let run_id = format!("stat-{recording_id}-{}", unix_ms());
        let ts = utc_timestamp_iso();
        let n_valid = eda["channel_stats"]
            .as_array()
            .and_then(|arr| arr.first())
            .and_then(|row| row["n_valid"].as_i64())
            .unwrap_or(0);
        let manifest = json!({
            "unit_of_analysis": "channel_sample_eda",
            "method": corr_method,
            "start_s": start_s,
            "end_s": end_s,
            "sfreq_hz": eda["sfreq_hz"],
            "n_channels": eda["n_channels"],
            "n_pairs": corr["n_pairs"],
            "terminology_note": "EDA refers to Exploratory Data Analysis across multichannel EEG time-series & extracted features.",
            "disclaimer": RESEARCH_DISCLAIMER,
        });

        let mut db = open_db(&root).map_err(|e| ("SQLITE_ERROR".into(), e))?;
        db.save_statistics_run(&StatisticsRunInput {
            id: run_id.clone(),
            recording_id: recording_id.clone(),
            source_recording_sha256: rec_sha.clone(),
            feature_name: "raw_signal_uv".into(),
            method: corr_method.clone(),
            alpha: 0.05,
            correction: "fdr_bh".into(),
            result_status: "EDA_READY".into(),
            manifest_json: manifest.to_string(),
            eda_json: eda.to_string(),
            correlation_json: corr.to_string(),
            test_result_json: "{}".into(),
            inputs: vec![(recording_id.clone(), "recording_signal".into(), recording_id.clone(), n_valid)],
            created_at: ts,
        })
        .map_err(|e| ("SQLITE_ERROR".into(), e.to_string()))?;

        Ok((
            json!({
                "run_id": run_id,
                "recording_id": recording_id,
                "source_recording_sha256": rec_sha,
                "eda": eda,
                "correlation": corr,
            }),
            vec![run_id],
            json!({ "source_recording_sha256": rec_sha }),
        ))
    });
    Ok(accepted)
}

#[tauri::command]
async fn start_statistical_test_job(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    run_id: Option<String>,
    recording_id: String,
    sha256: Option<String>,
    records_json: Option<String>,
    design: String,
    feature_name: String,
    unit: Option<String>,
    ref_mean: Option<f64>,
    condition_order: Option<Vec<String>>,
    correction: Option<String>,
    alpha: Option<f64>,
) -> Result<JobAccepted, String> {
    let accepted = spawn_background_job(app, Arc::clone(&state.jobs), "stat_test", move |_, cancel_flag, emit| {
        let root = workspace_root();
        let stats_dir = root.join("data").join("statistics");
        fs::create_dir_all(&stats_dir).map_err(|e| ("IO_ERROR".into(), e.to_string()))?;

        let mut db = open_db(&root).map_err(|e| ("SQLITE_ERROR".into(), e))?;
        let parsed_records: Vec<Value> = records_json
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
            .unwrap_or_default();

        let subject_sources: Vec<Value> = if parsed_records.is_empty() {
            db.list_study_subjects()
                .map_err(|e| ("SQLITE_ERROR".into(), e.to_string()))?
                .into_iter()
                .filter_map(|row| {
                    row.parquet_path.map(|pq| {
                        json!({
                            "participant_id": row.participant_id,
                            "condition": row.protocol_stage,
                            "recording_id": row.recording_id,
                            "parquet_path": pq,
                        })
                    })
                })
                .collect()
        } else {
            Vec::new()
        };

        let corr_method = correction.unwrap_or_else(|| "fdr_bh".into());
        let alpha_val = alpha.unwrap_or(0.05);
        let unit_val = unit.unwrap_or_else(|| "µV".into());
        let payload = json!({
            "workspace_root": root.to_string_lossy(),
            "recording_id": recording_id,
            "records": parsed_records,
            "subject_sources": subject_sources,
            "design": design,
            "feature_name": feature_name,
            "unit": unit_val,
            "ref_mean": ref_mean.unwrap_or(0.0),
            "condition_order": condition_order,
            "correction": corr_method,
            "alpha": alpha_val,
        });

        let payload_path = stats_dir.join(format!("stat_payload_{}.json", unix_ms()));
        fs::write(
            &payload_path,
            serde_json::to_string_pretty(&payload).unwrap_or_default(),
        )
        .map_err(|e| ("IO_ERROR".into(), e.to_string()))?;

        let test_res = make_runner(&root)
            .run_subcommand_with_events(
                &["run-stat-test", "--payload-json", &payload_path.to_string_lossy()],
                Duration::from_secs(180),
                cancel_flag,
                &mut |evt| {
                    emit(
                        evt["stage"].as_str().unwrap_or("statistics"),
                        evt["completed"].as_u64().unwrap_or(1),
                        evt["total"].as_u64().unwrap_or(2),
                        evt["message"].as_str().unwrap_or("Running hypothesis test"),
                    );
                },
            )
            .map_err(map_sidecar_err)?;

        let existing = run_id
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .and_then(|id| db.load_statistics_run(id).ok().flatten());
        let target_run_id = existing
            .as_ref()
            .map(|b| b.summary.id.clone())
            .unwrap_or_else(|| format!("stat-test-{recording_id}-{}", unix_ms()));
        let status_str = test_res["status"]
            .as_str()
            .unwrap_or("NOT_ESTIMABLE")
            .to_string();
        let rec_sha = sha256
            .filter(|s| !s.trim().is_empty())
            .or_else(|| existing.as_ref().map(|b| b.summary.source_recording_sha256.clone()))
            .unwrap_or_else(|| "workspace_cohort".into());

        let mut input_rows: Vec<(String, String, String, i64)> = Vec::new();
        for rec in &parsed_records {
            let pid = rec["participant_id"].as_str().unwrap_or("").to_string();
            let cond = rec["condition"].as_str().unwrap_or("").to_string();
            if !pid.is_empty() {
                input_rows.push((pid, cond, recording_id.clone(), 1));
            }
        }
        if input_rows.is_empty() {
            for src in &subject_sources {
                input_rows.push((
                    src["participant_id"].as_str().unwrap_or("").into(),
                    src["condition"].as_str().unwrap_or("").into(),
                    src["recording_id"].as_str().unwrap_or(&recording_id).into(),
                    1,
                ));
            }
        }

        let ts = utc_timestamp_iso();
        db.save_statistics_run(&StatisticsRunInput {
            id: target_run_id.clone(),
            recording_id: existing
                .as_ref()
                .map(|b| b.summary.recording_id.clone())
                .unwrap_or_else(|| recording_id.clone()),
            source_recording_sha256: rec_sha.clone(),
            feature_name: feature_name.clone(),
            method: design.clone(),
            alpha: alpha_val,
            correction: corr_method,
            result_status: status_str,
            manifest_json: existing
                .as_ref()
                .map(|b| b.manifest_json.clone())
                .unwrap_or_else(|| json!({ "unit_of_analysis": "participant_id", "disclaimer": RESEARCH_DISCLAIMER }).to_string()),
            eda_json: existing
                .as_ref()
                .map(|b| b.eda_json.clone())
                .unwrap_or_else(|| "{}".into()),
            correlation_json: existing
                .as_ref()
                .map(|b| b.correlation_json.clone())
                .unwrap_or_else(|| "{}".into()),
            test_result_json: test_res.to_string(),
            inputs: input_rows,
            created_at: ts,
        })
        .map_err(|e| ("SQLITE_ERROR".into(), e.to_string()))?;

        Ok((
            json!({ "run_id": target_run_id, "test_result": test_res }),
            vec![target_run_id],
            json!({ "source_recording_sha256": rec_sha }),
        ))
    });
    Ok(accepted)
}

#[tauri::command]
async fn list_statistics_runs() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let rows = db.list_statistics_runs().map_err(|e| e.to_string())?;
        Ok(json!(rows))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn load_statistics_run(run_id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let bundle = db.load_statistics_run(&run_id).map_err(|e| e.to_string())?;
        Ok(json!(bundle))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_statistics_report(run_id: String, payload_json: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let reports_dir = root.join("reports").join(format!("stats-{}", unix_ms()));
        fs::create_dir_all(&reports_dir).map_err(|e| e.to_string())?;

        let mut payload: Value = serde_json::from_str(&payload_json).map_err(|e| e.to_string())?;
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("output_dir".into(), Value::String(reports_dir.to_string_lossy().to_string()));
            obj.entry("run_id").or_insert_with(|| Value::String(run_id.clone()));
        }
        let payload_path = reports_dir.join("stats_report_payload.json");
        fs::write(&payload_path, serde_json::to_string_pretty(&payload).unwrap_or_default())
            .map_err(|e| e.to_string())?;

        let exported = make_runner(&root)
            .run_subcommand(&["export-stats-report", "--payload-json", &payload_path.to_string_lossy()])
            .map_err(|e| e.to_string())?;

        let db = open_db(&root)?;
        let ts = utc_timestamp_iso();
        if db.load_statistics_run(&run_id).ok().flatten().is_some() {
            for (fmt, key) in [
                ("csv", "csv_path"),
                ("xlsx", "xlsx_path"),
                ("pdf", "pdf_path"),
                ("html", "html_path"),
            ] {
                if let Some(p_str) = exported[key].as_str() {
                    let sha = sha256_file(Path::new(p_str)).unwrap_or_default();
                    let _ = db.record_statistics_artifact(&StatisticsArtifactInput {
                        id: format!("art-{run_id}-{fmt}-{}", unix_ms()),
                        run_id: run_id.clone(),
                        format: fmt.into(),
                        artifact_path: p_str.into(),
                        sha256: sha,
                        created_at: ts.clone(),
                    });
                }
            }
        }
        Ok(exported)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn backup_sqlite_db() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let backup_path = root.join("database").join("backups").join(format!("research_backup_{}.sqlite", unix_ms()));
        let bytes = db.backup_to_file(&backup_path).map_err(|e| e.to_string())?;
        Ok(json!({ "backup_path": backup_path.to_string_lossy(), "size_bytes": bytes }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn export_diagnostic_bundle() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let reports_dir = root.join("reports");
        fs::create_dir_all(&reports_dir).map_err(|e| e.to_string())?;
        let db = open_db(&root)?;
        let tables = db.list_tables().map_err(|e| e.to_string())?;
        let sidecar = resolve_sidecar_paths_from(&root);
        let bundle = json!({
            "generated_at": utc_timestamp_iso(),
            "workspace_root": root.to_string_lossy(),
            "python_exe": sidecar.python_exe.to_string_lossy(),
            "sqlite_tables": tables,
            "offline_mode": true,
            "disclaimer": RESEARCH_DISCLAIMER,
        });
        let out_path = reports_dir.join("diagnostics_bundle.json");
        fs::write(&out_path, serde_json::to_string_pretty(&bundle).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        Ok(json!({ "bundle_path": out_path.to_string_lossy(), "offline_mode": true }))
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_job_status,
            cancel_job,
            list_jobs,
            open_local_folder,
            pick_batch_paths,
            scan_batch_sources,
            start_batch_job,
            research_command,
            start_research_job,
            qeeg::qeeg_command,
            qeeg::start_qeeg_job,
            qeeg::export_qeeg_artifact,
            qeeg::export_batch_qeeg,
            open_batch_result,
            pick_eeg_file,
            workspace_diagnostics,
            sidecar_health,
            probe_file,
            save_partial_recording,
            import_recording,
            list_recordings,
            load_recording_session,
            read_signal_window,
            compute_psd,
            inspect_feature_parquet,
            set_channel_bad,
            add_event_annotation,
            start_preprocessing_job,
            export_clean_eeg,
            start_feature_extraction_job,
            list_study_subjects,
            upsert_subject_label,
            inspect_label_file,
            import_participant_labels,
            list_participant_targets,
            clear_participant_target,
            build_dataset_snapshot,
            load_latest_dataset_snapshot,
            list_models,
            start_training_job,
            infer_onnx_verify,
            export_research_report,
            stage_recording_archive,
            start_eda_correlation_job,
            start_statistical_test_job,
            list_statistics_runs,
            load_statistics_run,
            export_statistics_report,
            backup_sqlite_db,
            export_diagnostic_bundle,
            find_linked_research_workspaces,
            register_workspace_link,
            get_user_manual_info,
            open_user_manual,
            ai::probe_ollama_runtime,
            ai::start_ollama_runtime,
            ai::install_ollama_official,
            ai::pull_ollama_model,
            ai::save_ollama_cloud_key,
            ai::delete_ollama_cloud_key,
            ai::build_ai_evidence_packet,
            ai::retrieve_eeg_knowledge,
            ai::run_ai_assistant_chat,
            ai::cancel_ai_chat,
            ai::list_ai_sessions,
            ai::load_ai_session,
            ai::delete_ai_session,
            ai::export_ai_session
        ])
        .run(tauri::generate_context!())
        .expect("error while running EEG Research Workstation");
}

#[cfg(test)]
mod tests {
    use std::fs;
    use eeg_workstation_core::storage::sha256_file;
    use serde_json::json;
    use super::{
        find_linked_research_workspaces_from, register_workspace_link_in,
        resolve_local_folder_target, resolve_user_manual_path,
    };

    #[test]
    fn resolves_existing_dir_and_file_parent_and_rejects_unsafe_paths() {
        let dir = std::env::temp_dir().join(format!("eeg_folder_test_{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("sample.csv");
        fs::write(&file, "a,b\n1,2\n").unwrap();

        let resolved_dir = resolve_local_folder_target(&dir.to_string_lossy()).unwrap();
        assert!(resolved_dir.is_dir());

        let resolved_from_file = resolve_local_folder_target(&file.to_string_lossy()).unwrap();
        assert_eq!(resolved_from_file, resolved_dir);

        assert!(resolve_local_folder_target("").is_err());
        assert!(resolve_local_folder_target(r"\\server\share\folder").is_err());
        assert!(resolve_local_folder_target("../escape").is_err());
        assert!(resolve_local_folder_target(&dir.join("missing_child").to_string_lossy()).is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn discovers_valid_stale_missing_corrupt_and_multiple_research_workspaces() {
        let root = std::env::temp_dir().join(format!("eeg_ws_lookup_{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let study = root.join("POST_KONTROL");
        let batch_dir = study.join("Output").join("batch-20261122T025022Z-test");
        let research_parent = study.join("Research");
        let ws_valid = research_parent.join("research-valid1");
        let ws_stale = research_parent.join("research-stale2");
        let ws_corrupt = research_parent.join("research-corrupt3");
        let ws_missing = research_parent.join("research-deleted4");
        fs::create_dir_all(&batch_dir).unwrap();
        fs::create_dir_all(&ws_valid).unwrap();
        fs::create_dir_all(&ws_stale).unwrap();
        fs::create_dir_all(&ws_corrupt).unwrap();

        let manifest_path = batch_dir.join("batch_manifest.json");
        fs::write(&manifest_path, json!({"batch_id": "batch-20261122T025022Z-test", "state": "COMPLETED"}).to_string()).unwrap();
        let batch_sha = sha256_file(&manifest_path).unwrap();

        fs::write(ws_valid.join("workspace.json"), json!({
            "id": "research-valid1",
            "batch_id": "batch-20261122T025022Z-test",
            "batch_path": batch_dir.to_string_lossy(),
            "source_hashes": { "batch": batch_sha },
        }).to_string()).unwrap();
        fs::write(ws_valid.join("research.sqlite"), b"sqlite").unwrap();

        fs::write(ws_stale.join("workspace.json"), json!({
            "id": "research-stale2",
            "batch_id": "batch-20261122T025022Z-test",
            "batch_path": batch_dir.to_string_lossy(),
            "source_hashes": { "batch": "0000stalehash" },
        }).to_string()).unwrap();
        fs::write(ws_stale.join("research.sqlite"), b"sqlite").unwrap();

        fs::write(ws_corrupt.join("workspace.json"), json!({
            "id": "research-corrupt3",
            "batch_id": "batch-20261122T025022Z-test",
            "batch_path": batch_dir.to_string_lossy(),
            "source_hashes": { "batch": batch_sha },
        }).to_string()).unwrap();
        // research.sqlite intentionally omitted on ws_corrupt

        register_workspace_link_in(
            &root,
            &batch_dir.to_string_lossy(),
            "batch-20261122T025022Z-test",
            &ws_valid.to_string_lossy(),
        ).unwrap();

        let found = find_linked_research_workspaces_from(
            &root,
            &batch_dir.to_string_lossy(),
            &[ws_missing.to_string_lossy().into_owned()],
        ).unwrap();

        assert_eq!(found["batch_id"], "batch-20261122T025022Z-test");
        assert!(found["default_destination"].as_str().unwrap().ends_with("Research"));
        let valid = found["valid_matches"].as_array().unwrap();
        assert_eq!(valid.len(), 1);
        assert_eq!(valid[0]["workspace_id"], "research-valid1");

        let rec = found["recovery_matches"].as_array().unwrap();
        let statuses: Vec<&str> = rec.iter().map(|r| r["status"].as_str().unwrap()).collect();
        assert!(statuses.contains(&"STALE"));
        assert!(statuses.contains(&"CORRUPT"));
        assert!(statuses.contains(&"MISSING"));

        // Second valid sibling triggers multiple valid matches sorted newest-first
        let ws_valid_two = research_parent.join("research-valid2");
        fs::create_dir_all(&ws_valid_two).unwrap();
        fs::write(ws_valid_two.join("workspace.json"), json!({
            "id": "research-valid2",
            "batch_id": "batch-20261122T025022Z-test",
            "batch_path": batch_dir.to_string_lossy(),
            "source_hashes": { "batch": batch_sha },
        }).to_string()).unwrap();
        fs::write(ws_valid_two.join("research.sqlite"), b"sqlite").unwrap();

        let multi = find_linked_research_workspaces_from(&root, &batch_dir.to_string_lossy(), &[]).unwrap();
        assert_eq!(multi["valid_matches"].as_array().unwrap().len(), 2);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn resolves_pdf_manual_only_when_present() {
        let root = std::env::temp_dir().join(format!("eeg_manual_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let manual_dir = root.join("docs").join("manual");
        fs::create_dir_all(&manual_dir).unwrap();
        assert!(resolve_user_manual_path(&root).is_none());

        let pdf = manual_dir.join("EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf");
        fs::write(&pdf, b"%PDF-1.4 mock").unwrap();
        let resolved = resolve_user_manual_path(&root).unwrap();
        assert_eq!(resolved, pdf);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn resolves_writable_exe_dir_vs_protected_program_files_workspace() {
        use std::path::Path;
        use super::{is_protected_install_dir, resolve_workspace_root_with};

        let root = std::env::temp_dir().join(format!("eeg_ws_resolve_{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let portable_exe = root.join("PortableApp");
        let msi_exe = root.join("Program Files").join("EEG Research Workstation");
        let local_app_data = root.join("LocalAppData");
        fs::create_dir_all(portable_exe.join("resources").join("python")).unwrap();
        fs::create_dir_all(msi_exe.join("resources").join("python")).unwrap();
        fs::create_dir_all(&local_app_data).unwrap();

        assert!(is_protected_install_dir(Path::new(r"C:\Program Files\EEG Research Workstation")));
        assert!(is_protected_install_dir(Path::new(r"C:\Program Files (x86)\EEG Research Workstation")));
        assert!(!is_protected_install_dir(&portable_exe));

        // Writable portable / currentUser install uses exe_dir directly
        let got_portable = resolve_workspace_root_with(
            None,
            &portable_exe,
            None,
            Some(&local_app_data),
            &|_| true,
        );
        assert_eq!(got_portable, portable_exe);

        // Read-only install dir (e.g. Program Files / MSI) falls back to LOCALAPPDATA workspace
        let got_readonly = resolve_workspace_root_with(
            None,
            &portable_exe,
            None,
            Some(&local_app_data),
            &|_| false,
        );
        assert_eq!(
            got_readonly,
            local_app_data.join("org.eegresearch.workstation").join("workspace")
        );

        let got_program_files = resolve_workspace_root_with(
            None,
            &msi_exe,
            None,
            Some(&local_app_data),
            &|_| true,
        );
        assert_eq!(
            got_program_files,
            local_app_data.join("org.eegresearch.workstation").join("workspace")
        );

        let _ = fs::remove_dir_all(&root);
    }
}
