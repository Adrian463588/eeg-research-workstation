# Sprint 16 Release & Verification Report — `GelombangAI` (`v0.9.0`)

- **Branch:** `codex/sprint-16-uiux-batch-ai` (PR + squash-merge to `main`)
- **Milestone Archive:** `target/36_20261203_v0.9.0_sprint16-final-uiux-verified`
- **Desktop Executable:** `target/release/eeg-research-workstation.exe` (`14,607,872 bytes`, SHA-256: `d97fdc0bd3a098630d5e47df604cf48b2c103786b9484e0ca693f4316807553d`)
- **Offline NSIS Installer:** `target/release/bundle/nsis/EEG-Research-Workstation-v0.9.0-win64-setup.exe` (`390,354,450 bytes`, SHA-256: `3e43cb4f404a0b986d5a72447cd465b8793b588ad4dc632ba4d8677102b09d16`)
- **Offline Portable ZIP:** `target/release/bundle/portable/EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip` (`400,729,964 bytes`, SHA-256: `e8d3553eb9184dbccfe0ab8b41b2e416d0f9a110cbb1d31127a47a6edcd956df`)
- **Bundled Sprint 16 Resources Verified in Release:** `target/release/resources/knowledge/eeg/EEG_KNOWLEDGE_BANK.json`, `target/release/resources/schemas/EEG_EVIDENCE.schema.json`, `target/release/resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`

## 1. Automated Verification Summary

| Suite / Gate | Scope Covered | Result |
| --- | --- | --- |
| `ruff check python/eeg_worker tests/ --ignore E501` | Python lint & imports | **PASS** (`All checks passed!`, 0 errors) |
| `uv sync --project python\eeg_worker --locked --offline --check` | Locked scientific Python deps | **PASS** (114 resolved, 94 checked, no diff) |
| `pytest tests/ -q --tb=short` | Full scientific engine, Sprint 15 & Sprint 16 + Windows verbatim path & CLI contract suites | **PASS** (`140 passed` in 387.73s, 0 failures, 0 skipped) |
| `npm --prefix apps/desktop run typecheck` | Strict TypeScript check | **PASS** (`0` errors) |
| `npm --prefix apps/desktop test` | Frontend component & integration suite (Vitest + RTL) | **PASS** (`15 test files, 56 passed`) |
| `npm --prefix apps/desktop run build` | Production Vite + TypeScript bundle (`dist/`) | **PASS** (`built in 15.81s`) |
| `npx playwright test` | Chromium UI/UX layout (`1024x768`–`1920x1080`, `100–150%` DPI) & `axe-core` WCAG 2.2 AA | **PASS** (`25 passed`, 0 critical/serious WCAG violations) |
| `impeccable detect --json` | Mechanical UI craft-floor & anti-slop detector across modified screens | **PASS** (`[]`, 0 violations) |
| `cargo test --workspace --locked` | Rust core, SQLite migrations 001–003, IPC contracts & sidecar streaming | **PASS** (`17 passed` across all binary/integration targets) |
| `package-windows.ps1 -BundlePython -ArchiveMilestone "sprint16-final-uiux-verified"` | Offline NSIS EXE, portable ZIP, SHA256SUMS & slot-36 archive | **PASS** (exit code `0`) |
| Live `.exe` WebView2 CDP End-to-End Verification | Native launch -> auto-discovered raw recording -> QEEG `References` & live `gemma4:e2b` Ollama chat -> 2-participant Batch QEEG Cohort discovery (`22` refs) | **PASS** (`exit code 0`, 0 `TypeError` / UNC errors) |

## 2. Empirical AI & Science Highlights

- **EEGMAT 36-Subject Zero-Leakage Classifier:** Participant-disjoint 5-fold `StratifiedGroupKFold` achieves balanced accuracy `0.5278` (95% CI `[0.4195, 0.6434]`), macro F1 `0.5278`, ROC-AUC `0.5648`, vs majority dummy `0.5000`, with CPU ONNX parity `1.192e-07` (`<= 1e-5`).
- **30-Query FTS5 Retrieval:** `recall@5 = 1.0000` (`28/28`), negative control rejection `1.0000` (`2/2`).
- **Local Gemma 4 Comparison (`10` real snapshots):** `gemma4:e4b` (`8/10` native schema pass, `p50 = 17.026 s`, `0` diagnostic violations) outperformed `gemma4:e2b` (`5/10` pass, `p50 = 11.814 s`, `0` diagnostic violations); unreachable-Ollama deterministic fallback verified cleanly.
