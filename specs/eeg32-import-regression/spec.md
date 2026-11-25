# EEG32 import regression

The operator needs to import complete EEG32 recordings through the single and batch workflows. An incomplete source can be reviewed and exported as a separately marked partial recording only if its available samples can be verified. Original bytes remain immutable.

| ID | Acceptance |
| --- | --- |
| IR-01 | Classify EDF/BDF from the fixed-header bytes, verify record arithmetic, sample metadata and calibration, and support the legal unknown-count sentinel. |
| IR-02 | Return `VALID`, `HEADER_COUNT_MISMATCH`, `RECOVERABLE_PARTIAL`, or `CORRUPT_UNSUPPORTED` with usable durations and reasons. Clean whole-record mismatches (`trailing_bytes == 0`, verified decoding & calibration) admit directly with non-blocking header notice and incomplete-source provenance; mid-record truncations (`trailing_bytes > 0`) stay blocked by default; `CORRUPT_UNSUPPORTED` stays unconditionally blocked. |
| IR-03 | Require explicit researcher approval and reviewer attribution (bound to current SHA-256 in Single import or `partial_review` in Batch) before admitting mid-record truncated `RECOVERABLE_PARTIAL` recordings into canonical analysis, while recording `partial_import_review.json` and `incomplete_source: true` across both `HEADER_COUNT_MISMATCH` and approved `RECOVERABLE_PARTIAL` QEEG/Batch artifacts, and keeping standalone `data/partial/` FIFs blocked from canonical processing. |
| IR-04 | Show local source, detected format, durations, status and next actions. Enable canonical import only after a supported probe. |
| IR-05 | Reproduce the real failure, compare archive and staging hashes, and verify valid and partial handling through the native runtime. |
