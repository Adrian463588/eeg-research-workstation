# Repair plan

Use Spec Kit artifacts and the repository's BMAD existing-codebase repair flow. Audit source from disk. Reuse `probe_recording` and `import_recording` in Single and Batch. Distinguish structural continuity from MNE's ability to decode data. Maintain the strict QEEG gate for canonical sources.

Distinguish four integrity states for fixed-width continuous, uniform-rate EDF/BDF files:
- `VALID`: payload matches declared whole records (`0` trailing bytes); admits normally.
- `HEADER_COUNT_MISMATCH`: `0 < records < declared_records` with **`0` trailing bytes**, verified digital ranges, finite full MNE decoding, and immutable source SHA-256 (matching genuine Contec EEG32 exports); admits directly in Single (`Validate & Import`) and Batch (`Ready · Header Notice`) with a non-blocking warning, `partial_import_review.json`, and `incomplete_source: true` across manifests and QEEG while strictly blocking windows extending beyond `validated_duration_s`.
- `RECOVERABLE_PARTIAL`: `0 < records < declared_records` with **`trailing_bytes > 0`** (mid-record byte truncation); blocked by default (`allow_partial=False`), allows standalone `data/partial/` FIF review export (blocked from canonical preprocessing), or canonical admission only with explicit researcher sign-off + SHA-256 binding.
- `CORRUPT_UNSUPPORTED`: fixed-header-only containers (e.g., 256-byte `.edf`), extra bytes beyond declared payload, bad signatures/calibrations, or discontinuous `EDF+D`/`BDF+D`; unconditionally rejected even when partial approval is enabled.

Model the blocked and review states in FigCraft. Add browser interaction tests and native Tauri verification with controlled fixtures. Inspect the supplied archives locally and report actual valid and incomplete counts separately.
