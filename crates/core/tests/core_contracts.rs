use std::fs;
use std::path::Path;

use eeg_workstation_core::acquisition::{
    AcquisitionError, DeferredHardwareAdapter, LiveAcquisitionAdapter,
};
use eeg_workstation_core::inference::{
    evaluate_qc_and_channel_guard, verify_onnx_parity_gate, AbstainOutcome, PipelineManifest,
    QcThresholds, RESEARCH_DISCLAIMER,
};
use eeg_workstation_core::sidecar::{
    resolve_sidecar_paths, resolve_sidecar_paths_from, resolve_sidecar_paths_with_exe,
    SidecarRunner,
};
use eeg_workstation_core::storage::{resolve_sandboxed_path, sha256_file, ResearchDb};
use tempfile::tempdir;

#[test]
fn path_sandbox_rejects_traversal_and_unc_paths() {
    let dir = tempdir().unwrap();
    let root = dir.path();

    assert!(resolve_sandboxed_path(root, "../escape.edf").is_err());
    assert!(resolve_sandboxed_path(root, "raw/../../windows/system32").is_err());
    assert!(resolve_sandboxed_path(root, r"\\server\share\leak.edf").is_err());
    assert!(resolve_sandboxed_path(root, r"C:\absolute\bad.edf").is_err());

    let ok = resolve_sandboxed_path(root, "raw/rec-001/sub001.edf").unwrap();
    assert!(ok.starts_with(dunce_or_canonical(root)));
}

fn dunce_or_canonical(p: &Path) -> std::path::PathBuf {
    fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf())
}

#[test]
fn sqlite_migrations_create_all_12_provenance_tables_and_verify_hash() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("research.sqlite");
    let db = ResearchDb::open(&db_path).unwrap();

    let tables = db.list_tables().unwrap();
    for expected in [
        "participants",
        "sessions",
        "recordings",
        "channels",
        "events",
        "processing_runs",
        "epochs",
        "labels",
        "features",
        "models",
        "predictions",
        "audit_logs",
    ] {
        assert!(tables.contains(&expected.to_string()), "missing table {expected}");
    }

    let raw_file = dir.path().join("sample.edf");
    fs::write(&raw_file, b"EDF_BYTES_IMMUTABLE_SAMPLE").unwrap();
    let h1 = sha256_file(&raw_file).unwrap();
    let h2 = sha256_file(&raw_file).unwrap();
    assert_eq!(h1.len(), 64);
    assert_eq!(h1, h2);
}

#[test]
fn inference_guardrail_abstains_on_bad_qc_and_channel_mismatch() {
    let manifest = PipelineManifest {
        model_id: "eegnet-seed42".into(),
        pipeline_version: "1.0.0".into(),
        track: "deep_learning".into(),
        algorithm: "eegnet".into(),
        channel_order: vec!["Fp1".into(), "Fp2".into(), "F3".into(), "F4".into()],
        sfreq_hz: 256.0,
        epoch_samples: 512,
        qc_thresholds: QcThresholds {
            min_std_uv: 0.1,
            max_abs_uv: 500.0,
            max_nan_count: 0,
        },
        parity_max_diff: 3.2e-7,
        disclaimer: RESEARCH_DISCLAIMER.into(),
    };

    assert!(verify_onnx_parity_gate(manifest.parity_max_diff, 1e-5).is_ok());
    assert!(verify_onnx_parity_gate(2.5e-4, 1e-5).is_err());

    let ok_guard = evaluate_qc_and_channel_guard(
        &manifest,
        &["Fp1".into(), "Fp2".into(), "F3".into(), "F4".into()],
        12.4,
        90.0,
        0,
    );
    assert_eq!(ok_guard, AbstainOutcome::Pass);

    let bad_ch = evaluate_qc_and_channel_guard(
        &manifest,
        &["Fp2".into(), "Fp1".into(), "F3".into(), "F4".into()],
        12.4,
        90.0,
        0,
    );
    assert!(matches!(bad_ch, AbstainOutcome::Abstain { .. }));

    let bad_flat = evaluate_qc_and_channel_guard(
        &manifest,
        &["Fp1".into(), "Fp2".into(), "F3".into(), "F4".into()],
        0.01,
        0.02,
        0,
    );
    assert!(matches!(bad_flat, AbstainOutcome::Abstain { .. }));
}

#[test]
fn sidecar_health_roundtrip_returns_versions() {
    let repo_root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let cfg = resolve_sidecar_paths(repo_root);
    let runner = SidecarRunner::new(cfg);
    let resp = runner.health().unwrap();
    assert_eq!(resp["status"], "ok");
    assert!(resp["versions"]["mne"].as_str().is_some());
}

#[test]
fn packaged_exe_nested_dir_resolves_sidecar_and_p2_stays_deferred() {
    let repo_root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let nested = repo_root.join("target").join("release");
    let cfg = resolve_sidecar_paths_from(&nested);
    assert!(cfg.python_root.ends_with("python"));
    assert!(cfg.python_root.exists());

    let p2 = DeferredHardwareAdapter::default();
    assert!(!p2.is_enabled());
    assert!(matches!(p2.probe_stream(), Err(AcquisitionError::HardwareUnconfirmed)));

    let standalone = tempdir().unwrap();
    fs::create_dir_all(standalone.path().join("resources").join("python").join("eeg_worker")).unwrap();
    let standalone_cfg = resolve_sidecar_paths_from(standalone.path());
    assert!(standalone_cfg.python_root.ends_with("python"));
    assert!(standalone_cfg.python_root.exists());
}

#[test]
fn separate_workspace_resolves_bundled_runtime_from_exe_dir() {
    let exe_dir = tempdir().unwrap();
    let ws_dir = tempdir().unwrap();
    let runtime_py = exe_dir
        .path()
        .join("resources")
        .join("python")
        .join("runtime")
        .join("python.exe");
    fs::create_dir_all(runtime_py.parent().unwrap()).unwrap();
    fs::write(&runtime_py, b"").unwrap();
    fs::create_dir_all(exe_dir.path().join("resources").join("python").join("eeg_worker")).unwrap();

    let cfg = resolve_sidecar_paths_with_exe(ws_dir.path(), Some(exe_dir.path()), None);
    assert_eq!(cfg.python_exe, runtime_py);
    assert_eq!(cfg.python_root, exe_dir.path().join("resources").join("python"));
}
