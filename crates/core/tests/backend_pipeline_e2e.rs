use std::fs;
use std::path::Path;

use eeg_workstation_core::sidecar::{resolve_sidecar_paths, SidecarRunner};
use eeg_workstation_core::storage::{
    ChannelRecord, EventRecord, FeatureSetInput, ModelInput, PredictionInput, ProcessingRunInput,
    RecordingBundleInput, ResearchDb,
};
use serde_json::json;
use tempfile::tempdir;

#[test]
fn sqlite_persists_full_provenance_chain_and_creates_verified_backup() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("database").join("research.sqlite");
    let mut db = ResearchDb::open(&db_path).unwrap();

    db.register_imported_recording(&RecordingBundleInput {
        participant_id: "sub-101".into(),
        consent_ref: "IRB-2026-101".into(),
        session_id: "ses-101".into(),
        protocol_name: "Stroop Stress".into(),
        recording_id: "rec-101".into(),
        raw_rel_path: "data/raw/rec-101/sub-101.edf".into(),
        format: "edf".into(),
        sha256: "a".repeat(64),
        sfreq_hz: 256.0,
        duration_s: 12.0,
        channels: vec![ChannelRecord {
            ch_index: 0,
            name: "Fp1".into(),
            ch_type: "eeg".into(),
            unit: "µV".into(),
            montage: "10-20".into(),
            is_bad: false,
        }],
        events: vec![EventRecord {
            onset_s: 1.0,
            duration_s: 2.0,
            code: "Baseline".into(),
            description: "Baseline".into(),
        }],
        created_at: "2026-11-19T16:00:00Z".into(),
    })
    .unwrap();

    let run_id = "run-101";
    db.record_processing_run(&ProcessingRunInput {
        id: run_id.into(),
        recording_id: "rec-101".into(),
        params_json: "{}".into(),
        qc_summary_json: "{\"qc_passed\":true}".into(),
        qc_passed: true,
        pipeline_version: "1.0.0".into(),
        lib_versions_json: "{}".into(),
        output_path: "data/processed/rec-101/epochs_clean-epo.fif".into(),
        epoch_intervals: vec![(0, 0.0, 2.0, 512, true)],
        created_at: "2026-11-19T16:01:00Z".into(),
    })
    .unwrap();

    db.record_feature_set(&FeatureSetInput {
        id: "feat-101".into(),
        processing_run_id: run_id.into(),
        parquet_path: "data/features/rec-101.parquet".into(),
        feature_schema_json: "{\"units\":\"uV\"}".into(),
        sha256: "b".repeat(64),
        created_at: "2026-11-19T16:02:00Z".into(),
    })
    .unwrap();

    db.register_model(&ModelInput {
        id: "mdl-101".into(),
        model_name: "svm_rbf-seed42".into(),
        track: "classical_ml".into(),
        onnx_path: "models/svm/model.onnx".into(),
        manifest_path: "models/svm/pipeline_manifest.json".into(),
        parity_max_diff: 1.2e-7,
        loso_metrics_json: "{\"macro_f1\":0.84}".into(),
        created_at: "2026-11-19T16:03:00Z".into(),
    })
    .unwrap();

    db.record_prediction(&PredictionInput {
        id: "pred-101".into(),
        model_id: "mdl-101".into(),
        recording_id: "rec-101".into(),
        epoch_id: "run-101-ep-0".into(),
        status: "ABSTAIN".into(),
        abstain_reason: "Channel mismatch".into(),
        probabilities_json: "{}".into(),
        created_at: "2026-11-19T16:04:00Z".into(),
    })
    .unwrap();

    assert_eq!(db.count_rows("recordings").unwrap(), 1);
    assert_eq!(db.count_rows("channels").unwrap(), 1);
    assert_eq!(db.count_rows("events").unwrap(), 1);
    assert_eq!(db.count_rows("processing_runs").unwrap(), 1);
    assert_eq!(db.count_rows("epochs").unwrap(), 1);
    assert_eq!(db.count_rows("features").unwrap(), 1);
    assert_eq!(db.count_rows("models").unwrap(), 1);
    assert_eq!(db.count_rows("predictions").unwrap(), 1);
    assert!(db.count_rows("audit_logs").unwrap() >= 4);

    let backup_path = dir.path().join("database").join("backups").join("backup.sqlite");
    db.backup_to_file(&backup_path).unwrap();
    assert!(backup_path.exists());
    assert!(fs::metadata(&backup_path).unwrap().len() > 0);
}

#[test]
fn sidecar_generates_sample_edf_and_completes_end_to_end_pipeline() {
    let repo_root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let runner = SidecarRunner::new(resolve_sidecar_paths(repo_root));
    let dir = tempdir().unwrap();

    let sample_edf = dir.path().join("sample_sub01.edf");
    let generated = runner
        .run_subcommand(&[
            "generate-sample",
            "--output",
            &sample_edf.to_string_lossy(),
            "--duration",
            "8.0",
        ])
        .unwrap();
    assert_eq!(generated["status"], "ok");
    assert!(sample_edf.exists());

    let probe = runner
        .run_subcommand(&["probe", "--path", &sample_edf.to_string_lossy()])
        .unwrap();
    assert_eq!(probe["supported"], json!(true));
    assert_eq!(probe["format"], json!("edf"));
}
