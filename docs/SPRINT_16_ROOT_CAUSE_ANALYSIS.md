# Sprint 16 Root Cause Analysis & Remediation — AI Research Assistant, Batch QEEG Integration & UI/UX

## 1. Context & Observed Field Failure

Testing the packaged Windows desktop release (`v0.9.0`, running `0000325.BDF`) surfaced six interacting failures when opening **AI Research Assistant** directly from the sidebar or running starter prompts:

1. **Sidecar Python Exception on Chat (`TypeError`)**: Submitting any starter prompt emitted `TypeError: run_grounded_assistant() got an unexpected keyword argument 'snapshot'` at `python/eeg_worker/cli.py:607`.
2. **Active Recording Not Propagated**: Opening **AI Research Assistant** from sidebar navigation omitted the currently loaded SQLite recording (`session`) and recording list (`recordingsList`).
3. **False `Unavailable sections: qeeg, features, models`**: Tauri evidence discovery in `apps/desktop/src-tauri/src/ai.rs` scanned `reports/qeeg/` rather than the actual QEEG engine artifact folder `data/qeeg/qeeg-*/`, and ignored `bundle.latest_feature` + `bundle.eda_json`.
4. **Placeholder Zero-Participant Pills (`EV-STAT-N 0 participants`, `EV-STAT-P-RAW unavailable p`) & `Sources (0)`**: Unestimated SQLite stats runs emitted empty/null stats badges while sparse queries yielded empty knowledge retrieval.
5. **No Batch QEEG Cohort → AI Workflow**: `BatchResultsExplorer` (`QeegScreen`) and `BatchCompletedPanel` (`BatchScreen`) lacked a direct path to summarize multi-participant QEEG results with passband mismatch isolation.
6. **Raw Developer Clutter in Assistant UI**: Unformatted Python tracebacks flooded both alert banners and message bubbles, an empty `SAVED SESSIONS` pane compressed chat space when zero sessions existed, and internal jargon (`EV-STAT-*`, `Evidence table`, `Unavailable sections (never inferred)`) degraded researcher comprehension.
7. **Windows Extended-Length (`\\?\`) Local Path Rejection**: On Windows, Rust's `std::fs::canonicalize()` inside `resolve_sandboxed_path` returns `\\?\D:\...` verbatim local paths. `evidence_adapter.py`'s UNC check (`startswith("\\\\")`) misclassified `\\?\D:\...` as a network UNC path when loading raw/Parquet artifacts from real desktop sessions.

---

## 2. Root Cause Breakdown

| Layer | File(s) | Root Cause | Fix Applied |
| --- | --- | --- | --- |
| **Rust IPC** | `apps/desktop/src-tauri/src/ai.rs` | `run_ai_assistant_chat` serialized `"snapshot": null` when `snapshot_id` was absent; `find_latest_qeeg_summary` looked under `reports/qeeg/`; empty `recording_id` did not resolve latest imported recording; `latest_feature` / `eda_json` omitted; verbatim `\\?\` paths passed directly to Python. | Omit `"snapshot"` unless non-empty `snapshot_id` exists; scan `data/qeeg/qeeg-*/`; resolve latest SQLite recording unless `batch_mode`; pass `qeeg_run_dir`, `batch_mode`, `features_parquet_path`, `eda_json`, sanitized `clean_local_path`, and enriched KB query keywords. |
| **Python CLI Dispatch** | `python/eeg_worker/cli.py` | `assistant-chat` fell through to `run_grounded_assistant(**payload)` whenever `use_rag`/`snapshot` evaluated falsy, forwarding unexpected kwargs (`snapshot`, `use_rag`, `evidence_packet`, etc.). | Route RAG/snapshot requests cleanly to `run_evidence_rag_assistant`, whitelist keys passed to `run_grounded_assistant`, and catch signature errors gracefully as structured `WORKER_ERROR`. |
| **Evidence Engine** | `python/eeg_worker/evidence_adapter.py` | `resolve_evidence_snapshot` only read direct single-recording files passed explicitly, emitted unestimated `EV-STAT-*` placeholders, and rejected Windows `\\?\D:\...` canonical paths. | Filter empty/zero stats bundles cleanly; add `_normalize_local_path` (strips local `\\?\<Drive>:\` while strictly rejecting `\\?\UNC\`, `\\server\share`, and `..` traversal), `_resolve_qeeg_run_artifacts` (single & multi-participant batch cohort aggregation with `passband_hz`/`reference` compatibility checks), and `_summarize_features_parquet`. |
| **Prompt & Prose Layer** | `python/eeg_worker/ai_assistant.py` | Technical IDs dominated rendered prose and feature context slice was unbounded toward raw noise. | Map readable metric labels (`_METRIC_LABELS`), prioritize spectral/batch/stats/ML refs before raw amplitudes, add clean structured Markdown (`What the data show`, `Limitations & Caveats`, numbered `References`). |
| **Frontend & Batch UX** | `App.tsx`, `QeegScreen.tsx`, `BatchScreen.tsx`, `BatchResultsExplorer.tsx`, `BatchStepPanels.tsx`, `AssistantScreen.tsx`, `types/eeg.ts` | Missing `session`/`recordingsList` props, missing `Interpret Batch Results` CTAs, traceback leaks in JSX, forced empty sessions column, developer wording. | Passed `session`, `recordingsList`, `onSelectRecording` to `AssistantScreen`; added `Interpret Batch Results` buttons in `BatchResultsExplorer` & `BatchCompletedPanel`; rebuilt `AssistantScreen` with clean conversational layout, error traceback folding, and active data selector. |
