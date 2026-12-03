# Sprint 16 Verification Record (`verification.md`)

Updated strictly after post-edit runs with observed exit codes, counts, and artifact paths.

| Gate | Requirement | Status | Observed Evidence / Command Output |
| --- | --- | --- | --- |
| Git Hygiene & Authorized Assets | `S16-T1` | **PASS** | `datasets/manifests/eegmat_v1.0.0_manifest.json` (`75/75` files, `183.61 MB` SHA-256 verified); `gemma4:e2b` (`4.59 GB`) + `gemma4:e4b` (`6.58 GB`); `tauri-driver v2.2.0` + `msedgedriver 158.0.4370.45`; `check-git-hygiene.sh --staged` -> `PASS` |
| Evidence Snapshot Schema & Engine | `R16-01`–`02` | **PASS** | `schemas/EEG_EVIDENCE.schema.json`, `test_qeeg_passband_1_40_marks_gamma_unavailable_in_snapshot`, `test_real_edf_raw_snapshot_numerical_scipy_parity`, `test_resolve_snapshot_reads_real_data_qeeg_single_and_batch_and_skips_empty_stats`, `test_normalize_local_path_accepts_windows_verbatim_prefix_and_rejects_unc` (`pytest tests/ -q --tb=short` -> `140 passed`) |
| KB Validation & Local FTS5 RAG (`>=30Q`) | `R16-03`–`04` | **PASS** | `knowledge/eeg/EEG_KNOWLEDGE_BANK.json` (`8` sources, `10` datasets, `13` cards); `recall@5 = 1.0`, `neg_rejection = 1.0` (`revisions/Sprint_16/RETRIEVAL_EVAL.md`) |
| Ollama Structured Output & E4B/E2B Benchmark | `R16-05`, `R16-07` | **PASS** | `gemma4:e4b` `8/10` pass (`p50 17.026 s`, `0` violations) vs `gemma4:e2b` `5/10` pass (`p50 11.814 s`, `0` violations); offline deterministic fallback + live `.exe` `gemma4:e2b` QEEG chat verified (`revisions/Sprint_16/AI_BENCHMARK_E4B_E2B.md`) |
| EEGMAT Rest vs Arithmetic Pilot | `R16-06` | **PASS** | `evaluate_eegmat_cohort`: 36 participants, `2160` epochs, `shared_participants_across_splits = 0`, bal acc `0.5278`, ROC-AUC `0.5648`, ONNX diff `1.192e-07` (`revisions/Sprint_16/MODEL_CARD_EEGMAT.md`) |
| Security & Privacy Isolation | `R16-10` | **PASS** | `tests/test_sprint16_security_isolation.py` + `tests/test_sprint16_batch_and_cli_contract.py` + Windows `\\?\` local path normalization (UNC/traversal rejected) + Rust `cargo test --workspace --locked` (`17 passed`) |
| UI/UX, Accessibility & E2E | `R16-08`–`09`, `R16-11` | **PASS** | Vitest (`15 files, 56 passed`), Chromium Playwright (`25 passed`, `0` `axe-core` critical/serious violations), `impeccable detect --json` (`0` violations) |
| Windows Packaging & Live Desktop WebView2 | `R16-12` | **PASS** | `package-windows.ps1 -BundlePython -ArchiveMilestone "sprint16-final-uiux-verified"` (`target/36_20261203_v0.9.0_sprint16-final-uiux-verified`), `SHA256SUMS.txt`, live WebView2 `.exe` E2E (`exit code 0`: raw, QEEG + Ollama chat, 2-participant Batch QEEG Cohort) |
