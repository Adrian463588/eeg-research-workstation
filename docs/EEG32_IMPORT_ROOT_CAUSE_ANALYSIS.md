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

Across all four local study folders audited during remediation (288 EDF/BDF files spanning 146 logical acquisitions):
- **Study Archive (`POST KONTROL`)**: 60 files / 30 logical recordings loose and inside the bundled `.rar` archive (60/60 payload SHA-256 parity). All 60 are `RECOVERABLE_PARTIAL` (~0.906 complete-to-declared record ratio).
- **`POST EKSPERIMEN_RUANG B` & `TM EEG`**: 32 files / 16 groups and 163 files / 83 groups, respectively; all are `RECOVERABLE_PARTIAL` with complete Contec EEG32 prefixes matching the typical ~0.905–0.9062 ratio.
- **`POST EKSPERIMEN_RUANG A`**: 33 files / 17 groups (`32 RECOVERABLE_PARTIAL`, `1 CORRUPT_UNSUPPORTED`), exposing three real anomalies: two severe truncations (`214/733` records = 29.2% in one `.bdf` paired with a `664/733`-record `.edf`; `132/701` records = 18.8% in one `.bdf`) and one `256`-byte fixed-header-only `.edf` (`CORRUPT_UNSUPPORTED`).

Cross-checking paired Contec native `.eeg` recordings confirms the ~0.905–0.9062 EDF/BDF record ratio (`ceil(complete * 32 / 29)`) matches actual native recording durations while header-only exports remain genuinely empty (`CORRUPT_UNSUPPORTED`). Although commit `0ec63a4` introduced integrity probing and standalone `data/partial/` export, researchers remained blocked in both Single and Batch QEEG workflows because neither approved canonical partial-prefix admission nor Batch/UI differentiation between `RECOVERABLE_PARTIAL` and `CORRUPT_UNSUPPORTED` existed. [EDF](https://www.edfplus.info/specs/edf.html) · [EDF+](https://mail.edfplus.info/specs/edfplus.html) · [BioSemi BDF](https://www.biosemi.com/faq/file_format.htm)
