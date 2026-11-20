# Verification Test Matrix (`004-batch-eeg`)

| Test ID | Story / Gate | Scope & Assertions | Command |
| --- | --- | --- | --- |
| `TC-B01` | `S6-01` Safe Archive Scan | Groups EDF/BDF alternatives as `selected=None`, counts nested RAR as ignored `nested_archive: 1` | `python/eeg_worker/.venv/Scripts/python.exe -m pytest tests/test_batch_eeg.py -k test_archive_scan` |
| `TC-B02` | `S6-01` Preflight Security | Rejects `../outside.edf`, reserved `CON.edf`, and case-insensitive collisions `A/A.edf` vs `a/a.EDF` | `python/eeg_worker/.venv/Scripts/python.exe -m pytest tests/test_batch_eeg.py -k test_archive_unsafe` |
| `TC-B03` | `S6-02` Continuous Epochs & Resume | Verifies `cleaned_raw.fif`, `cohort_features.parquet` row lineage, `window_end_s > window_start_s`, and idempotent resume (`reused == 1`) | `python/eeg_worker/.venv/Scripts/python.exe -m pytest tests/test_batch_eeg.py -k test_batch_continuous` |
| `TC-B04` | `S6-02` `S6-03` Fault Isolation & Blocked Guards | Corrupt sibling recording fails cleanly (`COMPLETED_WITH_ERRORS`, `qc_exclusions.csv`) while unlabeled `welch_t`, `supervised_ml`, and `cross_participant_waveform` report `BLOCKED` | `python/eeg_worker/.venv/Scripts/python.exe -m pytest tests/test_batch_eeg.py -k fault_isolation` |
| `TC-B05` | `S6-03` Verified Mapping, FDR & Alignment | Rejects mismatched participant mapping; with valid labels & sync offset, estimates `welch_t` (`p_fdr_across_channels`) and 6 aligned waveform pairs | `python/eeg_worker/.venv/Scripts/python.exe -m pytest tests/test_batch_eeg.py -k verified_labels` |
| `TC-B06` | `S6-04` Rust Control Plane Contracts | Verifies sandbox path traversal, SQLite schema, ONNX abstain/parity gates, and sidecar discovery across repo, nested `target/release`, and standalone bundle | `cargo test --workspace` |
| `TC-B07` | `S6-05` `S6-06` Desktop UI & Type Safety | Verifies EDF/BDF disambiguation, Run button approval gate, `BLOCKED` status messages, `open_batch_result`, and zero TS/Vite errors | `npm --prefix apps/desktop run typecheck && npm --prefix apps/desktop test && npm --prefix apps/desktop run build` |
| `TC-B08` | `S6-07` DevSecOps & Lockfile Guard | Confirms `uv lock --check`, `ruff`, clean `reference/`, zero raw EEG / archive / credential leaks in Git | `uv lock --project python/eeg_worker --check` & `.github/workflows/devsecops.yml` |
