# Full experiment verification

The extracted research root and its timestamped sibling ZIP each contain 73 logical EEG acquisitions. The four acquisition folders contain 22, 18, 17, and 16 groups. The four XLSX workbooks contain 74 worksheets and 666 remark cells, including the unmatched templates. Header inspection validated 73 recordings, all at 200 Hz and 32 EEG channels. The independently tested `POST KONTROL.rar` contains 30 valid recording headers. The requested exact archive basename `EEG_Satu.zip` was unavailable.

| Gate | Result | Evidence |
| --- | --- | --- |
| EXP-01 | PASS | Windows automatic study overview displayed 73 validated headers from the user-selected folder. Sibling ZIP inventory and RAR header checks passed. |
| EXP-02 | PASS | Explicit group/visit review, persisted visit metadata, and one known synthetic paired participant were exercised. Duplicate assignments for the same visit were rejected. Acquisition folders remain provenance until the researcher assigns study identity. |
| EXP-03 software | PASS | The EEG32 adapter mapped one-based position and sample count to zero-based half-open ranges, retained nine original remarks per tested session, and preserved repetitions. |
| EXP-03 supplied example | BLOCKED | The workbook sample ranges end at 144,000 samples. Both alternate EDF and BDF files have 130,400 samples at 200 Hz and no embedded annotations. Under the tested assumption that workbook sample 1 equals the recording origin, seven rows fit and worksheet rows 9 and 10 exceed the recording. Approval was rejected. |
| EXP-04 | PASS | Batch cleaning examined 73 selected acquisitions, processed 70 unique ones and rejected three identical SHA-256 duplicates. Elapsed time was 810.97 seconds. A separate continuous export reopened and verified all 70 Parquet files covering 8,988,600 QC-retained samples. It contains no assigned phase. Synthetic interval export produced 27 separate segments across three sessions, including exact sample equality in an independent read-back and idempotent retry. |
| EXP-05 software | PASS | The clinical score form was exercised in the native UI. The change-score comparison retains six independent participants from 360 repeated rows and agrees with SciPy Welch statistics. The real 32-channel matrices from 130,400 QC samples matched NumPy Pearson and SciPy Spearman for all 496 pairs. Sample SD matched NumPy with `ddof=1`. |
| EXP-05 real study inference | BLOCKED | Individual pre/post and group mappings have not been approved. The conflicting workbook example prevents phase-level conclusions from that recording. |
| EXP-06 software | PASS | Verified binary phase targets use a checksummed per-epoch timeline ledger, kept all visits within participant folds, and trained through Models with ONNX parity. Independent synthetic exports exercised external Random Forest and EEGNet predictions, flat signal rejection and wrong channel order abstention. The native Workbench also produced one external prediction and one abstention. |
| EXP-06 real phase model performance | BLOCKED | Real reviewed model targets and independently labeled evaluation data were unavailable. External prediction produces predictions and abstentions without estimating metrics. |
| Fresh offline Windows installation | NOT RUN | Native testing used the host WebView2. A second clean Windows host was not used. |

## Commands and evidence

- `data/qa-full-system/full_suite.py` ran with `PYTHONPATH=python` and picked an authorized EDF/BDF pair from the provided root. Pytest exited 0 with 71 passing tests. The focused external prediction suite exited 0 with two passing tests.
- `cargo test --workspace --offline --locked` exited 0 with 12 passing tests. `npm test -- --testTimeout=15000` exited 0 with nine passing tests. TypeScript checking and the release build passed.
- `ruff check python/eeg_worker tests/ --ignore E501` passed. Git hygiene tests and staged/history checks passed.
- The frontend production advisory check reported zero npm vulnerabilities. `cargo fmt --all -- --check` exited 1 on repository-wide formatting differences. Dedicated Rust and Python advisory scans and a fresh offline installation were not run.
- The native harness disabled WebView networking, loaded the real study overview, and verified synthetic export and registered phase training through Windows controls.
- Local measurements and checks live in the ignored `data/qa-experiment` directory. See `real-overview.json`, `example-alternates.json`, `review-guard.json`, `full-batch-proof.json`, `continuous-proof.json`, `real-eda-proof.json`, and `native-proof.json`.
- Desktop artifacts are under `target/experiment/release/`. Package CRC, the EXE/ZIP SHA-256 manifest and byte comparison of the new packaged scientific-worker modules passed. After extraction to a fresh directory, the offline launcher dry run passed and bundled CPython 3.12.13 opened a real 32-channel 200 Hz BDF. The unsigned installer and offline portable ZIP are under `target/experiment/release/bundle/`.

## Workbench operator flow

1. In Batch EEG, select the research root, ZIP or RAR and run Scan sources. The measured overview opens after inventory. Review both alternate exports and the workbook coverage.
2. Assign group and visit per source folder when verified. Use the same pseudonym for both recordings of a known participant and review the proposed source selections before starting the batch.
3. Open the Research Workbench from the batch result. Include the recordings whose technical QC is accepted. The Metadata tab stores a collected score with its instrument and provenance.
4. In Timeline, discover the workbook, select a worksheet and check the acquisition candidate. Apply EEG32 sample positions, enter evidence for the recording origin and confirm the remark mapping. Approve only a valid preview.
5. Export QC-reviewed recordings for continuous Parquet. Choose export cleaned intervals for approved phases and select CSV if needed. Read the processing summary and timeline mapping before analysis.
6. In Statistics, compare phases, pre/post within a phase, groups within a visit, or groups on their participant post-minus-pre changes. For ML, explicitly choose two approved phases, build the subject-disjoint dataset and use Models. External ONNX requires its measured preprocessing configuration and matching channel, sample and feature schemas.

## Release acceptance

| Gate | Evidence required |
| --- | --- |
| REL-01 | The pull request records the Git history scan and passing frontend, Python, and Rust checks. Only reviewed project commits enter `main`. |
| REL-02 | The version tag resolves to the merge commit. The release workflow verifies Git history and tests from a clean Windows checkout, runs the offline launcher smoke test, and publishes only the installer, portable ZIP, and SHA-256 manifest. The remote assets must be downloaded and checked against the manifest. |

Use the [GitHub Actions runs](https://github.com/Adrian463588/eeg-research-workstation/actions) and the [v0.4.0 release](https://github.com/Adrian463588/eeg-research-workstation/releases/tag/v0.4.0) to inspect outcomes for the tagged commit. The portable ZIP includes Python and requires WebView2 x64. The NSIS installer requires a separately provisioned Python environment.
