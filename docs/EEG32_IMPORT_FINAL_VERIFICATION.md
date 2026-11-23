# EEG32 import final verification

The acceptance and evidence matrix is maintained in [the feature verification](../specs/eeg32-import-regression/verification.md). See [root cause](EEG32_IMPORT_ROOT_CAUSE_ANALYSIS.md), [implementation](EEG32_IMPORT_FIX_IMPLEMENTATION.md), and [test evidence](EEG32_IMPORT_TEST_EVIDENCE.md).

| Status | Checklist item | Evidence |
| --- | --- | --- |
| PASS | Existing import and batch code inspected | React (`ImportOverviewScreens.tsx`, `BatchStepPanels.tsx`, `BatchScreen.tsx`), Rust Tauri IPC (`lib.rs`), Python (`importer.py`, `batch_sources.py`, `experiment.py`, `batch.py`, `qeeg.py`), and `cdb9a8b`/`0ec63a4` |
| PASS | Original count failure reproduced | Real BDF and EDF declare 743 records and contain 673 complete records with zero trailing bytes |
| PASS | Actual BDF header, payload and calibration inspected | 288 EDF/BDF files across 4 local folders audited (`287 RECOVERABLE_PARTIAL`, `1 CORRUPT_UNSUPPORTED` 256-byte header-only `.edf`, plus two severe truncations at 29.2% and 18.8%) |
| PASS | Available original-to-staging hashes checked | `POST KONTROL.rar` and extracted loose copies share 60/60 exact EEG payload SHA-256 digests |
| PASS | `POST KONTROL.rar` extraction and integrity classification | 30 logical recordings / 60 recoverable partial alternatives; verified subset processes cleanly with explicit researcher approval |
| PASS | Approved partial ingestion of supplied study folders and RAR | Default strict gate rejects unapproved partials; Single approved partial BDF (`673 s`) and approved Batch subsets (`POST EKSPERIMEN_RUANG A`, `POST KONTROL`, `POST KONTROL.rar`) succeed with `incomplete_source: true` while isolating `CORRUPT_UNSUPPORTED` |
| PASS | Single and batch contracts reconciled | Both Single (`allow_partial` + reviewer + SHA-256) and Batch (`partial_review`) enforce complete-record prefixes, `partial_import_review.json`, and QEEG verified-interval bounds |
| PASS | Count-mismatch regression resolved | Explicit researcher approval unlocks end-to-end Single & Batch QEEG processing (`134,600` samples/ch for `673 s` BDF) without auto-admitting unreviewed files |
| PASS | Truncated and corrupt data guarded | `CORRUPT_UNSUPPORTED` (256-byte header-only, bad signature/calibration) rejected even when `allow_partial=True`; QEEG intervals reaching unrecorded tail rejected |
| PASS | Valid EDF and BDF admitted | Canonical 32-channel fixtures at 200 Hz preserve exact raw bytes and sample counts across Single and Batch |
| PASS | Valid ZIP, RAR and extracted folder processed | Controlled and real multi-container batches handle mixed valid, approved-partial, skipped, and corrupt items with fault isolation |
| PASS | Calibration and sample count preserved | Independent calibration parity, MNE decoded sample parity, and raw-copy immutability confirmed across unit and native checks |
| PASS | No silent source mutation | Original source SHA-256 unchanged across Single, Batch, and QEEG runs |
| PASS | Preprocessing and QEEG regressions | `ruff` clean and `99/99` pytest tests passed (`test_eeg32_import_integrity.py` `13/13`) |
| PASS | Scientific fixtures and outputs distinguished | Generated signals used for CI/automated QA; real study corpus audited locally in gitignored `data/qa-eeg32-import/` without committing PII/EEG |
| PASS | Four required Markdown reports | All four `docs/EEG32_IMPORT_*.md` reports updated with verified evidence |
| PASS | Actionable import and batch screens | Single UI offers **`Import Verified Partial Prefix`** + **`Save Partial Recording`**; Batch Step 3/5 displays partial durations/`CORRUPT` badges, skips corrupt items in bulk resolve, and enforces Partial Review sign-off |
| PASS | Native Windows Tauri end-to-end | All 7 native Tauri/WebView2 checks passed (`native-zqNYrq/native-proof.json`), including Single approved partial preprocessing and RAR approved partial batch |
| PASS | Latest Windows executable verified | Rebuilt `v0.8.0` portable exe (`1c8b3a5c97bb1103822bf1530da2c57ef251d806fe7956cda309bacefd94b339`) and NSIS/ZIP verified & archived under `target/22_20261123_v0.8.0_eeg32-partial-workflow/release/bundle/` |
| NOT RUN | NSIS on a clean Windows host | Executed the packaged portable `v0.8.0` runtime natively; separate clean-VM NSIS GUI install was not run |

Partial recovery is bounded to continuous, uniform-rate sources without annotation tracks and up to 256 MiB. The recorded count discrepancy cannot establish why the acquisition or export omitted the declared tail. Calibration and record checks can detect measurable inconsistencies. Detecting changed bytes that still encode valid in-range samples requires a trusted reference digest.

The local delivery report under `data/qa-eeg32-import/` carries the final Git SHA, CI outcome, and package and executable checksums. Native captures stay local because the real-source screenshot shows a filesystem path and source digest.
