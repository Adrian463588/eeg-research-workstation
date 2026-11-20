# OpenSpec 11 — Batch Multi-Participant EEG Processing (`004-batch-eeg`)

- **Specification**: [`specs/004-batch-eeg/spec.md`](../../specs/004-batch-eeg/spec.md)
- **Plan & Tasks**: [`plan.md`](../../specs/004-batch-eeg/plan.md) · [`tasks.md`](../../specs/004-batch-eeg/tasks.md)
- **Verification**: [`tests.md`](../../specs/004-batch-eeg/tests.md) · [`verification.md`](../../specs/004-batch-eeg/verification.md)
- **Summary**: Delivers Sprint 06 offline batch ingestion (`folder`, `.zip`, `.rar`, or multi-file native `.edf`/`.bdf`/`.fif`), security-hardened archive preflight with explicit EDF/BDF pair disambiguation, isolated per-recording MNE preprocessing and Parquet/FIF/QC artifact publication, SQLite checkpointed `resume`, participant-level cohort EDA/correlations/FDR-adjusted statistical tests with guarded cross-participant alignment and supervised ML gates, and the persistent `Batch EEG` desktop workflow in Tauri v2 + React (`v0.3.0`).
