# Verification

| Requirement | Owning change | Proof |
| --- | --- | --- |
| IR-01 | `importer.py` fixed-header and binary-sample validation | EDF/BDF shared integrity tests and local binary audit |
| IR-02 | `importer.py` and `batch.py` canonical gate | Folder, ZIP, RAR, alternate selection and checksum tests |
| IR-03 | Marked recovery export and Tauri command | Approval hash, decoded parity, noncanonical marker and native review |
| IR-04 | `ImportOverviewScreens.tsx` | FigCraft inspection and native desktop flow capture |
| IR-05 | Native runner and regression suite | Local artifact and remote Git evidence |

The local Python run passed 100 tests (`ruff` clean), Vitest passed 34 tests, Playwright Chromium passed 19 tests, Cargo workspace tests passed 15 tests, the 5-folder + RAR real corpus direct-workflow verification passed (431 files / 219 groups), and the packaged `v0.8.0` native executable passed all 8 Tauri/WebView2 checks (including 1-click direct import of the reported Contec BDF through MNE Auto-Cleaning). Whole-record `HEADER_COUNT_MISMATCH` (`trailing_bytes == 0`) admits directly with provenance, mid-record `RECOVERABLE_PARTIAL` (`trailing_bytes > 0`) stays gated behind explicit researcher sign-off, and `CORRUPT_UNSUPPORTED` remains unconditionally blocked. See [final verification](../../docs/EEG32_IMPORT_FINAL_VERIFICATION.md) and [test evidence](../../docs/EEG32_IMPORT_TEST_EVIDENCE.md) for commands, hashes, and scope.
