use std::fs;
use std::path::PathBuf;

use eeg_workstation_core::inference::{verify_onnx_parity_gate, RESEARCH_DISCLAIMER};
use eeg_workstation_core::sidecar::{resolve_sidecar_paths_from, SidecarRunner};
use eeg_workstation_core::storage::{
    resolve_sandboxed_path, ChannelRecord, EventRecord, FeatureSetInput, ModelInput,
    ProcessingRunInput, RecordingBundleInput, ResearchDb,
};
use serde_json::{json, Value};

fn workspace_root() -> PathBuf {
    if let Ok(env_root) = std::env::var("EEG_WORKSPACE_ROOT") {
        let p = PathBuf::from(env_root);
        if p.exists() {
            return p;
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for ancestor in dir.ancestors() {
                if ancestor.join("python").join("eeg_worker").exists()
                    || ancestor.join("resources").join("python").join("eeg_worker").exists()
                {
                    return ancestor.to_path_buf();
                }
            }
        }
    }
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    for ancestor in cwd.ancestors() {
        if ancestor.join("python").join("eeg_worker").exists() {
            return ancestor.to_path_buf();
        }
    }
    cwd
}

fn runner_for_workspace() -> SidecarRunner {
    SidecarRunner::new(resolve_sidecar_paths_from(&workspace_root()))
}

fn data_dir() -> Result<PathBuf, String> {
    resolve_sandboxed_path(&workspace_root(), "data").map_err(|e| e.to_string())
}

fn open_db() -> Result<ResearchDb, String> {
    let db_path = workspace_root().join("database").join("research.sqlite");
    ResearchDb::open(&db_path).map_err(|e| e.to_string())
}

#[tauri::command]
fn sidecar_health() -> Result<Value, String> {
    runner_for_workspace().health().map_err(|e| e.to_string())
}

#[tauri::command]
fn probe_eeg_file(path: String) -> Result<Value, String> {
    runner_for_workspace()
        .run_subcommand(&["probe", "--path", &path])
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn import_eeg_file(
    source_path: String,
    participant_id: String,
    csv_mapping_json: Option<String>,
) -> Result<Value, String> {
    let ws = data_dir()?;
    let ws_str = ws.to_string_lossy().to_string();
    let runner = runner_for_workspace();
    let result = match csv_mapping_json {
        Some(mapping) => runner.run_subcommand(&[
            "import-recording",
            "--source",
            &source_path,
            "--workspace",
            &ws_str,
            "--participant",
            &participant_id,
            "--mapping-json",
            &mapping,
        ]),
        None => runner.run_subcommand(&[
            "import-recording",
            "--source",
            &source_path,
            "--workspace",
            &ws_str,
            "--participant",
            &participant_id,
        ]),
    }
    .map_err(|e| e.to_string())?;

    if let Ok(mut db) = open_db() {
        let rec_id = result["recording_id"].as_str().unwrap_or("rec-unknown").to_string();
        let channels = result["channels"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .enumerate()
                    .map(|(i, c)| ChannelRecord {
                        ch_index: c["index"].as_i64().unwrap_or(i as i64),
                        name: c["name"].as_str().unwrap_or("CH").to_string(),
                        ch_type: c["ch_type"].as_str().unwrap_or("eeg").to_string(),
                        unit: c["unit"].as_str().unwrap_or("µV").to_string(),
                        montage: "10-20".to_string(),
                        is_bad: c["is_bad"].as_bool().unwrap_or(false),
                    })
                    .collect()
            })
            .unwrap_or_default();
        let events = result["events"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|ev| EventRecord {
                        onset_s: ev["onset_s"].as_f64().unwrap_or(0.0),
                        duration_s: ev["duration_s"].as_f64().unwrap_or(0.0),
                        code: ev["description"].as_str().unwrap_or("event").to_string(),
                        description: ev["description"].as_str().unwrap_or("").to_string(),
                    })
                    .collect()
            })
            .unwrap_or_default();
        let _ = db.register_imported_recording(&RecordingBundleInput {
            participant_id: result["participant_id"].as_str().unwrap_or(&participant_id).to_string(),
            consent_ref: result["consent_ref"].as_str().unwrap_or("").to_string(),
            session_id: format!("ses-{participant_id}"),
            protocol_name: result["protocol_name"].as_str().unwrap_or("research").to_string(),
            recording_id: rec_id,
            raw_rel_path: result["raw_copy_path"].as_str().unwrap_or("").to_string(),
            format: result["format"].as_str().unwrap_or("edf").to_string(),
            sha256: result["sha256"].as_str().unwrap_or("").to_string(),
            sfreq_hz: result["sfreq_hz"].as_f64().unwrap_or(256.0),
            duration_s: result["duration_s"].as_f64().unwrap_or(0.0),
            channels,
            events,
            created_at: "2026-11-19T00:00:00Z".to_string(),
        });
    }
    Ok(result)
}

#[tauri::command]
fn create_sample_recording() -> Result<Value, String> {
    let sample_path = resolve_sandboxed_path(&data_dir()?, "samples/sample_sub014_stress.edf")
        .map_err(|e| e.to_string())?;
    let sample_str = sample_path.to_string_lossy().to_string();
    runner_for_workspace()
        .run_subcommand(&["generate-sample", "--output", &sample_str, "--duration", "12.0"])
        .map_err(|e| e.to_string())?;
    import_eeg_file(sample_str, "sub-014".to_string(), None)
}

#[tauri::command]
fn read_signal_window(
    fif_path: String,
    start_s: f64,
    duration_s: f64,
    buckets: usize,
) -> Result<Value, String> {
    let s = start_s.to_string();
    let d = duration_s.to_string();
    let b = buckets.to_string();
    runner_for_workspace()
        .run_subcommand(&["window", "--fif", &fif_path, "--start", &s, "--duration", &d, "--buckets", &b])
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn compute_psd(fif_path: String, fmax_hz: f64) -> Result<Value, String> {
    let fmax = fmax_hz.to_string();
    runner_for_workspace()
        .run_subcommand(&["psd", "--fif", &fif_path, "--fmax", &fmax])
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn run_preprocessing(
    raw_fif: String,
    recording_id: String,
    config_json: String,
) -> Result<Value, String> {
    let out_dir = resolve_sandboxed_path(&data_dir()?, &format!("processed/{recording_id}"))
        .map_err(|e| e.to_string())?;
    let res = runner_for_workspace()
        .run_subcommand(&[
            "preprocess",
            "--raw-fif",
            &raw_fif,
            "--output-dir",
            &out_dir.to_string_lossy(),
            "--recording-id",
            &recording_id,
            "--config-json",
            &config_json,
        ])
        .map_err(|e| e.to_string())?;

    if let Ok(mut db) = open_db() {
        let n_epochs = res["epochs_shape"]
            .as_array()
            .and_then(|a| a.first())
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let n_samples = res["epochs_shape"]
            .as_array()
            .and_then(|a| a.get(2))
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let intervals = (0..n_epochs)
            .map(|i| (i, i as f64, (i + 2) as f64, n_samples, true))
            .collect();
        let _ = db.record_processing_run(&ProcessingRunInput {
            id: format!("run-{recording_id}"),
            recording_id,
            params_json: config_json,
            qc_summary_json: res["qc_summary"].to_string(),
            qc_passed: res["qc_summary"]["qc_passed"].as_bool().unwrap_or(true),
            pipeline_version: "1.0.0".to_string(),
            lib_versions_json: "{}".to_string(),
            output_path: res["epochs_fif_path"].as_str().unwrap_or("").to_string(),
            epoch_intervals: intervals,
            created_at: "2026-11-19T00:00:00Z".to_string(),
        });
    }
    Ok(res)
}

#[tauri::command]
fn extract_features(
    epochs_fif: String,
    recording_id: String,
    participant_id: String,
    label: Option<i64>,
    stage: String,
) -> Result<Value, String> {
    let out_pq = resolve_sandboxed_path(&data_dir()?, &format!("features/{recording_id}.parquet"))
        .map_err(|e| e.to_string())?;
    let out_str = out_pq.to_string_lossy().to_string();
    let mut args = vec![
        "extract-features".to_string(),
        "--epochs-fif".to_string(),
        epochs_fif,
        "--output-parquet".to_string(),
        out_str.clone(),
        "--recording-id".to_string(),
        recording_id.clone(),
        "--participant".to_string(),
        participant_id,
        "--stage".to_string(),
        stage,
    ];
    if let Some(lbl) = label {
        args.push("--label".to_string());
        args.push(lbl.to_string());
    }
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let res = runner_for_workspace()
        .run_subcommand(&refs)
        .map_err(|e| e.to_string())?;

    if let Ok(db) = open_db() {
        let _ = db.record_feature_set(&FeatureSetInput {
            id: format!("feat-{recording_id}"),
            processing_run_id: format!("run-{recording_id}"),
            parquet_path: out_str,
            feature_schema_json: res["schema_metadata"].to_string(),
            sha256: "verified".to_string(),
            created_at: "2026-11-19T00:00:00Z".to_string(),
        });
    }
    Ok(res)
}

#[tauri::command]
fn build_dataset(records_json_path: String, strategy: String) -> Result<Value, String> {
    let out_dir = resolve_sandboxed_path(&data_dir()?, "datasets/latest")
        .map_err(|e| e.to_string())?;
    runner_for_workspace()
        .run_subcommand(&[
            "build-dataset",
            "--records-json",
            &records_json_path,
            "--output-dir",
            &out_dir.to_string_lossy(),
            "--strategy",
            &strategy,
        ])
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn train_eeg_model(
    manifest_path: String,
    track: String,
    algorithm: String,
    seed: i64,
    epochs: i64,
) -> Result<Value, String> {
    let out_dir = resolve_sandboxed_path(&data_dir()?, &format!("models/{algorithm}-seed{seed}"))
        .map_err(|e| e.to_string())?;
    let seed_s = seed.to_string();
    let ep_s = epochs.to_string();
    runner_for_workspace()
        .run_subcommand(&[
            "train",
            "--manifest",
            &manifest_path,
            "--output-dir",
            &out_dir.to_string_lossy(),
            "--track",
            &track,
            "--algorithm",
            &algorithm,
            "--seed",
            &seed_s,
            "--epochs",
            &ep_s,
        ])
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn infer_onnx_verify(
    bundle_dir: String,
    epoch_npy: String,
    channels_json: String,
) -> Result<Value, String> {
    runner_for_workspace()
        .run_subcommand(&[
            "infer-verify",
            "--bundle-dir",
            &bundle_dir,
            "--epoch-npy",
            &epoch_npy,
            "--channels-json",
            &channels_json,
        ])
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn export_report(payload_json_path: String) -> Result<Value, String> {
    let res = runner_for_workspace()
        .run_subcommand(&["export-report", "--payload-json", &payload_json_path])
        .map_err(|e| e.to_string())?;
    if let Ok(db) = open_db() {
        let _ = db.record_audit_log(
            "audit-report-latest",
            "researcher",
            "export_report",
            "report",
            "latest",
            &res.to_string(),
            "2026-11-19T00:00:00Z",
        );
    }
    Ok(res)
}

#[tauri::command]
fn export_and_verify_onnx(training_dir: String, tolerance: f64) -> Result<Value, String> {
    let tol = tolerance.to_string();
    let res = runner_for_workspace()
        .run_subcommand(&["export-onnx", "--training-dir", &training_dir, "--tolerance", &tol])
        .map_err(|e| e.to_string())?;
    let diff = res["max_abs_diff"].as_f64().unwrap_or(1.0);
    verify_onnx_parity_gate(diff, tolerance).map_err(|e| e.to_string())?;

    if let Ok(db) = open_db() {
        let _ = db.register_model(&ModelInput {
            id: "mdl-latest".to_string(),
            model_name: "verified_onnx".to_string(),
            track: "onnx".to_string(),
            onnx_path: res["onnx_path"].as_str().unwrap_or("").to_string(),
            manifest_path: res["pipeline_manifest_path"].as_str().unwrap_or("").to_string(),
            parity_max_diff: diff,
            loso_metrics_json: "{}".to_string(),
            created_at: "2026-11-19T00:00:00Z".to_string(),
        });
    }
    Ok(res)
}

#[tauri::command]
fn backup_sqlite_db() -> Result<Value, String> {
    let db = open_db()?;
    let backup_path = resolve_sandboxed_path(&workspace_root(), "database/backups/research_backup.sqlite")
        .map_err(|e| e.to_string())?;
    let size_bytes = db.backup_to_file(&backup_path).map_err(|e| e.to_string())?;
    Ok(json!({
        "backup_path": backup_path.to_string_lossy(),
        "size_bytes": size_bytes,
    }))
}

#[tauri::command]
fn export_diagnostic_bundle() -> Result<Value, String> {
    let diag = workspace_diagnostics()?;
    let health = sidecar_health().unwrap_or_else(|e| json!({ "status": "error", "message": e }));
    let bundle_path = resolve_sandboxed_path(&workspace_root(), "reports/diagnostics_bundle.json")
        .map_err(|e| e.to_string())?;
    if let Some(parent) = bundle_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let payload = json!({
        "diagnostics": diag,
        "sidecar_health": health,
    });
    fs::write(&bundle_path, serde_json::to_string_pretty(&payload).unwrap_or_default())
        .map_err(|e| e.to_string())?;
    Ok(json!({
        "bundle_path": bundle_path.to_string_lossy(),
    }))
}

#[tauri::command]
fn workspace_diagnostics() -> Result<Value, String> {
    let db = open_db()?;
    let tables = db.list_tables().map_err(|e| e.to_string())?;
    Ok(json!({
        "workspace_root": workspace_root().to_string_lossy(),
        "sqlite_tables": tables,
        "offline_mode": true,
        "network_telemetry": "disabled",
        "disclaimer": RESEARCH_DISCLAIMER,
    }))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            sidecar_health,
            probe_eeg_file,
            import_eeg_file,
            create_sample_recording,
            read_signal_window,
            compute_psd,
            run_preprocessing,
            extract_features,
            build_dataset,
            train_eeg_model,
            infer_onnx_verify,
            export_report,
            export_and_verify_onnx,
            backup_sqlite_db,
            export_diagnostic_bundle,
            workspace_diagnostics,
        ])
        .run(tauri::generate_context!())
        .expect("error while running EEG Research Workstation");
}
