# Tests

| Acceptance | Evidence required |
| --- | --- |
| IR-01 | Known valid EDF/BDF, unknown count, signature, record stride, calibration, wrong count, incomplete tail, and invalid/empty container. |
| IR-02 | Same decision in Single import and selected Batch ZIP/RAR/folder paths. Verify duplicate alternatives and the staged checksum. |
| IR-03 | Reject mismatched approval hash. Independently compare available samples. Verify marked partial cannot be ingested as canonical and original SHA stays unchanged. |
| IR-04 | Native probe and blocked import, review and alternative states, canonical import through Overview, Signal Explorer and Preprocessing. |
| IR-05 | Compare audited local corpus to historical manifests. Record commands, test counts, packaged runtime proof and checksums. |
