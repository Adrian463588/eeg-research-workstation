use super::*;
use std::sync::atomic::{AtomicU64, Ordering};

static SEQUENCE: AtomicU64 = AtomicU64::new(0);
static ACTIVE: AtomicBool = AtomicBool::new(false);
const CONTROL_LIMIT: usize = 64 * 1024;

struct Active;

impl Drop for Active {
    fn drop(&mut self) {
        ACTIVE.store(false, Ordering::Release);
    }
}

fn prepare(root: &Path, request: &mut Value) -> Result<(), String> {
    match request["source"].as_str() {
        Some("single") => {
            let id = request["single_id"]
                .as_str()
                .ok_or("Choose a cleaned recording.")?;
            let bundle = open_db(root)?
                .load_recording_session(id)
                .map_err(|error| error.to_string())?
                .ok_or("Recording is unavailable.")?;
            if !matches!(
                bundle
                    .summary
                    .format
                    .to_ascii_lowercase()
                    .trim_start_matches('.'),
                "edf" | "bdf"
            ) {
                return Err("Single QEEG requires a cleaned EDF or BDF recording.".into());
            }
            let run = bundle
                .latest_run
                .filter(|entry| entry.qc_passed)
                .ok_or("Complete a QC-passing preprocessing run first.")?;
            let expected_folder = root
                .join("data")
                .join("processed")
                .canonicalize()
                .map_err(|e| e.to_string())?;
            let expected_path = expected_folder
                .join(id)
                .join(&run.id)
                .join("epochs_clean-epo.fif");
            let epochs = Path::new(&run.output_path)
                .canonicalize()
                .map_err(|e| e.to_string())?;
            if epochs != expected_path || !epochs.starts_with(&expected_folder) {
                return Err(
                    "The registered preprocessing artifact is outside its processing run.".into(),
                );
            }
            let raw = root
                .join(&bundle.summary.raw_rel_path)
                .canonicalize()
                .map_err(|_| "Registered original EEG file is unavailable.")?;
            let raw_folder = root
                .join("data")
                .join("raw")
                .canonicalize()
                .map_err(|error| error.to_string())?
                .join(id);
            if raw.parent() != Some(raw_folder.as_path()) {
                return Err("The original EEG is outside its recording folder.".into());
            }
            request["single"] = json!({
                "recording_id": bundle.summary.recording_id, "participant_id": bundle.summary.participant_id,
                "session_id": bundle.summary.session_id, "source_hash": bundle.summary.sha256,
                "processing_run_id": run.id, "epochs_path": display_local_path(&epochs),
                "raw_source": display_local_path(&raw)
            });
        }
        Some("batch" | "workspace") => {
            let path = validate_safe_local_path(
                request["path"].as_str().ok_or("Choose a source folder.")?,
            )?;
            if !path.is_absolute() || !path.is_dir() {
                return Err("Choose an existing absolute local source folder.".into());
            }
            request["path"] = json!(display_local_path(
                &path.canonicalize().map_err(|e| e.to_string())?
            ));
            request
                .as_object_mut()
                .ok_or("Invalid QEEG request.")?
                .remove("single");
        }
        _ => return Err("Unknown QEEG source.".into()),
    }
    Ok(())
}

fn run_folder(root: &Path, run_id: &str) -> Result<PathBuf, String> {
    let token = run_id.strip_prefix("qeeg-").ok_or("Invalid QEEG job ID.")?;
    if token.is_empty()
        || token.len() > 72
        || !token.bytes().all(|b| b.is_ascii_digit() || b == b'-')
    {
        return Err("Invalid QEEG job ID.".into());
    }
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let parent = root.join("data").join("qeeg");
    fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    if parent.canonicalize().map_err(|e| e.to_string())? != parent {
        return Err("The QEEG output directory is redirected.".into());
    }
    let folder = parent.join(run_id);
    if folder.exists() && folder.canonicalize().map_err(|e| e.to_string())? != folder {
        return Err("The QEEG job directory is redirected.".into());
    }
    Ok(folder)
}

fn read_job_file(folder: &Path, name: &str) -> Result<Value, String> {
    let path = folder.join(name);
    if path.canonicalize().map_err(|e| e.to_string())? != path {
        return Err("The QEEG job state is redirected.".into());
    }
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.len() > CONTROL_LIMIT {
        return Err("QEEG job state exceeds the control limit.".into());
    }
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn qeeg_command(mut request: Value) -> Result<Value, String> {
    if request.to_string().len() > CONTROL_LIMIT {
        return Err("QEEG request exceeds the control limit.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        match request["action"].as_str() {
            Some("catalog" | "inspect" | "waveform") => prepare(&root, &mut request)?,
            Some("state" | "preview") => {
                let id = request["run_id"].as_str().ok_or("Select a saved QEEG job.")?;
                let folder = run_folder(&root, id)?;
                let _ = read_job_file(&folder, "request.json")?;
                if request["action"] == "state" {
                    let outcome = folder.join("outcome.json");
                    return if outcome.is_file() {
                        read_job_file(&folder, "outcome.json")
                    } else {
                        Ok(json!(null))
                    };
                }
                let item = request["item"].as_u64().filter(|value| *value < 128).ok_or("Invalid export index.")?;
                request = json!({"action": "preview", "output": display_local_path(&folder), "item": item});
            }
            _ => return Err("Unknown QEEG action.".into()),
        }
        let path = batch_request_file(&root, "qeeg", &request)?;
        let outcome = make_runner(&root).run_subcommand(&["qeeg", "--request", &path.to_string_lossy()]);
        let _ = fs::remove_file(path);
        outcome.map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn start_qeeg_job(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    mut request: Value,
    resume: Option<String>,
) -> Result<Value, String> {
    if !request.is_object() || request.to_string().len() > CONTROL_LIMIT {
        return Err("Invalid or oversized QEEG request.".into());
    }
    if ACTIVE.swap(true, Ordering::AcqRel) {
        return Err("A QEEG job is already running.".into());
    }
    let guard = Active;
    let jobs = Arc::clone(&state.jobs);
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let run_id = resume.clone().unwrap_or_else(|| {
            format!(
                "qeeg-{}-{}-{}",
                unix_ms(),
                std::process::id(),
                SEQUENCE.fetch_add(1, Ordering::Relaxed)
            )
        });
        let folder = run_folder(&root, &run_id)?;
        if resume.is_some() {
            request = read_job_file(&folder, "request.json")?;
            if request["source"] == "single" && request["single"]["raw_source"].is_null() {
                return Err(
                    "Start a new job to validate the original recording for Sprint 12.".into(),
                );
            }
        } else {
            prepare(&root, &mut request)?;
            request["action"] = json!("run");
            request
                .as_object_mut()
                .ok_or("Invalid QEEG request.")?
                .remove("output");
            let bytes = serde_json::to_vec(&request).map_err(|e| e.to_string())?;
            if bytes.len() > CONTROL_LIMIT {
                return Err("QEEG request exceeds the control limit.".into());
            }
            fs::create_dir(&folder).map_err(|e| e.to_string())?;
            fs::write(folder.join("request.json"), bytes).map_err(|e| e.to_string())?;
        }
        request["output"] = json!(display_local_path(&folder));
        let accepted = spawn_background_job(app, jobs, "qeeg", move |id, cancel, emit| {
            let _guard = guard;
            let path =
                batch_request_file(&root, id, &request).map_err(|e| ("QEEG_IO".into(), e))?;
            let result = make_runner(&root).run_subcommand_with_events(
                &["qeeg", "--request", &path.to_string_lossy()],
                Duration::from_secs(7200),
                cancel,
                &mut |event| {
                    emit(
                        event["stage"].as_str().unwrap_or("qeeg"),
                        event["completed"].as_u64().unwrap_or(0),
                        event["total"].as_u64().unwrap_or(1),
                        event["message"].as_str().unwrap_or("Analyzing cleaned EEG"),
                    );
                },
            );
            let _ = fs::remove_file(path);
            result
                .map(|value| (value, vec![], json!({})))
                .map_err(map_sidecar_err)
        });
        Ok(json!({ "job_id": accepted.job_id, "run_id": run_id }))
    })
    .await
    .map_err(|e| e.to_string())?
}

const ALLOWED_QEEG_EXPORTS: [&str; 8] = [
    "scalp.png",
    "scalp.svg",
    "scalp.pdf",
    "band_power.csv",
    "band_power.parquet",
    "psd.parquet",
    "methods.json",
    "figure_manifest.json",
];

fn verify_qeeg_export_source(
    root: &Path,
    run_id: &str,
    item: u64,
    file_name: &str,
) -> Result<(PathBuf, String), String> {
    if item >= 128 || !ALLOWED_QEEG_EXPORTS.contains(&file_name) {
        return Err("Unsupported QEEG export artifact.".into());
    }
    let folder = run_folder(root, run_id)?;
    let item_dir = folder
        .join(format!("item-{item}"))
        .canonicalize()
        .map_err(|_| "QEEG result folder is unavailable.".to_string())?;
    let canonical_run = folder
        .canonicalize()
        .map_err(|_| "QEEG run folder is unavailable.".to_string())?;
    if !item_dir.starts_with(&canonical_run) {
        return Err("QEEG item directory escapes the workspace.".into());
    }
    let src_path = item_dir
        .join(file_name)
        .canonicalize()
        .map_err(|_| format!("QEEG artifact {file_name} was not generated."))?;
    if src_path.parent() != Some(item_dir.as_path()) || !src_path.is_file() {
        return Err("QEEG artifact path is invalid.".into());
    }
    let actual_sha = sha256_file(&src_path).map_err(|e| e.to_string())?;
    if file_name != "figure_manifest.json" {
        let manifest_path = item_dir
            .join("figure_manifest.json")
            .canonicalize()
            .map_err(|_| "QEEG figure_manifest.json is missing.".to_string())?;
        if manifest_path.parent() != Some(item_dir.as_path()) {
            return Err("QEEG manifest path is invalid.".into());
        }
        let meta = fs::metadata(&manifest_path).map_err(|e| e.to_string())?;
        if meta.len() > 16 * 1024 * 1024 {
            return Err("QEEG manifest exceeds size budget.".into());
        }
        let manifest: Value =
            serde_json::from_slice(&fs::read(&manifest_path).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        let expected_sha = manifest["artifacts"][file_name]
            .as_str()
            .ok_or_else(|| format!("Manifest has no checksum for {file_name}."))?;
        if actual_sha != expected_sha {
            return Err(format!("Checksum mismatch on {file_name}; regenerate QEEG."));
        }
    }
    Ok((src_path, actual_sha))
}

#[tauri::command]
pub async fn export_qeeg_artifact(
    run_id: String,
    item: u64,
    file_name: String,
) -> Result<Value, String> {
    let (src_path, sha256) = tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        verify_qeeg_export_source(&root, &run_id, item, &file_name)
    })
    .await
    .map_err(|e| e.to_string())??;
    let export_name = src_path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Invalid export file name.")?
        .to_string();
    let Some(handle) = rfd::AsyncFileDialog::new()
        .set_file_name(&export_name)
        .save_file()
        .await
    else {
        return Ok(json!({ "canceled": true, "file_name": export_name }));
    };
    let dest = handle.path().to_path_buf();
    let dest_display = display_local_path(&dest);
    tauri::async_runtime::spawn_blocking(move || {
        fs::copy(&src_path, &dest).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(json!({
        "canceled": false,
        "file_name": export_name,
        "saved_path": dest_display,
        "sha256": sha256,
    }))
}

#[tauri::command]
pub async fn export_batch_qeeg(
    run_id: String,
    export_dir: Option<String>,
    as_zip: Option<bool>,
    formats: Option<Vec<String>>,
    study_name: Option<String>,
    items: Option<Vec<u64>>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let folder = run_folder(&root, &run_id)?;
        let dest = match export_dir {
            Some(d) => {
                let p = validate_safe_local_path(&d)?;
                if !p.is_absolute() {
                    return Err("Export destination must be an absolute local directory.".into());
                }
                fs::create_dir_all(&p).map_err(|e| e.to_string())?;
                p
            }
            None => {
                let default_dir = root.join("Research_Output").join("QEEG").join(&run_id);
                fs::create_dir_all(&default_dir).map_err(|e| e.to_string())?;
                default_dir
            }
        };

        let request = json!({
            "action": "bulk_export",
            "output": display_local_path(&folder),
            "export_dir": display_local_path(&dest),
            "as_zip": as_zip.unwrap_or(false),
            "formats": formats.unwrap_or_else(|| vec!["png".into(), "csv".into(), "pdf".into(), "parquet".into()]),
            "study_name": study_name.unwrap_or_else(|| "Batch_QEEG".into()),
            "items": items,
        });

        let path = batch_request_file(&root, "qeeg_bulk_export", &request)?;
        let outcome = make_runner(&root).run_subcommand(&["qeeg", "--request", &path.to_string_lossy()]);
        let _ = fs::remove_file(path);
        outcome.map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verify_qeeg_export_rejects_traversal_and_unknown_files() {
        let tmp = std::env::temp_dir().join(format!("qeeg-export-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let item_dir = tmp.join("data").join("qeeg").join("qeeg-1-1-0").join("item-0");
        fs::create_dir_all(&item_dir).expect("create temp qeeg dir");
        assert!(verify_qeeg_export_source(&tmp, "../secret", 0, "scalp.png").is_err());
        assert!(verify_qeeg_export_source(&tmp, "qeeg-1-1-0", 0, "../request.json").is_err());
        assert!(verify_qeeg_export_source(&tmp, "qeeg-1-1-0", 0, "Arbitrary.exe").is_err());
        let png = item_dir.join("scalp.png");
        fs::write(&png, b"fake-png").expect("write png");
        let sha = sha256_file(&png).expect("hash png");
        fs::write(
            item_dir.join("figure_manifest.json"),
            serde_json::to_vec(&json!({ "artifacts": { "scalp.png": sha } })).expect("json"),
        )
        .expect("write manifest");
        let (verified, got_sha) =
            verify_qeeg_export_source(&tmp, "qeeg-1-1-0", 0, "scalp.png").expect("valid export");
        assert_eq!(got_sha, sha);
        assert!(verified.ends_with("scalp.png"));
        let _ = fs::remove_dir_all(&tmp);
    }
}
