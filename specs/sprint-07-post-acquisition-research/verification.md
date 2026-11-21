# Sprint 07 verification · 21 November 2026

Implementation and native acceptance passed for the batch-to-evidence path. The full sprint acceptance gate remains open for the host-disconnected Windows run and scientific sign-off. No scientific contrast was claimed for the authorized recordings.

## Local evidence

The only real fixture was `POST KONTROL.rar`. Its independently checked SHA-256 before and after processing was `de596ad7e8d7ef7b367efc80b5f0da22c556cdf550e2e440f04bf12cd5d639eb`. The reader found 85 members, including 30 EDFs, 30 BDF alternatives, 24 companions and one nested archive. The QA operator explicitly selected one BDF per acquisition group. The batch published 30 successful recordings, with 32 recorded EEG channels, 19,615 retained candidate windows across recordings, 627,680 RMS feature rows, 960 finite participant-channel summaries and 496 unique channel pairs. The 30 participant identifiers are recording-group pseudonyms, pending roster verification.

| Evidence | Local path from project root |
| --- | --- |
| Source archive census, before/after digest assertion and successful batch inventory | `data/qa-sprint07/archive-proof.json` |
| Real backend input, derived counts, export hash and independent RMS/Pearson checks | `data/qa-sprint07/research-proof.json` |
| Windows route, metadata mismatch, real plots, cancel/retry, tables and report export | `data/qa-sprint07/native-proof.json` |
| Reopened prior report version and 1280×720 / 1440×900 WebView scale checks | `data/qa-sprint07/native-reopen-proof.json` |
| Numeric evidence replay with socket operations denied in the Python process | `data/qa-sprint07/replay-proof.json` |
| Actual native screenshots | `data/qa-sprint07/native-{cohort,features,figures,report}.png` |
| Native FigCraft design frame | `design/EEG-Research-Workstation.figcraft`, **Research Workbench · reviewed evidence** |
| Most recent verified real pack | `data/qa-sprint07/exports/analysis-20e69483308b-evidence-5bff4f2c/` |
| Windows executable | `target/sprint07/release/eeg-research-workstation.exe` |
| Windows NSIS package | `target/sprint07/release/bundle/nsis/EEG Research Workstation_0.3.0_x64-setup.exe` |

The real numerical comparison recomputed the participant RMS summaries from retained-feature Parquet and reproduced a Pearson coefficient with SciPy to absolute error 0.0. Welch group inference returned `NOT_ESTIMABLE` for all 32 channels because no verified conditions were supplied. The portable pack contains figure source data, export tables, evidence hashes and a draft. It excludes raw EEG, original participant identifiers and the private review journal. The exact timing/scale and conformance status are in the proofs.

## Acceptance tests

| ID | State | Evidence |
| --- | --- | --- |
| T7-001 | PASS | Archive proof and Windows cohort screen agree at 30 logical acquisitions. Alternate count was one per recording. |
| T7-002 | PASS | Real archive exposed no inferred conditions. The native run had 0 estimable condition-dependent tests. |
| T7-003 | PASS | Synthetic TSV and XLSX explicit approval, CSV coverage tests and native rejected unmatched join. |
| T7-004 | PASS | Conflicting windows blocked. Incomplete repeated cases rejected unless complete-case was explicitly chosen. |
| T7-005 | PASS | Native exclude/include history and source/batch hashes checked. Portable QC history emits reviewer aliases and timestamps. Exact rationale stays local. |
| T7-006 | PASS | Independent NumPy RMS and SciPy Welch alpha integral within relative tolerance 1e-6. |
| T7-007 | PASS | 496 measured pairs. Synthetic constant-channel case produces undefined coefficients. |
| T7-008 | PASS | 627,680 epoch-channel rows collapse to 960 finite participant-channel summaries. Paired synthetic tests use n=5. |
| T7-009 | PASS | Paired contrast order, statistic, exact p, effect size and CI matched SciPy-derived references. |
| T7-010 | PASS | Repeated F and p matched statsmodels. Complete-case option used four paired participants in the missing-condition case. |
| T7-011 | PASS | Synthetic incomplete repeated and real missing-condition cases have null inferential estimates. |
| T7-012 | PASS | BH-corrected p-values matched statsmodels across the measured channel family. |
| T7-013 | PASS | Missing-event gate exposed. Real ERP is blocked. |
| T7-014 | PASS | Missing-montage gate exposed. Real topographic inference is blocked. |
| T7-015 | PASS | Four real publication figures, 496 exported pair rows, local table paging and artifact hashes verified. |
| T7-016 | PASS | Native run's PDF rendered and searched with PdfCraft. The report shows the measured µV unit and flags missing protocol metadata. |
| T7-017 | PASS | Portable pack privacy and checksum tamper tests. Local journal preserves private exact provenance. |
| T7-018 | PASS | Native desktop produced progress, accepted cancellation, then successfully published the retried run. |
| T7-019 | PASS | Numerical replay matched archived source table hashes. Runtime component versions are pinned in each run. |
| T7-020 | NOT RUN | Full Windows host disconnect was not performed. Worker replay passed with Python socket operations denied. |
| T7-021 | PASS | Interrupted worker test and native restart evidence. The interrupted scratch was never listed as a published run. |
| T7-022 | NOT RUN | Native FigCraft worked and was rendered. Its unavailable-tool fallback was unnecessary. |

## Requirement trace

| Requirement | Implementation | Tests / acceptance | State |
| --- | --- | --- | --- |
| S7-001 | `research_store.py` pinned batch and artifacts | T7-001 · G2/G5 | PASS |
| S7-002 | `research_store.py` overview, Workbench inventory | T7-001, T7-002 · G2/G5 | PASS |
| S7-003 | `research_store.py` mapping parser and preview | T7-003 · G2 | PASS |
| S7-004 | `research_store.py` time-window review and lineage | T7-004 · G2 | PASS |
| S7-005 | Private journal and no label derivation | T7-002, T7-003 · G2 | PASS |
| S7-006 | Batch PSD and waveform artifacts, Workbench QC | T7-005, T7-015 · G2/G5 | PASS |
| S7-007 | Append-only QC decisions and replay snapshot | T7-005, T7-019 · G2 | PASS |
| S7-008 | `research_analysis.py` catalog and artifact feature selection | T7-006 · G3 | PASS |
| S7-009 | Workbench measured trajectories and PSD | T7-006, T7-015 · G3/G5 | PASS |
| S7-010 | Recording and participant aggregation with audited scope | T7-008 · G3 | PASS |
| S7-011 | Explicit design, conditions, contrast, family and missingness guard | T7-009–012 · G3 | PASS |
| S7-012 | Sprint 05 engine with corrected channel family | T7-009–012 · G3 | PASS for tested designs. Real study contrasts BLOCKED. |
| S7-013 | Descriptive Pearson/Spearman with participant pairing | T7-007, T7-008 · G3 | PASS |
| S7-014 | Attrition, matching, exclusion and effective participant counts | T7-004, T7-005, T7-008 · G2/G3 | PASS |
| S7-015 | `research_export.py` light publication plots | T7-015 · G4 | PASS |
| S7-016 | CSV/XLSX numeric tables, HTML and searchable PDF | T7-015, T7-016 · G4 | PASS |
| S7-017 | Measured sampling/filter parameters and explicit unknowns | T7-016 · G4 | PASS |
| S7-018 | Factual narratives, complete numerical tables and diagnostic gates | T7-009, T7-011, T7-016 · G4 | PASS |
| S7-019 | Input and artifact hashes, software versions, replay and data sources | T7-017, T7-019 · G4 | PASS |
| S7-020 | Tauri background jobs, event progress, atomic staging and retry | T7-018, T7-020, T7-021 · G5 | PASS for native jobs. Host disconnection NOT RUN. |
| S7-021 | Scope validations, aliases, privacy and checksum verification | T7-001, T7-017 · G4/G5 | PASS |
| S7-022 | Missing-event guard | T7-013 · G3 | BLOCKED pending authenticated events. |
| S7-023 | Missing-montage guard | T7-014 · G3 | BLOCKED pending validated montage. |
| S7-024 | Typed score, units, scale, direction and source columns | T7-003 · G2 | BLOCKED for real archive because verified scores were not supplied. |
| S7-025 | Unavailable additional factor/model guard | T7-011 · G3 | BLOCKED pending an explicitly supported model design. |
| S7-026 | Validator state exposed | T7-020 · G5 | BLOCKED pending complete metadata and BIDS validator results. |
| S7-027 | Model and label availability guard | T7-002, T7-011 · G3 | BLOCKED pending verified labels and model provenance. |
| S7-028 | Report-version sign-off journal and portable review record | T7-005, T7-018–019 · G4/G5 | PASS for controls. Scientific sign-off remains REVIEW_REQUIRED. |

## Commands and build

- `rtk proxy powershell -NoProfile -File .specify/scripts/powershell/check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` with `SPECIFY_FEATURE_DIRECTORY=specs/sprint-07-post-acquisition-research` and `SPECIFY_FEATURE_NO_PERSIST=1`.
- `rtk proxy .\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -q -k 'not test_real_a1 and not test_32ch_pearson_and_spearman_and_zero_variance_flag'`. Two existing cases use unauthorized real fixtures outside this sprint and were deselected.
- `rtk proxy .\python\eeg_worker\.venv\Scripts\ruff.exe check python/eeg_worker/research*.py python/eeg_worker/reports.py tests/test_sprint07_research.py`.
- `rtk npm run typecheck`, `rtk npm test -- --testTimeout=15000`, `rtk npm run build` from `apps/desktop`.
- `rtk cargo test --workspace --offline` and `rtk cargo clippy --workspace --offline`. Clippy finished with 19 existing warnings and zero errors.
- `rtk cargo tauri build --no-bundle --ci` and `rtk cargo tauri bundle --bundles nsis --ci --no-sign --no-binary-patching` from `apps/desktop`, with `CARGO_NET_OFFLINE=true`, the shared build directory, and `CARGO_TARGET_DIR=target/sprint07` (absolute at runtime).
- `rtk proxy node data/qa-sprint07/desktop-sprint07.mjs` and `--reopen` against the Windows release executable's isolated WebView2 session.

Final executed checks exited 0. Python passed 56 tests with two real-fixture cases deselected. Rust passed 12 tests. Vitest passed 9 tests. TypeScript, the scoped Ruff checks, Spec Kit preflight, the Windows build, NSIS bundling and native reopen also passed. The real replay compared seven evidence payloads byte-for-byte, including CSV and Parquet, and reconciled the XLSX and CSV participant tables at 960 rows.

The installer SHA-256 is `fe3f7b78ef637b9b70bb685c1e25e34300c85404082fa0ef5a80899578baa3a9`. The installer retains the existing 0.3.0 application metadata, includes the worker source, and relies on a configured Python environment and WebView2. The standalone repository build used the existing isolated Python runtime. Fresh installation on a separate Windows host was not performed.

## GitHub publication gate

| ID | Acceptance | Verification |
| --- | --- | --- |
| PUB-01 | Publish the intended Sprint 07 branch to the private origin | Confirm repository visibility with `gh repo view`. Compare GitHub's ref SHA with the local commit. |
| PUB-02 | Exclude raw EEG, local evidence, databases, model weights, keys and archives | Check ignored QA paths and run `sh scripts/check-git-hygiene.sh --history` before pushing. The pre-commit hook validates the staged tree. |
| PUB-03 | Reject recognized credential patterns without exposing matched content | Run `tests/test_git_hygiene.py`. It checks both staged credentials and a credential removed from the latest tree. Rejection logs contain a generic failure message. |
| PUB-04 | Verify the published commit in CI | Run build and test jobs after the Git hygiene job passes. Read the `DevSecOps Guard & CI Verification` result for the exact pushed SHA with GitHub CLI. |
