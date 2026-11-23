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
