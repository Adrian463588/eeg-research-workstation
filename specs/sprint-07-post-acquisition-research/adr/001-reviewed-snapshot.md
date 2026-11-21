# ADR 001 · Reviewed snapshots in the existing worker

Use a workspace-local SQLite journal and reference the pinned Sprint 06 manifests. Keep existing FIF, epochs and feature Parquet canonical. Retain versioned analysis outputs, their selected inputs and the checkpoint used for replay. Use Tauri's background job manager and the existing SciPy/statsmodels routines.

The original batch and the shared export are independent of the SQLite journal. A reviewed report version keeps its original checksums. A separate signature entry records its state. A portable export aliases all participant, session, recording and condition identifiers. The private local workspace retains exact joins and reasons.

Reversible upgrade. Older batches can be opened. Raw-vs-clean previews are available for batches that have the corresponding verified comparison artifacts. The application may be downgraded without modifying source batches or the journal.
