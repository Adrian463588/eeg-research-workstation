# EEG32 import root cause

The reported BDF was located in the local study folder shown in the screenshot. The on-disk basename has one fewer leading zero than the typed request. A second loose copy was byte-identical. Two previously staged EDF copies were byte-identical to the loose EDF alternative. No corresponding staged BDF was found. The failed probe occurs before raw staging. The exact paths and per-file SHA-256 digests are in `data/qa-eeg32-import/old-audit.json`, which belongs to the local verification workspace.

| Measurement | BDF | EDF alternative |
| --- | ---: | ---: |
| Fixed signature | `ff 42 49 4f 53 45 4d 49` | `30 20 20 20 20 20 20 20` |
| Header bytes | 8,448 | 8,448 |
| Signals and samples per signal per record | 32 × 200 | 32 × 200 |
| Bytes per data record | 19,200 | 12,800 |
| Record duration | 1 s | 1 s |
| Declared and available whole records | 743 and 673 | 743 and 673 |
| Expected and actual payload bytes | 14,265,600 and 12,921,600 | 9,510,400 and 8,614,400 |
| Trailing bytes | 0 | 0 |
| MNE-decoded samples per channel | 134,600 | 134,600 |

The per-record stride is sample width times the sum of samples per signal. The first signal in both source files declares a physical range of −3,280 to 3,280 µV and a digital range of −32,768 to 32,767. The BDF still stores three bytes per sample. Independent signed little-endian decoding and linear calibration of the first and last samples agreed with MNE within 2.27 × 10⁻¹³ µV. The header discrepancy establishes a 70 s shortfall against the declared duration. Early acquisition termination and an incorrect exporter count remain possible.

The regression starts at `cdb9a8b`, which made `edf_layout` reject count mismatches before MNE ran. MNE formerly inferred whole records from payload size. Single and batch selected-record execution both call `import_recording`. Archive discovery inventories candidates and does not establish sample validity. The historical batch manifest reports 27 successes and 3 skipped entries. All 27 historical source hashes match archive members.

Across all five local study directories audited during remediation (`431` EDF/BDF files across `219` logical acquisitions; paired `POST KONTROL.rar` holds `60/60` byte-identical payloads):
- **Contec EEG32 Whole-Record Header Mismatch (`429` of `431` files):** `0` trailing bytes, valid fixed and per-signal calibration headers, and finite MNE decoding where declared records exceed complete whole records by ~10% (`0.905–0.9062` ratio matching companion `.eeg` stream durations; two severe early stops remain whole-record aligned at `29.2%` and `18.8%` with `0` trailing bytes).
- **Structurally Empty Container (`2` duplicate `.edf` files of `256` bytes):** Fixed header only with zero signal bytes (`CORRUPT_UNSUPPORTED`).

Before Saturday Nov 22 (`cdb9a8b`), MNE silently inferred whole records so clean `0`-trailing-byte Contec files imported directly. Commit `cdb9a8b` introduced `edf_layout` rejecting any count mismatch, and commit `0ec63a4` plus the initial partial-approval layer still classified `trailing_bytes == 0` Contec files as blocked `RECOVERABLE_PARTIAL`, forcing researchers into error banners and extra approval prompts on every normal recording. Separating clean whole-record `HEADER_COUNT_MISMATCH` (`trailing_bytes == 0`) from mid-record byte truncation (`RECOVERABLE_PARTIAL`, `trailing_bytes > 0`) restores 1-click import while preserving full provenance and strict blocking of genuinely truncated or corrupt exports. [EDF](https://www.edfplus.info/specs/edf.html) · [EDF+](https://mail.edfplus.info/specs/edfplus.html) · [BioSemi BDF](https://www.biosemi.com/faq/file_format.htm)
