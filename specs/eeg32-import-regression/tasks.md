# Tasks

- IR-01 and IR-05. Reproduce and hash original, staged and archive recordings across all four research folders and the study RAR. Compare historical import and current strict validation.
- IR-01 and IR-02. Separate header facts from canonical eligibility, surface integrity/durations in Single Probe, Batch Scan, Step 3 selectors, and Experiment Overview, and keep default canonical ingestion fail-closed.
- IR-03. Support two explicit partial paths: noncanonical standalone `data/partial/` save (blocked from preprocessing) and researcher-approved canonical partial-prefix import (with `partial_import_review.json`, `incomplete_source: true` across manifests/QEEG, and verified-interval bounds), while keeping `CORRUPT_UNSUPPORTED` unconditionally blocked.
- IR-04. Expose integrity details, retry, alternative format selection, **`Import Verified Partial Prefix`** in Single UI, and **Partial EDF/BDF Source Review** gate in Batch Step 5.
- IR-05. Exercise unit, integration, 4-folder + RAR real corpus, native desktop WebView2, archive, packaging, and remote CI checks. Record exact commands, test counts, packaged runtime proof, and release checksums.
