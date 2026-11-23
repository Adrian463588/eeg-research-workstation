# Tasks

- IR-01 and IR-05. Reproduce and hash original, staged and archive recordings across all local research folders and the study RAR. Compare historical import and strict validation.
- IR-01 and IR-02. Separate `VALID`, whole-record `HEADER_COUNT_MISMATCH` (`0` trailing bytes), mid-record `RECOVERABLE_PARTIAL` (`trailing_bytes > 0`), and `CORRUPT_UNSUPPORTED`, sharing header/preflight verdicts across Single, Batch Scan, and Experiment Overview.
- IR-03. Admit verified `HEADER_COUNT_MISMATCH` complete records directly with non-blocking warnings, `partial_import_review.json`, `incomplete_source: true`, and strict QEEG validated-duration bounds; gate `RECOVERABLE_PARTIAL` behind explicit researcher review or standalone `data/partial/` export; unconditionally block `CORRUPT_UNSUPPORTED`.
- IR-04. Expose 1-click `Validate & Import` with `Header Notice · Ready to Import` for `HEADER_COUNT_MISMATCH` in Single UI and non-blocking `Ready · Header Notice` in Batch Step 3/5, while keeping `Review Partial Import` / Step 5 partial sign-off for mid-record truncations.
- IR-05. Exercise unit, integration, 5-folder + RAR real corpus, native desktop WebView2, archive, packaging, and remote CI checks. Record exact commands, test counts, packaged runtime proof, and release checksums.
