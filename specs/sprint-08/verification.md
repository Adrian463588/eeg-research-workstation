# Sprint 08 verification · 21 November 2026

The local Windows workflow executed successfully for workbook discovery, observed markers, a real same-recording correlation, blocked condition analysis, export, cancellation/retry and restart. Synthetic fixtures exercised scientific estimability and exact approved segmentation. The real study requires approved identities and an independently established time reference before condition segmentation and inferential results are eligible.

## Fixture results

| Fixture | Observed |
| --- | --- |
| Provided EEG folder and sibling timestamped ZIP | Each contains 425 files, including 72 EDF, 71 BDF, four XLSX and 278 EEG32 companion files. The ZIP also contains two directory entries. There are 73 acquisition groups, including 70 with alternate exports. |
| Pre Eksperimen batch from the timestamped ZIP | 40 candidates selected, 37 successful, 3 rejected as identical source SHA-256, 33 deliberately outside this QA slice. The 37 processed recordings used 32 measured channels at 200 Hz. |
| `POST KONTROL.rar` | 85 file members, 30 acquisition groups, 24 companions and one nested archive. The mixed ZIP/RAR batch enumerated 103 groups and processed one explicitly selected record from each archive. |
| Pre Eksperimen XLSX | 17 visible sheets including a template, Excel 1900 date system, 1,335 formulas with saved values. Recorded labels include Routine, Opening eyes and Closing eyes. The workbook has 145 populated task clock cells and eight missing. Template rows contribute to those counts. |
| Identity and timing | 16 non-template sheets have one exact acquisition-code candidate. All 16 violate the recording bounds when workbook and EEG header wall times are treated as the same clock. The inspected workbook has no explicit F-like value in textual cells and the 37 original EDF/BDF catalogs have no native annotations or STIM channels. |
| Real same-recording statistics | 130,400 unique QC samples, 32 × 32 matrix, 496 unique pairs. Independent SciPy error on a checked pair was `1.11e-16` Pearson and `0.0` Spearman. All 32 requested real condition tests returned `NOT_ESTIMABLE` with null p-values. |

The authorized timestamped ZIP linked to the designated folder was used because the exact basename `EEG_Satu.zip` was absent in the checked locations. Archive and workbook checksums were verified before and after QA. Portable packs contain aliases and digest provenance, with original workbook values and reviewer notes retained in a separate local journal.

## Evidence and artifacts

| Evidence | Project-relative location |
| --- | --- |
| File types, workbook/calendar sources, MNE sample metadata | `data/qa-sprint08/fixture-proof.json`, `data/qa-sprint08/spreadsheet-marker-proof.json` |
| Real clock/identity cross-check | `data/qa-sprint08/join-proof.json` |
| Isolated batch extraction and duplicate source handling | `data/qa-sprint08/batch-proof.json`, `data/qa-sprint08/mixed-proof.json` |
| Real analysis and before/after source hashes | `data/qa-sprint08/real-analysis-proof.json` |
| Windows WebView2 isolation, cancellation/retry, export, exact synthetic segment | `data/qa-sprint08/native-proof.json` |
| Native restart and emulated 125%/150% scaling | `data/qa-sprint08/native-reopen-proof.json` |
| Python replay with socket operations denied; six identical numeric, Parquet and SVG payload hashes | `data/qa-sprint08/replay-proof.json` |
| Native source design | `design/EEG-Research-Workstation.figcraft`, Timeline frame |
| Real research export | `data/qa-sprint08/exports/analysis-7cf03f2b5b8e-evidence-6159b800/` |
| Windows x64 app | `target/sprint08/release/eeg-research-workstation.exe` |
| NSIS local build | `target/sprint08/release/bundle/nsis/EEG Research Workstation_0.3.0_x64-setup.exe` |

## Requirement and test trace

| Requirements | Source / controls | Acceptance and observed state |
| --- | --- | --- |
| S8-001–003 | `batch_sources.py`, `timeline_workbook.py`, Project sources and Workbook inspection | T8-001–002 **PASS** timestamped ZIP, RAR, folder, XLSX and multi-sheet workflow. Exact requested ZIP basename **BLOCKED**. Standalone legacy XLS **BLOCKED** without its optional reader. |
| S8-004–006 | Timeline column roles, explicit record selection, exact acquisition token, revision conflict check | T8-002–004 **PASS** synthetic selected joins and mismatch/ambiguity tests, 16 real candidates require review. |
| S8-007–011 | `timeline_alignment.py`, recorded marker inspector, sync QC | T8-005–010 **PASS** typed elapsed, midnight, fractional sample bounds, 1904 workbook, anchor fit/quality, missing markers. Actual study alignment and F semantics **BLOCKED**. |
| S8-012–015 | Timeline overlay, retained/rejected QC intersections, derived FIF and features | T8-011–012 **PASS** MNE approximation limits, exact [101, 1101) synthetic cut, sample-identical reread, and native waveform rendering. Condition-specific results on real recordings **BLOCKED** pending approval. |
| S8-016–017 | `timeline_signal.py`, `research_analysis.py`, channel matrix and numeric tables | T8-013–015 **PASS** sample SD/RMS and correlation parity, full 32×32 symmetry, undefined constant row, measured real pairs. |
| S8-018–021 | Existing SciPy/statsmodels inference with reviewed condition gating | T8-016–021 **PASS** numerical tests on valid synthetic designs, exclusions, no pseudo-replication, effect/CI and correction. Real uji beda/ANOVA **BLOCKED**. |
| S8-022–023 | Review journal, exact segment index, `research_export.py`, packaging | T8-023–024 **PASS** verified checksums, segmented FIF, CSV, XLSX, Parquet, SVG/PNG, HTML and searchable PDF. Verified events are BIDS-like and intentionally unvalidated. |
| S8-024–025 | Native jobs, source-digest checks, staging and profile isolation | T8-022–023, T8-025–026 **PASS** atomic interruption, Windows cancel/retry and reopen, WebView network disabled, Python replay denied socket operations. Hardware network disconnection **NOT RUN**. |
| S8-026 | Existing feature-level cohort correlation | **PASS** on reviewed comparable features in earlier and current regression suites. The study's required matching remains unresolved. |
| S8-027–028 | Conditional mixed model and ML designs | **NOT RUN** in the Sprint 08 acceptance scope. |
| S8-029–030 | Timeline review token, condition-gated backend, native rejection state | T8-019, T8-025–026 **PASS** no inferred study semantics or placeholder metrics. Real approval **BLOCKED**. |

## Commands

- `rtk proxy powershell -NoProfile -File .specify/scripts/powershell/check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`, scoped to `specs/sprint-08` with `SPECIFY_FEATURE_NO_PERSIST=1`.
- `rtk proxy .\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -q -k 'not test_real_a1 and not test_32ch_pearson_and_spearman_and_zero_variance_flag'`, 64 passed. The two excluded tests have an out-of-scope real A1 fixture path. The six focused Sprint 08 tests also passed independently.
- `rtk proxy .\python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501`.
- `rtk cargo test --workspace --offline --locked`, 12 passed. `rtk npm run typecheck` and `rtk npm test -- --testTimeout=15000` from `apps/desktop`, 9 frontend tests passed.
- `rtk cargo tauri build --no-bundle --ci` and `rtk cargo tauri bundle --bundles nsis --ci --no-sign --no-binary-patching` from `apps/desktop` using `CARGO_TARGET_DIR` set to the absolute Sprint 08 release target.
- `rtk proxy node data/qa-sprint08/desktop-check.mjs`, `rtk proxy node data/qa-sprint08/desktop-reopen.mjs`. Wifi or Ethernet disconnection and a fresh second-machine installation were not performed.

The application metadata retains version 0.3.0. The NSIS package includes worker source and uses a configured Python runtime and WebView2. Installer SHA-256 is `b29c80050781d68401008f1c2d0752efbfa76e646e3d2df6fdac5ca50563f2e6`.
