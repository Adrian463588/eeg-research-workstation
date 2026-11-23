# Tests

| Acceptance | Evidence required |
| --- | --- |
| IR-01 | Known valid EDF/BDF, unknown count, signature, record stride, calibration, wrong count, incomplete tail, and invalid/empty container. |
| IR-02 | Same classification (`VALID`, `HEADER_COUNT_MISMATCH`, `RECOVERABLE_PARTIAL`, `CORRUPT_UNSUPPORTED`) shared across Single Probe, Batch Scan, and Experiment Overview; verify `HEADER_COUNT_MISMATCH` (`0` trailing bytes) admits directly while `RECOVERABLE_PARTIAL` (`trailing_bytes > 0`) blocks default Single/Batch admission, and `CORRUPT_UNSUPPORTED` stays unconditionally blocked. |
| IR-03 | Reject mismatched approval hash or missing reviewer name on `RECOVERABLE_PARTIAL`; fail closed on `CORRUPT_UNSUPPORTED` even when `allow_partial=True`; verify standalone `data/partial/` remains noncanonical; verify both `HEADER_COUNT_MISMATCH` and approved `RECOVERABLE_PARTIAL` emit `partial_import_review.json` and `incomplete_source: true` to Batch & QEEG manifests, reject QEEG intervals into the unrecorded tail, and keep original SHA unchanged. |
| IR-04 | Native 1-click **`Validate & Import`** with `Header Notice` on `HEADER_COUNT_MISMATCH` through Signal Explorer & Preprocessing, blocked import / `Import Verified Partial Prefix` on mid-record `RECOVERABLE_PARTIAL`, Batch Step 3 `Ready · Header Notice`/`Partial Ready`/`CORRUPT`, and Step 5 non-blocking vs blocking review gates. |
| IR-05 | Compare audited 5-folder local corpus (`431` files / `219` groups) and study `.rar` parity against Saturday Nov 22 behavior. Record exact commands, test counts (`100` pytest, `34` Vitest, `19` Playwright, `15` Cargo, `8` native checks), packaged `v0.8.0` runtime proof, release checksums, and Git/CI results. |
