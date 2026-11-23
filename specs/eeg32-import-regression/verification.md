# Verification

| Requirement | Owning change | Proof |
| --- | --- | --- |
| IR-01 | `importer.py` fixed-header and binary-sample validation | EDF/BDF shared integrity tests and local binary audit |
| IR-02 | `importer.py` and `batch.py` canonical gate | Folder, ZIP, RAR, alternate selection and checksum tests |
| IR-03 | Marked recovery export and Tauri command | Approval hash, decoded parity, noncanonical marker and native review |
| IR-04 | `ImportOverviewScreens.tsx` | FigCraft inspection and native desktop flow capture |
| IR-05 | Native runner and regression suite | Local artifact and remote Git evidence |

The local Python run passed 99 tests (`ruff` clean), Vitest passed 33 tests, Playwright Chromium passed 19 tests, Cargo workspace tests passed 15 tests, the 4-folder + RAR real corpus audit & partial-workflow check passed (288 files / 146 groups), and the packaged `v0.8.0` native executable passed all 7 Tauri/WebView2 checks. Default strict ingestion continues to block unapproved partials (`allow_partial=False`) and strictly blocks `CORRUPT_UNSUPPORTED` files under all flags, while explicit researcher sign-off unlocks Single and Batch partial-prefix QEEG analysis with full `incomplete_source: true` provenance. See [final verification](../../docs/EEG32_IMPORT_FINAL_VERIFICATION.md) and [test evidence](../../docs/EEG32_IMPORT_TEST_EVIDENCE.md) for commands, hashes, and scope.
