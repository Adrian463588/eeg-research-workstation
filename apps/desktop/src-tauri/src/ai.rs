use super::*;

#[tauri::command]
pub async fn probe_ollama_runtime() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        make_runner(&root).run_subcommand(&["probe-ollama"]).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn start_ollama_runtime(approved: bool) -> Result<Value, String> {
    if !approved {
        return Err("Starting the local Ollama service requires explicit user approval.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        make_runner(&root)
            .run_subcommand(&["start-ollama", "--approved"])
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn install_ollama_official(approved: bool) -> Result<Value, String> {
    if !approved {
        return Err("Downloading or installing the official Ollama installer requires explicit user approval.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        make_runner(&root)
            .run_subcommand(&["install-ollama", "--approved"])
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pull_ollama_model(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    model: String,
    approved: bool,
) -> Result<JobAccepted, String> {
    if !approved {
        return Err("Downloading an Ollama model requires explicit user approval.".into());
    }
    let clean = model.trim().to_string();
    if clean.is_empty() {
        return Err("Model identifier must not be empty.".into());
    }
    let accepted = spawn_background_job(app, Arc::clone(&state.jobs), "ollama_pull", move |_, cancel_flag, emit| {
        let root = workspace_root();
        emit("pull", 0, 100, &format!("Downloading local quantized model {clean}..."));
        let res = make_runner(&root)
            .run_subcommand_with_events(
                &["pull-ollama", "--model", &clean, "--approved"],
                std::time::Duration::from_secs(600),
                cancel_flag,
                &mut |prog| {
                    let msg = prog["message"].as_str().unwrap_or("Downloading model layers...");
                    let completed = prog["completed"].as_u64().unwrap_or(0);
                    let total = prog["total"].as_u64().unwrap_or(1).max(1);
                    emit("pull", completed, total, msg);
                },
            )
            .map_err(|e| ("OLLAMA_PULL_ERROR".into(), e.to_string()))?;
        Ok((res, vec![], json!({ "model": clean })))
    });
    Ok(accepted)
}

#[tauri::command]
pub async fn save_ollama_cloud_key(api_key: String) -> Result<Value, String> {
    let trimmed = api_key.trim().to_string();
    if trimmed.is_empty() {
        return Err("API key must not be empty.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let tmp = std::env::temp_dir().join(format!("eeg_key_{}.json", unix_ms()));
        let payload = json!({ "api_key": trimmed });
        fs::write(&tmp, payload.to_string()).map_err(|e| e.to_string())?;
        let res = make_runner(&root)
            .run_subcommand(&["save-ollama-key", "--payload-json", &tmp.to_string_lossy()])
            .map_err(|e| e.to_string());
        // Overwrite and remove temporary key file immediately
        let _ = fs::write(&tmp, "{}");
        let _ = fs::remove_file(&tmp);
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_ollama_cloud_key() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        make_runner(&root).run_subcommand(&["delete-ollama-key"]).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn clean_local_path(p: &Path) -> String {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        let bytes = rest.as_bytes();
        if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && (bytes[2] == b'\\' || bytes[2] == b'/') {
            return rest.to_string();
        }
    }
    s.to_string()
}

fn find_latest_qeeg_run_dir(root: &Path, recording_id: Option<&str>, require_batch: bool) -> Option<PathBuf> {
    let qeeg_dir = root.join("data").join("qeeg");
    if !qeeg_dir.is_dir() {
        return None;
    }
    let mut dirs: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    if let Ok(entries) = fs::read_dir(&qeeg_dir) {
        for entry in entries.flatten() {
            let folder = entry.path();
            if !folder.is_dir() {
                continue;
            }
            let outcome = folder.join("outcome.json");
            if outcome.is_file() {
                if let Ok(mtime) = fs::metadata(&outcome).and_then(|m| m.modified()) {
                    dirs.push((mtime, folder));
                }
            }
        }
    }
    dirs.sort_by(|a, b| b.0.cmp(&a.0));

    for (_t, folder) in dirs {
        let Ok(out_txt) = fs::read_to_string(folder.join("outcome.json")) else {
            continue;
        };
        let Ok(out_val) = serde_json::from_str::<Value>(&out_txt) else {
            continue;
        };
        let item_count = out_val["items"].as_array().map(|a| a.len()).unwrap_or(0);
        if item_count == 0 {
            continue;
        }
        if require_batch && item_count < 2 {
            continue;
        }
        if let Some(rec) = recording_id {
            let mut matched = false;
            if let Ok(items) = fs::read_dir(&folder) {
                for ent in items.flatten() {
                    let p = ent.path();
                    if p.is_dir() && ent.file_name().to_string_lossy().starts_with("item-") {
                        let man_p = p.join("figure_manifest.json");
                        if let Ok(m_txt) = fs::read_to_string(&man_p) {
                            if let Ok(m_val) = serde_json::from_str::<Value>(&m_txt) {
                                if m_val["inputs"][0]["identity"]["recording_id"].as_str() == Some(rec) {
                                    matched = true;
                                    break;
                                }
                            }
                        }
                    }
                }
            }
            if !matched {
                continue;
            }
        }
        return Some(folder);
    }
    None
}

fn find_latest_qeeg_summary(root: &Path, recording_id: Option<&str>) -> Option<Value> {
    let qeeg_dir = root.join("reports").join("qeeg");
    if !qeeg_dir.is_dir() {
        return None;
    }
    let mut candidates: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    if let Ok(entries) = fs::read_dir(&qeeg_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let direct = path.join("qeeg_metrics.json");
            let single = path.join("metrics.json");
            for f in [direct, single] {
                if f.is_file() {
                    if let Ok(meta) = fs::metadata(&f) {
                        if let Ok(mtime) = meta.modified() {
                            candidates.push((mtime, f));
                        }
                    }
                }
            }
        }
    }
    candidates.sort_by(|a, b| b.0.cmp(&a.0));
    for (_t, f) in candidates {
        if let Ok(text) = fs::read_to_string(&f) {
            if let Ok(val) = serde_json::from_str::<Value>(&text) {
                if let Some(rec) = recording_id {
                    let match_rec = val.get("recording_id").and_then(|v| v.as_str()) == Some(rec)
                        || val["provenance"].get("recording_id").and_then(|v| v.as_str()) == Some(rec);
                    if !match_rec {
                        continue;
                    }
                }
                return Some(val);
            }
        }
    }
    None
}

#[tauri::command]
pub async fn build_ai_evidence_packet(scope: Value) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let db = open_db(&root)?;
        let analysis_kind = scope
            .get("analysis_kind")
            .and_then(|v| v.as_str())
            .unwrap_or("workspace_summary");
        let batch_mode = scope.get("batch_mode").and_then(|v| v.as_bool()).unwrap_or(false)
            || analysis_kind == "batch_qeeg";

        let mut rec_id = scope
            .get("recording_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        if rec_id.is_none() && !batch_mode {
            if let Ok(recs) = db.list_recordings() {
                if let Some(latest) = recs.into_iter().next() {
                    rec_id = Some(latest.recording_id);
                }
            }
        }

        let model_id = scope
            .get("model_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let stage = scope
            .get("stage")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| matches!(*s, "raw" | "cleaned" | "preprocessed"))
            .unwrap_or("preprocessed");

        let mut raw_abs_path: Option<PathBuf> = None;
        let mut features_pq_abs: Option<PathBuf> = None;
        let mut participant_id = scope
            .get("participant_id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let mut session_id = scope
            .get("session_id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        if let Some(ref rid) = rec_id {
            if let Ok(Some(bundle)) = db.load_recording_session(rid) {
                if participant_id.is_empty() {
                    participant_id = bundle.summary.participant_id.clone();
                }
                if session_id.is_empty() {
                    session_id = bundle.summary.session_id.clone();
                }
                if let Ok(p) = eeg_workstation_core::storage::resolve_sandboxed_path(&root, &bundle.summary.raw_rel_path) {
                    if p.is_file() {
                        raw_abs_path = Some(p);
                    }
                }
                if let Some(feat_row) = bundle.latest_feature {
                    if let Ok(fp) = eeg_workstation_core::storage::resolve_sandboxed_path(&root, &feat_row.parquet_path) {
                        if fp.is_file() {
                            features_pq_abs = Some(fp);
                        }
                    }
                }
            }
        }

        let explicit_qeeg_run_id = scope
            .get("qeeg_run_id")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|id| root.join("data").join("qeeg").join(id))
            .filter(|p| p.is_dir());

        let qeeg_run_dir = explicit_qeeg_run_id.or_else(|| {
            if stage == "raw" {
                None
            } else if batch_mode {
                find_latest_qeeg_run_dir(&root, None, true)
                    .or_else(|| find_latest_qeeg_run_dir(&root, None, false))
            } else {
                find_latest_qeeg_run_dir(&root, rec_id.as_deref(), false)
            }
        });

        let mut qeeg_summary = scope.get("qeeg_summary").cloned().filter(|v| !v.is_null());
        if qeeg_summary.is_none() && qeeg_run_dir.is_none() && stage != "raw" && !batch_mode {
            qeeg_summary = find_latest_qeeg_summary(&root, rec_id.as_deref());
        }

        let mut statistics_bundle = scope.get("statistics_bundle").cloned().filter(|v| !v.is_null());
        let mut eda_summary = scope.get("eda_summary").cloned().filter(|v| !v.is_null());
        if (statistics_bundle.is_none() || eda_summary.is_none()) && stage != "raw" && !batch_mode {
            if let Ok(runs) = db.list_statistics_runs() {
                let matched_run = runs.into_iter().find(|r| {
                    rec_id.as_ref().map(|id| &r.recording_id == id).unwrap_or(true)
                });
                if let Some(first) = matched_run {
                    if let Ok(Some(bundle)) = db.load_statistics_run(&first.id) {
                        if statistics_bundle.is_none() {
                            if let Ok(parsed) = serde_json::from_str::<Value>(&bundle.test_result_json) {
                                let has_est = parsed["status"].as_str() == Some("ESTIMATED")
                                    || parsed["effective_n"].as_u64().is_some_and(|n| n > 0)
                                    || parsed["pairs"].as_array().is_some_and(|a| !a.is_empty());
                                if has_est {
                                    statistics_bundle = Some(parsed);
                                }
                            }
                        }
                        if eda_summary.is_none() {
                            if let Ok(parsed_eda) = serde_json::from_str::<Value>(&bundle.eda_json) {
                                if parsed_eda.get("n_channels").is_some() || parsed_eda.get("channel_stats").is_some() {
                                    eda_summary = Some(parsed_eda);
                                }
                            }
                        }
                    }
                }
            }
        }

        let feature_summary = scope.get("feature_summary").cloned().filter(|v| !v.is_null());

        let mut ml_metrics = scope.get("ml_metrics").cloned().filter(|v| !v.is_null());
        if ml_metrics.is_none() && stage != "raw" && !batch_mode {
            if let Ok(models) = db.list_models() {
                let picked = if let Some(ref mid) = model_id {
                    models.into_iter().find(|m| &m.id == mid)
                } else {
                    models.into_iter().next()
                };
                if let Some(mdl) = picked {
                    if let Ok(parsed) = serde_json::from_str::<Value>(&mdl.loso_metrics_json) {
                        ml_metrics = Some(parsed);
                    }
                }
            }
        }

        let mut clean_scope = scope.as_object().cloned().unwrap_or_default();
        clean_scope.entry("workspace_path").or_insert_with(|| json!(clean_local_path(&root)));

        let should_snapshot = raw_abs_path.is_some()
            || qeeg_run_dir.is_some()
            || batch_mode
            || features_pq_abs.is_some()
            || qeeg_summary.is_some()
            || statistics_bundle.is_some()
            || eda_summary.is_some()
            || feature_summary.is_some()
            || ml_metrics.is_some()
            || root.join("analyses").is_dir()
            || scope.get("resolve_snapshot").and_then(|v| v.as_bool()).unwrap_or(false);

        let mut packet_val = if should_snapshot {
            let snap_payload = json!({
                "workspace_root": clean_local_path(&root),
                "stage": stage,
                "raw_path": raw_abs_path.as_ref().map(|p| clean_local_path(p)),
                "recording_id": rec_id.clone().unwrap_or_default(),
                "participant_id": participant_id,
                "session_id": session_id,
                "condition": scope.get("condition").cloned().unwrap_or(Value::Null),
                "window_seconds": scope.get("window_seconds").cloned().unwrap_or(Value::Null),
                "qeeg_summary": qeeg_summary,
                "qeeg_run_dir": qeeg_run_dir.as_ref().map(|p| clean_local_path(p)),
                "batch_mode": batch_mode,
                "statistics_bundle": statistics_bundle,
                "eda_summary": eda_summary,
                "feature_summary": feature_summary,
                "features_parquet_path": features_pq_abs.as_ref().map(|p| clean_local_path(p)),
                "ml_metrics": ml_metrics,
            });
            let tmp = std::env::temp_dir().join(format!("eeg_snap_{}.json", unix_ms()));
            fs::write(&tmp, snap_payload.to_string()).map_err(|e| e.to_string())?;
            let res = make_runner(&root)
                .run_subcommand(&["resolve-snapshot", "--payload-json", &tmp.to_string_lossy()])
                .map_err(|e| e.to_string());
            let _ = fs::remove_file(&tmp);
            res?
        } else {
            let payload = json!({
                "scope": Value::Object(clean_scope),
                "qeeg_summary": qeeg_summary,
                "statistics_bundle": statistics_bundle,
                "eda_summary": eda_summary,
                "feature_summary": feature_summary,
                "ml_metrics": ml_metrics,
            });
            let tmp = std::env::temp_dir().join(format!("eeg_ev_{}.json", unix_ms()));
            fs::write(&tmp, payload.to_string()).map_err(|e| e.to_string())?;
            let res = make_runner(&root)
                .run_subcommand(&["build-evidence", "--payload-json", &tmp.to_string_lossy()])
                .map_err(|e| e.to_string());
            let _ = fs::remove_file(&tmp);
            res?
        };

        // Attach relevant retrieved knowledge references immediately so Sources / References drawer is populated
        let mut fkeys: Vec<String> = packet_val["features"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.get("metric").or_else(|| item.get("name")).and_then(|v| v.as_str()).map(str::to_string))
                    .take(10)
                    .collect()
            })
            .unwrap_or_default();
        if fkeys.is_empty() && qeeg_run_dir.is_some() {
            fkeys.push("qeeg".into());
        }
        let kb_query = if batch_mode {
            "batch qeeg spectral power session comparison participants limitation"
        } else if qeeg_summary.is_some() || qeeg_run_dir.is_some() {
            "qeeg spectral band power scalp topography frontal alpha asymmetry signal quality"
        } else if stage == "raw" {
            "raw eeg signal quality artifacts reference montage"
        } else {
            analysis_kind
        };
        let kb_payload = json!({
            "query": kb_query,
            "stage": stage,
            "feature_keys": fkeys,
            "qc_status": packet_val["qc"]["status"].as_str().unwrap_or("unknown"),
            "top_k": 5,
        });
        let kb_tmp = std::env::temp_dir().join(format!("eeg_kb_{}.json", unix_ms()));
        if fs::write(&kb_tmp, kb_payload.to_string()).is_ok() {
            if let Ok(kb_res) = make_runner(&root).run_subcommand(&["retrieve-knowledge", "--payload-json", &kb_tmp.to_string_lossy()]) {
                packet_val["retrieved_kb"] = kb_res;
            }
            let _ = fs::remove_file(&kb_tmp);
        }
        Ok(packet_val)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn run_ai_assistant_chat(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    request: Value,
) -> Result<Value, String> {
    let cancel_flag = Arc::new(AtomicBool::new(false));
    let cancel_key = format!("aichat-{}", unix_ms());
    if let Ok(mut map) = state.ai_cancels.lock() {
        map.insert(cancel_key.clone(), Arc::clone(&cancel_flag));
    }
    let map_ref = Arc::clone(&state.ai_cancels);
    let cancel_key_inner = cancel_key.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let prompt = request["prompt"].as_str().unwrap_or("").trim().to_string();
        if prompt.is_empty() {
            return Err("Prompt must not be empty.".into());
        }
        let mode = request["mode"].as_str().unwrap_or("local").to_string();
        let model = request["model"].as_str().unwrap_or("gemma3:1b").to_string();
        let consent_approved = request["consent_approved"].as_bool().unwrap_or(false);
        let session_id = request["session_id"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("aisess-{}", unix_ms()));
        let title = request["title"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| prompt.chars().take(48).collect());
        let evidence_packet = request["evidence_packet"].clone();
        let history = request["history"].clone();
        let req_id = request["request_id"].as_str().unwrap_or(&cancel_key_inner).to_string();

        let has_snapshot = evidence_packet
            .get("snapshot_id")
            .and_then(|v| v.as_str())
            .is_some_and(|s| !s.trim().is_empty());
        let use_rag = request["use_rag"].as_bool().unwrap_or(false) || has_snapshot;
        let mut py_obj = serde_json::Map::new();
        py_obj.insert("prompt".into(), json!(prompt));
        py_obj.insert("evidence_packet".into(), evidence_packet.clone());
        if has_snapshot {
            py_obj.insert("snapshot".into(), evidence_packet.clone());
        }
        py_obj.insert("use_rag".into(), json!(use_rag));
        py_obj.insert("mode".into(), json!(mode));
        py_obj.insert("model".into(), json!(model));
        py_obj.insert("history".into(), if history.is_array() { history } else { json!([]) });
        py_obj.insert("consent_approved".into(), json!(consent_approved));
        let py_payload = Value::Object(py_obj);
        let tmp = std::env::temp_dir().join(format!("eeg_chat_{}.json", unix_ms()));
        fs::write(&tmp, py_payload.to_string()).map_err(|e| e.to_string())?;
        let sid_ev = session_id.clone();
        let res = make_runner(&root)
            .run_subcommand_with_events(
                &["assistant-chat", "--payload-json", &tmp.to_string_lossy()],
                std::time::Duration::from_secs(180),
                &cancel_flag,
                &mut |prog| {
                    if prog["stage"].as_str() == Some("ai_token") {
                        let tok = prog["message"].as_str().unwrap_or("");
                        if !tok.is_empty() {
                            let _ = app.emit(
                                "ai-token",
                                json!({ "request_id": req_id, "session_id": sid_ev, "token": tok }),
                            );
                        }
                    }
                },
            )
            .map_err(|e| e.to_string());
        let _ = fs::remove_file(&tmp);

        let mut outcome = res?;
        outcome["session_id"] = json!(session_id);

        // Persist user prompt and assistant outcome cleanly in SQLite
        let db = open_db(&root)?;
        let now = utc_timestamp_iso();
        let scope = &evidence_packet["scope"];
        let scope_key = scope["scope_key"].as_str().unwrap_or("workspace").to_string();
        db.upsert_ai_session(&eeg_workstation_core::storage::AiSessionInput {
            id: session_id.clone(),
            title,
            scope_key: scope_key.clone(),
            workspace_path: scope["workspace_path"].as_str().unwrap_or_default().to_string(),
            recording_id: scope["recording_id"].as_str().unwrap_or_default().to_string(),
            participant_id: scope["participant_id"].as_str().unwrap_or_default().to_string(),
            session_id: scope["session_id"].as_str().unwrap_or_default().to_string(),
            analysis_revision: evidence_packet["analysis_revision"].as_str().unwrap_or_default().to_string(),
            model_name: model.clone(),
            execution_mode: mode.clone(),
            created_at: now.clone(),
            updated_at: now.clone(),
        })
        .map_err(|e| e.to_string())?;

        let msg_ts = unix_ms();
        let ev_sha = evidence_packet["evidence_packet_sha256"].as_str().unwrap_or_default().to_string();
        db.append_ai_message(&eeg_workstation_core::storage::AiMessageInput {
            id: format!("aimsg-u-{msg_ts}"),
            session_id: session_id.clone(),
            role: "user".into(),
            status: "completed".into(),
            raw_prompt: prompt.clone(),
            response_markdown: prompt,
            structured_json: "{}".into(),
            evidence_packet_sha256: ev_sha.clone(),
            scope_key: scope_key.clone(),
            model_name: model.clone(),
            execution_mode: mode.clone(),
            created_at: now.clone(),
        })
        .map_err(|e| e.to_string())?;

        db.append_ai_message(&eeg_workstation_core::storage::AiMessageInput {
            id: format!("aimsg-a-{}", msg_ts + 1),
            session_id: session_id.clone(),
            role: "assistant".into(),
            status: outcome["status"].as_str().unwrap_or("completed").to_string(),
            raw_prompt: String::new(),
            response_markdown: outcome["response_markdown"].as_str().unwrap_or_default().to_string(),
            structured_json: outcome.to_string(),
            evidence_packet_sha256: ev_sha,
            scope_key,
            model_name: model,
            execution_mode: mode,
            created_at: now,
        })
        .map_err(|e| e.to_string())?;

        Ok(outcome)
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut map) = map_ref.lock() {
        map.remove(&cancel_key);
    }
    result
}

#[tauri::command]
pub async fn cancel_ai_chat(state: tauri::State<'_, AppState>) -> Result<bool, String> {
    if let Ok(map) = state.ai_cancels.lock() {
        for flag in map.values() {
            flag.store(true, std::sync::atomic::Ordering::SeqCst);
        }
        return Ok(!map.is_empty());
    }
    Ok(false)
}

#[tauri::command]
pub async fn list_ai_sessions() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let rows = open_db(&root)?.list_ai_sessions().map_err(|e| e.to_string())?;
        Ok(json!(rows))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn load_ai_session(session_id: String) -> Result<Option<Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let found = open_db(&root)?.load_ai_session(&session_id).map_err(|e| e.to_string())?;
        Ok(found.map(|(session, messages)| json!({ "session": session, "messages": messages })))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_ai_session(session_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        open_db(&root)?.delete_ai_session(&session_id).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn retrieve_eeg_knowledge(payload: Value) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let tmp = std::env::temp_dir().join(format!("eeg_rag_q_{}.json", unix_ms()));
        fs::write(&tmp, payload.to_string()).map_err(|e| e.to_string())?;
        let res = make_runner(&root)
            .run_subcommand(&["retrieve-knowledge", "--payload-json", &tmp.to_string_lossy()])
            .map_err(|e| e.to_string());
        let _ = fs::remove_file(&tmp);
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn export_ai_session(session_id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = workspace_root();
        let (session, messages) = open_db(&root)?
            .load_ai_session(&session_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| format!("AI session '{session_id}' not found."))?;
        let out_dir = root.join("reports").join("ai-sessions");
        fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;
        let stamp = unix_ms();
        let md_path = out_dir.join(format!("ai-session-{stamp}.md"));
        let json_path = out_dir.join(format!("ai-session-{stamp}.json"));

        let mut md = format!(
            "# GelombangAI Research Report: {}\n\n- Scope: `{}`\n- Recording: `{}`\n- Participant: `{}`\n- Model: `{}` ({})\n- Analysis Revision: `{}`\n- Review Notice: RESEARCH ANALYSIS ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS\n\n---\n\n",
            session.title,
            session.scope_key,
            session.recording_id,
            session.participant_id,
            session.model_name,
            session.execution_mode,
            session.analysis_revision
        );
        for msg in &messages {
            md.push_str(&format!("## {} ({})\n\n{}\n\n", msg.role.to_uppercase(), msg.status, msg.response_markdown));
            if let Ok(parsed) = serde_json::from_str::<Value>(&msg.structured_json) {
                if let Some(kb_sha) = parsed["retrieved_kb"]["kb_sha256"].as_str() {
                    md.push_str(&format!("- Knowledge Bank SHA-256: `{kb_sha}` (`pending_domain_review`)\n"));
                }
                if let Some(dig) = parsed["model_digest"].as_str() {
                    md.push_str(&format!("- Model Digest: `{dig}`\n"));
                }
                if let Some(fb) = parsed["fallback_used"].as_bool() {
                    md.push_str(&format!("- Deterministic Evidence-Only Fallback: `{fb}`\n"));
                }
                md.push('\n');
            }
        }
        fs::write(&md_path, md).map_err(|e| e.to_string())?;
        let bundle = json!({ "session": session, "messages": messages, "disclaimer": RESEARCH_DISCLAIMER });
        fs::write(&json_path, serde_json::to_string_pretty(&bundle).unwrap_or_default()).map_err(|e| e.to_string())?;
        Ok(json!({ "markdown_path": md_path.to_string_lossy(), "json_path": json_path.to_string_lossy() }))
    })
    .await
    .map_err(|e| e.to_string())?
}
