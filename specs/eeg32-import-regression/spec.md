# EEG32 import regression

The operator needs to import complete EEG32 recordings through the single and batch workflows. An incomplete source can be reviewed and exported as a separately marked partial recording only if its available samples can be verified. Original bytes remain immutable.

| ID | Acceptance |
| --- | --- |
| IR-01 | Classify EDF/BDF from the fixed-header bytes, verify record arithmetic, sample metadata and calibration, and support the legal unknown-count sentinel. |
| IR-02 | Return `VALID`, `RECOVERABLE_PARTIAL`, or `CORRUPT_UNSUPPORTED` with usable durations and reasons. Single and batch ingestion make the same canonical decision. |
| IR-03 | Require approval bound to the current SHA-256 before creating a noncanonical partial FIF and manifest. Prevent that artifact from entering normal Single or Batch analysis. |
| IR-04 | Show local source, detected format, durations, status and next actions. Enable canonical import only after a supported probe. |
| IR-05 | Reproduce the real failure, compare archive and staging hashes, and verify valid and partial handling through the native runtime. |
