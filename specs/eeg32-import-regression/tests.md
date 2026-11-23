# Tests

| Acceptance | Evidence required |
| --- | --- |
| IR-01 | Known valid EDF/BDF, unknown count, signature, record stride, calibration, wrong count, incomplete tail, and invalid/empty container. |
| IR-02 | Same default admission decision in Single import and selected Batch ZIP/RAR/folder paths, plus header-level `VALID`/`RECOVERABLE_PARTIAL`/`CORRUPT_UNSUPPORTED` annotations in Batch Scan & Experiment Overview, duplicate alternative selection, and staged checksum parity. |
| IR-03 | Reject mismatched approval hash or missing reviewer name; fail closed on `CORRUPT_UNSUPPORTED` even when `allow_partial=True`; verify standalone `data/partial/` remains noncanonical; verify approved partial prefix produces `partial_import_review.json`, propagates `incomplete_source: true` to Batch & QEEG manifests, rejects QEEG intervals into the unrecorded tail, and keeps original SHA unchanged. |
| IR-04 | Native probe, blocked canonical import, standalone partial guard, **Import Verified Partial Prefix** through Signal Explorer & Preprocessing, Batch Step 3 Partial/`CORRUPT` controls & Step 5 partial review gate, and valid EDF/BDF import. |
| IR-05 | Compare audited 4-folder local corpus (288 files / 146 groups) and study `.rar` parity against historical behavior. Record exact commands, test counts (99 pytest, 33 Vitest, 19 Playwright, 15 Cargo, 7 native checks), packaged `v0.8.0` runtime proof, release checksums, and Git/CI results. |
