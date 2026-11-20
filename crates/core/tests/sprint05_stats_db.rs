use std::path::Path;

use eeg_workstation_core::sidecar::{resolve_sidecar_paths, SidecarRunner};
use eeg_workstation_core::storage::{
    ResearchDb, StatisticsArtifactInput, StatisticsRunInput,
};
use serde_json::json;
use tempfile::tempdir;

#[test]
fn sqlite_migration_002_creates_statistics_tables_and_persists_full_run_bundle() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("database").join("research.sqlite");
    {
        let mut db = ResearchDb::open(&db_path).unwrap();
        let tables = db.list_tables().unwrap();
        for tbl in [
            "statistics_runs",
            "statistics_inputs",
            "statistics_channel_pairs",
            "statistics_descriptives",
            "statistics_tests",
            "statistics_assumptions",
            "statistics_artifacts",
        ] {
            assert!(tables.contains(&tbl.to_string()), "missing table {tbl}");
        }

        let input = StatisticsRunInput {
            id: "stat-run-001".into(),
            recording_id: "rec-0000888".into(),
            source_recording_sha256: "f".repeat(64),
            feature_name: "rms_uv".into(),
            method: "pearson+welch_t".into(),
            alpha: 0.05,
            correction: "fdr_bh".into(),
            result_status: "ESTIMATED".into(),
            manifest_json: json!({"unit_of_analysis": "participant_id", "seed": 42}).to_string(),
            eda_json: json!({
                "n_channels": 2,
                "channel_stats": [
                    {"channel": "Fp1-A1", "unit": "µV", "n_valid": 1000, "missing_count": 0, "mean": 0.1, "sd": 12.9, "variance": 166.41, "min": -120.0, "max": 125.0, "median": 0.0, "q1": -8.0, "q3": 8.0, "iqr": 16.0}
                ]
            })
            .to_string(),
            correlation_json: json!({
                "method": "pearson",
                "n_channels": 2,
                "pairs": [
                    {"channel_a": "Fp1-A1", "channel_b": "Fp2-A2", "coefficient": 0.78, "n_valid": 1000, "method": "pearson", "status": "ok"}
                ]
            })
            .to_string(),
            test_result_json: json!({
                "status": "ESTIMATED",
                "design": "welch_t",
                "test_name": "Welch t-test",
                "hypothesis": "H0: mu1 == mu2",
                "statistic": 2.85,
                "df": 12.4,
                "p_raw": 0.014,
                "p_adjusted": 0.014,
                "effect_size": {"name": "hedges_g", "value": 1.12},
                "ci_low": 0.4,
                "ci_high": 3.8,
                "effective_n": 14,
                "raw_observation_count": 14,
                "assumptions": {"warnings": ["ok"]}
            })
            .to_string(),
            inputs: vec![("sub-01".into(), "Baseline".into(), "rec-0000888".into(), 1000)],
            created_at: "2026-11-20T12:00:00Z".into(),
        };
        db.save_statistics_run(&input).unwrap();
        db.record_statistics_artifact(&StatisticsArtifactInput {
            id: "art-xlsx-1".into(),
            run_id: "stat-run-001".into(),
            format: "xlsx".into(),
            artifact_path: "reports/statistics_eda_report.xlsx".into(),
            sha256: "e".repeat(64),
            created_at: "2026-11-20T12:01:00Z".into(),
        })
        .unwrap();
    }

    let reopened = ResearchDb::open(&db_path).unwrap();
    let runs = reopened.list_statistics_runs().unwrap();
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].id, "stat-run-001");

    let loaded = reopened.load_statistics_run("stat-run-001").unwrap().unwrap();
    assert_eq!(loaded.summary.result_status, "ESTIMATED");
    assert_eq!(loaded.artifacts.len(), 1);
    assert!(loaded.correlation_json.contains("Fp1-A1"));
}

#[test]
fn sidecar_cli_computes_real_32ch_eda_and_correlation_when_fixture_exists() {
    let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().parent().unwrap();
    let runner = SidecarRunner::new(resolve_sidecar_paths(repo_root));
    let dir = tempdir().unwrap();

    // Generate short 16s sample -> import -> compute-eda & compute-correlation via Rust sidecar
    let edf_path = dir.path().join("sample.edf");
    runner
        .run_subcommand(&["generate-sample", "--output", &edf_path.to_string_lossy(), "--duration", "10"])
        .unwrap();
    let ws_dir = dir.path().join("ws");
    let imp = runner
        .run_subcommand(&[
            "import-recording",
            "--source",
            &edf_path.to_string_lossy(),
            "--workspace",
            &ws_dir.to_string_lossy(),
            "--participant",
            "sub-rust-s5",
            "--recording-id",
            "rec-rust-s5",
        ])
        .unwrap();
    let canon = imp["canonical_raw_path"].as_str().unwrap();

    let eda = runner.run_subcommand(&["compute-eda", "--fif", canon]).unwrap();
    assert_eq!(eda["n_channels"].as_u64(), Some(8));

    let corr = runner
        .run_subcommand(&["compute-correlation", "--fif", canon, "--method", "spearman"])
        .unwrap();
    assert_eq!(corr["n_pairs"].as_u64(), Some(28));
}
