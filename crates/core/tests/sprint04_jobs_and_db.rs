use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::{Duration, Instant};

use eeg_workstation_core::jobs::{JobManager, JobStatus};
use eeg_workstation_core::sidecar::{resolve_sidecar_paths, SidecarConfig, SidecarError, SidecarRunner};
use eeg_workstation_core::storage::{
    ChannelRecord, EventRecord, FeatureSetInput, ModelInput, ProcessingRunInput,
    RecordingBundleInput, ResearchDb,
};
use serde_json::json;
use tempfile::tempdir;

#[test]
fn job_manager_tracks_lifecycle_and_cancellation() {
    let mgr = JobManager::default();
    let (accepted, cancel_flag) = mgr.submit("preprocess");
    assert_eq!(accepted.status, JobStatus::Queued);
    assert!(!cancel_flag.load(std::sync::atomic::Ordering::Relaxed));

    mgr.mark_running(&accepted.job_id);
    mgr.update_progress(&accepted.job_id, "notch", 4, 7, "Applying 50 Hz notch");
    let snap = mgr.get_snapshot(&accepted.job_id).unwrap();
    assert_eq!(snap.status, JobStatus::Running);
    assert_eq!(snap.progress.as_ref().unwrap().completed_units, 4);

    assert!(mgr.request_cancel(&accepted.job_id));
    assert!(cancel_flag.load(std::sync::atomic::Ordering::Relaxed));
    mgr.mark_canceled(&accepted.job_id, Some("User canceled"));
    let canceled = mgr.get_snapshot(&accepted.job_id).unwrap();
    assert_eq!(canceled.status, JobStatus::Canceled);
    assert_eq!(canceled.outcome.unwrap().status, JobStatus::Canceled);
}

#[test]
fn sidecar_streams_progress_without_pipe_deadlock_and_supports_cancel_and_timeout() {
    let repo_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let paths = resolve_sidecar_paths(repo_root);
    let runner = SidecarRunner::new(paths.clone());

    // Fast health check first
    let health = runner.run_subcommand(&["health", "--fast"]).unwrap();
    assert_eq!(health["status"], "ok");

    // 1) Cancellation test via raw child helper (kills sleeping Python child in < 1.5s)
    let cancel_flag = Arc::new(AtomicBool::new(false));
    let cancel_trigger = Arc::clone(&cancel_flag);
    let handle = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(150));
        cancel_trigger.store(true, std::sync::atomic::Ordering::Relaxed);
    });

    let t0 = Instant::now();
    let sleep_res = runner.run_python_inline_with_events(
        "import time; time.sleep(10)",
        Duration::from_secs(10),
        &cancel_flag,
        &mut |_| {},
    );
    handle.join().unwrap();
    assert!(matches!(sleep_res, Err(SidecarError::Canceled)));
    assert!(t0.elapsed() < Duration::from_secs(2), "Cancellation took too long: {:?}", t0.elapsed());

    // 2) Watchdog timeout test
    let no_cancel = AtomicBool::new(false);
    let t1 = Instant::now();
    let timeout_res = runner.run_python_inline_with_events(
        "import time; time.sleep(10)",
        Duration::from_millis(250),
        &no_cancel,
        &mut |_| {},
    );
    assert!(matches!(timeout_res, Err(SidecarError::Timeout(_))));
    assert!(t1.elapsed() < Duration::from_secs(2));

    // 3) Dual pipe buffer pressure test: 90 KB stderr + streaming progress + ok payload
    let mut events = Vec::new();
    let stress_res = runner
        .run_python_inline_with_events(
            r#"
import json, sys
sys.stderr.write("WARN " * 18000 + "\n")
sys.stderr.flush()
print(json.dumps({"event": "progress", "stage": "test", "completed": 1, "total": 2, "message": "Half"}), flush=True)
print(json.dumps({"status": "ok", "bytes": 90000}), flush=True)
"#,
            Duration::from_secs(5),
            &no_cancel,
            &mut |evt| events.push(evt),
        )
        .unwrap();
    assert_eq!(stress_res["status"], "ok");
    assert_eq!(events.len(), 1);
    assert_eq!(events[0]["stage"], "test");

    // 4) Non-existent python executable cleanly reports Io error rather than panicking
    let bad_runner = SidecarRunner::new(SidecarConfig {
        python_exe: "Z:\\nonexistent_python_bin.exe".into(),
        python_root: paths.python_root,
    });
    assert!(bad_runner.run_subcommand(&["health", "--fast"]).is_err());
}

#[test]
fn sqlite_repository_persists_channel_bad_annotations_and_subject_labels_across_reopen() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("database").join("research.sqlite");
    {
        let mut db = ResearchDb::open(&db_path).unwrap();
        db.register_imported_recording(&RecordingBundleInput {
            participant_id: "sub-201".into(),
            consent_ref: "IRB-2026-201".into(),
            session_id: "ses-201".into(),
            protocol_name: "Stroop".into(),
            recording_id: "rec-201".into(),
            raw_rel_path: "data/raw/rec-201/sub-201.edf".into(),
            format: "edf".into(),
            sha256: "f".repeat(64),
            sfreq_hz: 256.0,
            duration_s: 20.0,
            channels: vec![
                ChannelRecord {
                    ch_index: 0,
                    name: "Fp1".into(),
                    ch_type: "eeg".into(),
                    unit: "µV".into(),
                    montage: "10-20".into(),
                    is_bad: false,
                },
                ChannelRecord {
                    ch_index: 1,
                    name: "F3".into(),
                    ch_type: "eeg".into(),
                    unit: "µV".into(),
                    montage: "10-20".into(),
                    is_bad: false,
                },
            ],
            events: vec![EventRecord {
                onset_s: 2.0,
                duration_s: 3.0,
                code: "Baseline".into(),
                description: "Baseline".into(),
            }],
            created_at: "2026-11-20T01:00:00Z".into(),
        })
        .unwrap();

        db.set_channel_bad("rec-201", "F3", true).unwrap();
        db.add_event_annotation("rec-201", 8.5, 2.0, "Task", "Task", "2026-11-20T01:01:00Z")
            .unwrap();
        db.record_processing_run(&ProcessingRunInput {
            id: "run-201".into(),
            recording_id: "rec-201".into(),
            params_json: "{}".into(),
            qc_summary_json: "{}".into(),
            qc_passed: true,
            pipeline_version: "1.0.0".into(),
            lib_versions_json: "{}".into(),
            output_path: "data/processed/rec-201/epochs_clean-epo.fif".into(),
            epoch_intervals: vec![(0, 0.0, 2.0, 512, true)],
            created_at: "2026-11-20T01:02:00Z".into(),
        })
        .unwrap();
        db.record_feature_set(&FeatureSetInput {
            id: "feat-201".into(),
            processing_run_id: "run-201".into(),
            parquet_path: "data/features/rec-201.parquet".into(),
            feature_schema_json: "{}".into(),
            sha256: "e".repeat(64),
            created_at: "2026-11-20T01:03:00Z".into(),
        })
        .unwrap();
        db.upsert_subject_label("sub-201", "rec-201", "Stressor", 22.0, 14.0, "2026-11-20T01:04:00Z")
            .unwrap();
        db.register_model(&ModelInput {
            id: "mdl-201".into(),
            model_name: "svm_rbf-seed42".into(),
            track: "classical_ml".into(),
            onnx_path: "models/svm/model.onnx".into(),
            manifest_path: "models/svm/pipeline_manifest.json".into(),
            parity_max_diff: 1.0e-7,
            loso_metrics_json: json!({"macro_f1": 0.91, "balanced_accuracy": 0.92, "ece": 0.03, "confusion_matrix": [[5, 0], [1, 5]]}).to_string(),
            created_at: "2026-11-20T01:05:00Z".into(),
        })
        .unwrap();
    }

    let reopened = ResearchDb::open(&db_path).unwrap();
    let list = reopened.list_recordings().unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].recording_id, "rec-201");

    let bundle = reopened.load_recording_session("rec-201").unwrap().unwrap();
    assert!(bundle.channels.iter().find(|c| c.name == "F3").unwrap().is_bad);
    assert_eq!(bundle.events.len(), 2);
    assert_eq!(bundle.latest_run.as_ref().unwrap().id, "run-201");
    assert_eq!(bundle.latest_feature.as_ref().unwrap().id, "feat-201");

    let subjects = reopened.list_study_subjects().unwrap();
    assert_eq!(subjects.len(), 1);
    assert_eq!(subjects[0].pss_score, Some(22.0));
    assert_eq!(subjects[0].label_value, Some(1));

    let models = reopened.list_models().unwrap();
    assert_eq!(models.len(), 1);
    assert_eq!(models[0].id, "mdl-201");
}
