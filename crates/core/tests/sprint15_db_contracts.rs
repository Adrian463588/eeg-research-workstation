use eeg_workstation_core::storage::{
    AiMessageInput, AiSessionInput, ChannelRecord, LabelImportInput, ParticipantTargetInput,
    RecordingBundleInput, ResearchDb,
};
use tempfile::tempdir;

#[test]
fn sqlite_migration_003_creates_datasets_and_ai_tables_with_crud_and_cascade() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("database").join("research.sqlite");
    let mut db = ResearchDb::open(&db_path).unwrap();

    let tables = db.list_tables().unwrap();
    for tbl in [
        "dataset_label_imports",
        "participant_targets",
        "ai_sessions",
        "ai_messages",
    ] {
        assert!(tables.contains(&tbl.to_string()), "missing migration 003 table {tbl}");
    }

    db.register_imported_recording(&RecordingBundleInput {
        participant_id: "sub-01".into(),
        consent_ref: "IRB-2026".into(),
        session_id: "ses-01".into(),
        protocol_name: "Rest".into(),
        recording_id: "rec-01".into(),
        raw_rel_path: "data/raw/rec-01/r.edf".into(),
        format: "edf".into(),
        sha256: "a".repeat(64),
        sfreq_hz: 200.0,
        duration_s: 60.0,
        channels: vec![ChannelRecord {
            ch_index: 0,
            name: "Fp1".into(),
            ch_type: "eeg".into(),
            unit: "uV".into(),
            montage: "10-20".into(),
            is_bad: false,
        }],
        events: vec![],
        created_at: "2026-12-01T00:00:00Z".into(),
    })
    .unwrap();

    db.record_label_import_and_targets(
        &LabelImportInput {
            id: "imp-01".into(),
            source_path: "labels.xlsx".into(),
            source_sha256: "b".repeat(64),
            target_column: "AnxietyScore".into(),
            task_type: "regression".into(),
            matched_count: 1,
            unmatched_count: 2,
            duplicate_count: 0,
            audit_json: r#"{"matched":1}"#.into(),
            imported_at: "2026-12-01T00:01:00Z".into(),
        },
        &[ParticipantTargetInput {
            id: "tgt-01".into(),
            recording_id: "rec-01".into(),
            participant_id: "sub-01".into(),
            session_id: "ses-01".into(),
            target_name: "AnxietyScore".into(),
            task_type: "regression".into(),
            raw_value: "18.5".into(),
            numeric_value: Some(18.5),
            class_label: None,
            condition_name: Some("PostControl".into()),
            label_source: "excel_import".into(),
            threshold_rule: "".into(),
            updated_at: "2026-12-01T00:01:00Z".into(),
        }],
    )
    .unwrap();

    let targets = db.list_participant_targets(Some("AnxietyScore")).unwrap();
    assert_eq!(targets.len(), 1);
    assert_eq!(targets[0].numeric_value, Some(18.5));
    assert_eq!(targets[0].condition_name.as_deref(), Some("PostControl"));

    db.clear_participant_target("rec-01", "AnxietyScore").unwrap();
    assert_eq!(db.list_participant_targets(Some("AnxietyScore")).unwrap().len(), 0);

    // AI session + cascading delete check
    db.upsert_ai_session(&AiSessionInput {
        id: "ai-sess-1".into(),
        title: "QEEG Alpha Check".into(),
        scope_key: "qeeg:rec-01".into(),
        workspace_path: "".into(),
        recording_id: "rec-01".into(),
        participant_id: "sub-01".into(),
        session_id: "ses-01".into(),
        analysis_revision: "rev-001".into(),
        model_name: "qwen3-4b-fleet:latest".into(),
        execution_mode: "local".into(),
        created_at: "2026-12-01T00:02:00Z".into(),
        updated_at: "2026-12-01T00:02:00Z".into(),
    })
    .unwrap();

    db.append_ai_message(&AiMessageInput {
        id: "ai-msg-1".into(),
        session_id: "ai-sess-1".into(),
        role: "assistant".into(),
        status: "complete".into(),
        raw_prompt: "Interpret Alpha band power".into(),
        response_markdown: "## Findings\nAlpha peak at C3 [EV-QEEG-001]".into(),
        structured_json: r#"{"cited_ids":["EV-QEEG-001"]}"#.into(),
        evidence_packet_sha256: "c".repeat(64),
        scope_key: "qeeg:rec-01".into(),
        model_name: "qwen3-4b-fleet:latest".into(),
        execution_mode: "local".into(),
        created_at: "2026-12-01T00:02:05Z".into(),
    })
    .unwrap();

    let (sess, msgs) = db.load_ai_session("ai-sess-1").unwrap().expect("session saved");
    assert_eq!(sess.scope_key, "qeeg:rec-01");
    assert_eq!(msgs.len(), 1);
    assert_eq!(msgs[0].status, "complete");

    db.delete_ai_session("ai-sess-1").unwrap();
    assert!(db.load_ai_session("ai-sess-1").unwrap().is_none());
    assert_eq!(db.count_rows("ai_messages").unwrap(), 0);
}
