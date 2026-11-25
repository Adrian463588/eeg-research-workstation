# EEG32 import final verification

The acceptance and evidence matrix is maintained in [the feature verification](../specs/eeg32-import-regression/verification.md). See [root cause](EEG32_IMPORT_ROOT_CAUSE_ANALYSIS.md), [implementation](EEG32_IMPORT_FIX_IMPLEMENTATION.md), and [test evidence](EEG32_IMPORT_TEST_EVIDENCE.md).

| Status | Checklist item | Evidence |
| --- | --- | --- |
| PASS | Existing import and batch code inspected | React (`ImportOverviewScreens.tsx`, `BatchStepPanels.tsx`, `BatchScreen.tsx`), Rust Tauri IPC (`lib.rs`), Python (`importer.py`, `batch_sources.py`, `experiment.py`, `batch.py`, `qeeg.py`), and `cdb9a8b`/`0ec63a4` |
| PASS | Original count failure reproduced | Real BDF and EDF declare 743 records and contain 673 complete records with zero trailing bytes |
| PASS | Actual BDF header, payload and calibration inspected | 431 EDF/BDF files across 5 local folders audited (`429 HEADER_COUNT_MISMATCH` with `0` trailing bytes, `2 CORRUPT_UNSUPPORTED` 256-byte header-only `.edf` duplicates) |
| PASS | Available original-to-staging hashes checked | `POST KONTROL.rar` and extracted loose copies share 60/60 exact EEG payload SHA-256 digests |
| PASS | `POST KONTROL.rar` extraction and integrity classification | 30 logical recordings / 60 clean `HEADER_COUNT_MISMATCH` alternatives; verified subset processes directly without blocking gate |
| PASS | Direct ingestion of clean Contec study folders and RAR | Single `0000361.BDF` (`673 s`) and direct Batch subsets (`RUANG A`, `POST KONTROL`, `POST KONTROL.rar`) succeed with `incomplete_source: true` while isolating `CORRUPT_UNSUPPORTED` |
| PASS | Single and batch contracts reconciled | Both Single and Batch admit `VALID` and `HEADER_COUNT_MISMATCH` directly with `partial_import_review.json` & QEEG duration bounds while keeping mid-record truncations (`RECOVERABLE_PARTIAL`) and `CORRUPT_UNSUPPORTED` guarded |
| PASS | Count-mismatch regression resolved | `0000361.BDF` (`673 s`, `134,600` samples/ch) unlocks **`Validate & Import`** in 1 click -> Signal Explorer -> Preprocessing (`672/672` epochs) -> QEEG |
| PASS | Truncated and corrupt data guarded | Mid-record truncations (`trailing_bytes > 0`) stay blocked unless reviewed; `CORRUPT_UNSUPPORTED` (256-byte header-only, bad signature/calibration) rejected even when `allow_partial=True`; QEEG intervals reaching unrecorded tail rejected |
| PASS | Valid EDF and BDF admitted | Canonical 32-channel fixtures at 200 Hz preserve exact raw bytes and sample counts across Single and Batch |
| PASS | Valid ZIP, RAR and extracted folder processed | Controlled and real multi-container batches handle mixed valid, `HEADER_COUNT_MISMATCH`, approved-partial, skipped, and corrupt items with fault isolation |
| PASS | Calibration and sample count preserved | Independent calibration parity, MNE decoded sample parity, and raw-copy immutability confirmed across unit and native checks |
| PASS | No silent source mutation | Original source SHA-256 unchanged across Single, Batch, QEEG, and native E2E runs |
| PASS | Preprocessing and QEEG regressions | `ruff` clean and `100/100` pytest tests passed (`test_eeg32_import_integrity.py` `14/14`) |
| PASS | Scientific fixtures and outputs distinguished | Generated signals used for CI/automated QA; real study corpus audited locally in gitignored `data/qa-eeg32-import/` without committing PII/EEG |
| PASS | Four required Markdown reports | All four `docs/EEG32_IMPORT_*.md` reports updated with verified evidence |
| PASS | Actionable import and batch screens | Single UI enables **`Validate & Import`** + `Header Notice` on `HEADER_COUNT_MISMATCH` (`Import Verified Partial Prefix` on `RECOVERABLE_PARTIAL`); Batch Step 3/5 displays `Ready · Header Notice`, `Partial Ready`, & `CORRUPT` UX |
| PASS | Native Windows Tauri end-to-end | All 8 native Tauri/WebView2 checks passed (`native-N8yIsB/native-proof.json`), including 1-click real `0000361.BDF` through `04 Preprocessing`, mid-record partial flow, and direct Contec Batch |
| PASS | Latest Windows executable verified | Rebuilt `v0.8.0` portable exe (`60612b58b2054cc83122a11e9c18239c568e088342977a2f2b9528fcc837d424`) and NSIS/ZIP verified & archived under `target/23_20261123_v0.8.0_eeg32-contec-direct-import/release/bundle/` |
| NOT RUN | NSIS on a clean Windows host | Executed the packaged portable `v0.8.0` runtime natively; separate clean-VM NSIS GUI install was not run |

Partial recovery is bounded to continuous, uniform-rate sources without annotation tracks and up to 256 MiB. The recorded count discrepancy cannot establish why the acquisition or export omitted the declared tail. Calibration and record checks can detect measurable inconsistencies. Detecting changed bytes that still encode valid in-range samples requires a trusted reference digest.

The local delivery report under `data/qa-eeg32-import/` carries the final Git SHA, CI outcome, and package and executable checksums. Native captures stay local because the real-source screenshot shows a filesystem path and source digest.
