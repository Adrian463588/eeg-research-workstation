# Sprint 16 Release & Verification Report — `GelombangAI` (`v0.9.0`)

- **Branch:** `codex/sprint-16-clean-ux-evidence-ai`
- **Milestone Archive:** `target/37_20261203_v0.9.0_sprint16-clean-ux-evidence-ai`
- **Desktop Executable:** `target/release/eeg-research-workstation.exe` (`14,621,696 bytes`, SHA-256: `4127ccc3793f4693503ecdff43598ae09d8c0b76df59c0b4965e12ce47d33f34`)
- **Offline NSIS Installer:** `target/release/bundle/nsis/EEG-Research-Workstation-v0.9.0-win64-setup.exe` (`390,491,208 bytes`, SHA-256: `b5fdf5cb18946f06260daeb32b8a6f7437aefdc93097449fa736619ac255a795`)
- **Offline Portable ZIP:** `target/release/bundle/portable/EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip` (`400,816,817 bytes`, SHA-256: `18b7cb00d6ebe48aaad47981579aedb2761d69c4e99f1eaab3bc6f657591ac22`)
- **Bundled Sprint 16 Resources Verified in Release:** `target/release/resources/knowledge/eeg/EEG_KNOWLEDGE_BANK.json`, `target/release/resources/schemas/EEG_EVIDENCE.schema.json`, `target/release/resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf` (`1317.8 KiB`)

## 1. Automated Verification Summary

| Suite / Gate | Scope Covered | Result |
| --- | --- | --- |
| `ruff check python/eeg_worker tests/ --ignore E501` | Python lint & imports | **PASS** (`All checks passed!`, `0` errors) |
| `uv sync --project python\eeg_worker --locked --offline --check` | Locked scientific Python deps | **PASS** (`114` resolved, `94` checked, no diff) |
| `pytest tests/ -q --tb=short` | Full scientific engine, Sprint 15 & Sprint 16 + `analysis_artifacts` + Windows verbatim path & CLI contract suites | **PASS** (`147 passed` in `262.23s`, `0` failed, `0` skipped) |
| `npm --prefix apps/desktop run typecheck` | Strict TypeScript check | **PASS** (`0` errors) |
| `npm --prefix apps/desktop test` | Frontend component & integration suite (Vitest + RTL) | **PASS** (`15 test files, 57 passed`) |
| `npm --prefix apps/desktop run build` | Production Vite + TypeScript bundle (`dist/`) | **PASS** (exit `0`, `5.08s`) |
| `npm --prefix apps/desktop run test:e2e` | Chromium UI/UX layout (`1024x768`–`1920x1080`, `100–150%` DPI) & Light/Dark `axe-core` WCAG 2.2 AA | **PASS** (`25 passed`, `0` critical/serious WCAG violations) |
| `npx --yes impeccable detect --json apps\desktop\src` | Mechanical UI craft-floor & anti-slop detector across frontend source | **PASS** (`[]`, `0` violations) |
| `cargo test --workspace --locked` | Rust core, SQLite migrations 001–003, IPC contracts, `analyses/` snapshot discovery & sidecar streaming | **PASS** (`17 passed, 0 failed`) |
| `package-windows.ps1 -BundlePython -ArchiveMilestone "sprint16-clean-ux-evidence-ai"` | Offline NSIS EXE, portable ZIP, SHA256SUMS & slot-37 archive | **PASS** (exit code `0`) |
| Live `.exe` WebView2 CDP End-to-End (`verify_sprint16_native_exe.mjs`) | Native boot + bundled resources -> real EEGMAT EDF import -> `Clean EEG` -> Matplotlib QEEG topomap -> live `gemma4:e2b` clean prose -> Light/Dark theme toggle -> `analyses/*.json` persisted | **PASS** (`7/7` checks `PASS`, `exit code 0`) |
| Live Human Researcher UAT (`n = 5`, `revisions/Sprint_16/UAT.md`) | Interactive external human researcher sessions | **Blocked** (requires external human participants; ready protocol in `UAT.md`) |

## 2. Empirical AI & Science Highlights

- **Scientific Signal Fidelity (`SCIENTIFIC_VALIDATION.md`):** `10 Hz` sinusoid Welch power measured `200.0000 µV²` (`0.00%` error) and `20 Hz` measured `50.0000 µV²` (`0.00%` error); validated across `16` real EEGMAT EDF files (`8` participants × `2` sessions, `500 Hz`), with passband `[1.0, 40.0] Hz` cleanly flagging Gamma unavailable.
- **Knowledge Bank (`KB_MANIFEST.json`):** `14` verified sources (`R01`–`R14`), `12` datasets (`D01`–`D12`), `18` cards (`KB-001`–`KB-018`), `kb_sha256: 92192662d884218cf13b7b839309825f2aed842f3e710043a67f15a26f78606c`; 30-query FTS5 benchmark achieves `recall@5 = 1.0000` (`28/28`) and negative rejection `1.0000` (`2/2`).
- **ML & Deep Learning Validation (`ML_VALIDATION.md`):** 36-subject EEGMAT `StratifiedGroupKFold` (`shared_participants_across_splits = 0`) LogReg balanced accuracy `0.5278` (95% CI `[0.4195, 0.6434]`) vs dummy `0.5000`, ONNX parity diff `1.19e-07`; 8-subject `trainer.py` (`464` epochs) LogReg `0.5862` (ONNX `9.50e-08`), Random Forest `0.6466`, CleanEEGNet `0.4440` (ONNX `7.45e-08`) vs Dummy Macro F1 `0.3333`.
- **Live Ollama Grounded AI Evaluation (`AI_EVALUATION.md`, `Ollama v0.40.19`):** `gemma4:e2b` across 40 queries achieved `25/40` first-pass schema validation, `2/40` repair, `13/40` deterministic fallback, **`40/40` (100.0%)** zero raw Markdown/`EV-*` in user prose (`p50 6447.2 ms`, `p95 13020.8 ms`); `gemma4:e4b` on 6Q subset achieved `5/6` first-pass (median `7621.8 ms`).
