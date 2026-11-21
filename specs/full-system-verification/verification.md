# Full-system verification · 2026-11-21

The starting point was Sprint 08 at `0d0610d`. Tests ran on Windows 11 Pro x64. The authorized extracted tree `EEG-20261121T033525Z-1-001/EEG` supplied the real EDF/BDF and workbook. The archive present beside it was `EEG-20261121T033525Z-1-001.zip`. The requested exact filename `EEG_Satu.zip` was unavailable. `POST KONTROL.rar` was verified independently. Fixture copies, checkpoints, models and all scientific outputs are in ignored local directories.

| Workflow | Status | Observations |
| --- | --- | --- |
| A. Single recording | PASS | Native UI imported EDF, changed the measured waveform to the 17.0 s view, ran cleaning, and displayed 21,280 measured feature rows and the saved Parquet schema. Native BDF import returned 32 channels and different sample windows. Separate EDF/BDF fixture parity tests passed. The clean ZIP produced by the same worker contains 665 retained epochs and 32 channels. |
| B. Multi-participant batch | PASS | Folder and available ZIP each inventoried 425 members, 73 logical recording groups, four workbooks and 70 paired alternatives. A combined ZIP+RAR scan found 103 groups and processed two selected groups successfully. A fresh RAR run completed all 30 selected recordings with SHA-256 unchanged. The Workbench exported 30 QC-included recordings, verified 60 derivative hashes and counted 627,680 feature rows. |
| C. Excel integration and verified segmentation software | PASS | Discovered 17 worksheets and 16 unique acquisition-token candidates. The Windows UI blocked uncertain alignment and rendered the synchronous matrix. With approved synthetic event timing the UI exported an exact FIF range, samples 101–1100 inclusive. |
| C. Alignment of the real supplied workbook | BLOCKED | All 16 clock candidates conflicted with recording headers. Across 37 processed PRE recordings there were zero observed native markers and zero stim channels. A candidate ID is not verification. Run state remained `REVIEW_REQUIRED`. No manual offset or class label was inserted. |
| D. Statistical computation and exports | PASS | Independently compared all 496 pairs in the real 32 × 32 Pearson and Spearman matrices using 130,400 retained synchronous samples. Maximum absolute deviation was 0 in both comparisons. Tests cover sample SD, RMS, band power, one-sample, paired and Welch t-tests, one-way and repeated-measures ANOVA, effect sizes and CI, adjusted p-values and participant-level counting. The real evidence pack contains 29 checksummed artifacts and its single-page PDF was rendered in PdfCraft. |
| D. Real condition-level inferential estimates | BLOCKED | All 32 declared tests returned `NOT_ESTIMABLE` with missing timing/approval evidence. The application emitted no p-value for those tests. |
| E. ML and ONNX software | PASS | Six participant-disjoint folds each for SVM, Random Forest and EEGNet using labeled synthetic QA data. Max ONNX parity error respectively 5.96e−8, 0 and 5.96e−8. Correct-order reference inference and `ABSTAIN` on mismatched order passed for all three. The portable Results screen exported PDF, CSV and Parquet after an abstention. Tampered fold membership and unlabeled training inputs were rejected. |
| E. Supervised training on the real fixture | BLOCKED | Verified classification labels were unavailable. The portable unlabeled dataset does not create classes or folds. |
| F. Recovery and input protection | PASS | Windows cancellation and retry of research analysis succeeded. Reopening a Windows QA profile reused a saved training snapshot. Tests verified batch checkpoint reuse, worker termination handling, corrupt input rejection, safe archive staging and no exposed partial evidence. Root Git artifact and credential patterns passed. |
| F. All UI branches, all-stage interruption and host resource stress | NOT RUN | Exhaustive control and accessibility testing, OS-level low resources, and interrupted ML resumption were not exercised. Batch checkpoints can resume. Training starts a new run after interruption. |
| R. Windows build and relocated Python | PASS | Built the x64 executable and unsigned NSIS. The offline portable was extracted to another path and used its bundled CPython 3.12.13. WebView networking was disabled in the smoke test. The GUI ran a real workbook discovery and opened SQLite. ZIP CRC, hashes and source parity passed. The 101 data-looking assets found in the portable archive were verified against installed wheel RECORD hashes. |
| R. Fresh offline Windows installation | NOT RUN | No Windows Sandbox executable or available Hyper-V VM was found. The portable needs WebView2 on the target and the NSIS installer also needs Python to be provisioned. No Authenticode signing was performed. |
| Static formatting | FAIL | `cargo fmt --all -- --check` exits 1 with repository-wide baseline reformatting differences. Formatting was not applied across unrelated files. |
| Rust/Python vulnerability advisory scan | NOT RUN | `cargo-audit` and `pip-audit` were unavailable. Lock verification and the npm production-advisory scan ran separately. |

## Commands and exit codes

| Execution | Code | Result |
| --- | --- | --- |
| `rtk proxy .\python\eeg_worker\.venv\Scripts\python.exe data/qa-full-system/full_suite.py` with `PYTHONPATH=python` | 0 | 68 passed. The harness pairs a real EDF/BDF from the authorized tree and passes both through `EEG_TEST_EDF` and `EEG_TEST_BDF`. |
| `rtk cargo test --workspace --offline --locked` | 0 | 12 passed. |
| `rtk cargo clippy --all-targets --workspace --offline --locked` | 0 | Zero errors, 18 warnings. |
| `rtk npm run typecheck`, `rtk npm test -- --testTimeout=15000`, `npm run build` in Tauri | 0 each | TypeScript check and production bundle passed. Vitest 9 passed. |
| `rtk proxy npm audit --omit=dev --audit-level=high` | 0 | Zero reported production npm vulnerabilities. |
| `rtk proxy uv sync --project python/eeg_worker --locked --offline --check` | 0 | 94 installed packages checked against the lock. |
| `rtk proxy .\python\eeg_worker\.venv\Scripts\ruff.exe check` for changed scientific modules and focused tests | 0 | No findings. |
| `rtk proxy cargo tauri build --bundles nsis --ci --no-sign` with separate Cargo target | 0 | Produced x64 EXE and NSIS. |
| `rtk proxy powershell -NoProfile -File scripts/package-windows.ps1 -SkipBuild -TargetDir target/full-system -BundlePython` | 0 | Produced the portable bundle. The final trainer and report changes were included and verified byte-for-byte. The installer was regenerated. |
| `data/qa-full-system/native-run.ps1`, `-Timeline`, `-Portable`, `-Results` isolated WebView harnesses | 0 on successful scenarios | EDF/BDF, preprocessing, feature views, Workbench export, alignment guard, cancellation, approved synthetic segment, portable smoke and ONNX Results exports. Training was rerun with the persisted snapshot after fixing Windows extended path equivalence. |
| `rtk proxy sh scripts/check-git-hygiene.sh --history` and `--staged` | 0 each | Protected path and credential checks. |
| `rtk proxy git diff --check` | 0 | No whitespace errors. |

## Local evidence

- Batch results and archive digest live in `data/qa-full-system/batch-proof.json`. Windows, export, portable and full-matrix proofs live beside it as `native-proof.json`, `output-proof.json`, `portable-proof.json`, `package-integrity.json`, `results-ui.json` and `matrix-parity.json`.
- Timeline join evidence, native cancel/retry proof, and the scientific pack paths are under `data/qa-sprint08/`. The real report remains a draft pending study review.
- Windows files live under `target/full-system/release/`. The offline portable ZIP and NSIS installer have SHA-256 entries in `target/full-system/release/bundle/SHA256SUMS.txt`.
