# Sprint 16 Release & Verification Report — `GelombangAI` (`v0.9.0`)

- **Branch:** `codex/sprint-15-ai-research-assistant` (local; zero unsolicited remote push or GitHub release)
- **Milestone Archive:** `target/33_20261201_v0.9.0_sprint16-gelombangai-evidence-rag`
- **Desktop Executable:** `target/release/eeg-research-workstation.exe` (`14,524,416 bytes`)
- **Offline NSIS Installer:** `target/release/bundle/nsis/EEG-Research-Workstation-v0.9.0-win64-setup.exe` (`390,249,929 bytes`, SHA-256: `9d43d9807ad15bd3ab313e338f79b4f6188f7142f4257673c783477e57663bda`)
- **Offline Portable ZIP:** `target/release/bundle/portable/EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip` (`400,701,281 bytes`, SHA-256: `a0ef2e1c83a44fc8475bcfebe63a6a46e3d520f20d7efdebe544f4ab4a461139`)
- **Bundled Sprint 16 Resources Verified in Release:** `target/release/resources/knowledge/eeg/EEG_KNOWLEDGE_BANK.json` (`13,890 bytes`), `target/release/resources/schemas/EEG_EVIDENCE.schema.json` (`5,525 bytes`)

## 1. Automated Verification Summary

| Suite / Gate | Scope Covered | Result |
| --- | --- | --- |
| `ruff check python tests/test_sprint16_*.py tests/test_packaging_release_contract.py` | Python lint & imports | **PASS** (`All checks passed!`, 0 errors) |
| `uv sync --project python\eeg_worker --locked --offline --check` | Locked scientific Python deps | **PASS** (114 resolved, 94 checked, no diff) |
| `pytest tests/ -q --tb=short` | Full scientific engine, Sprint 15 & Sprint 16 suites | **PASS** (`136 passed` in 253.06s, 0 failures, 0 skipped) |
| `npm --prefix apps/desktop run typecheck` | Strict TypeScript check | **PASS** (`0` errors) |
| `npm --prefix apps/desktop test` | Frontend component & integration suite (Vitest + RTL) | **PASS** (`15 test files, 55 passed`) |
| `npm --prefix apps/desktop run build` | Production Vite + TypeScript bundle (`dist/`) | **PASS** (`built in 8.39s`) |
| `npx playwright test` | Chromium UI/UX layout (`1024x768`–`1920x1080`, `100–150%` DPI) & `axe-core` WCAG 2.2 AA | **PASS** (`25 passed`, 0 critical/serious WCAG violations) |
| `cargo test --workspace --locked` | Rust core, SQLite migrations 001–003, IPC contracts & sidecar streaming | **PASS** (`17 passed` across all binary/integration targets) |
| `package-windows.ps1 -BundlePython -ArchiveMilestone "sprint16-gelombangai-evidence-rag"` | Offline NSIS EXE, portable ZIP, SHA256SUMS & slot-33 archive | **PASS** (exit code `0`) |
| Live `tauri-driver` (`v2.2.0`) + `msedgedriver` (`158.0.4370.45`) Desktop E2E | Native Windows WebView2 launch -> `AI Research Assistant` -> `sidecar_health` & `retrieve_eeg_knowledge` IPC + screenshot | **PASS** (`status=passed`, `overflowPx=0`, screenshot verified) |
| Security & Git Hygiene (`check-git-hygiene.sh --staged`) | Zero `.edf` / `.onnx` / secret exposure in Git index (`datasets/local/` & `data/` ignored) | **PASS** |

## 2. Empirical AI & Science Highlights

- **EEGMAT 36-Subject Zero-Leakage Classifier:** Participant-disjoint 5-fold `StratifiedGroupKFold` achieves balanced accuracy `0.5278` (95% CI `[0.4195, 0.6434]`), macro F1 `0.5278`, ROC-AUC `0.5648`, vs majority dummy `0.5000`, with CPU ONNX parity `1.192e-07` (`<= 1e-5`).
- **30-Query FTS5 Retrieval:** `recall@5 = 1.0000` (`28/28`), negative control rejection `1.0000` (`2/2`).
- **Local Gemma 4 Comparison (`10` real snapshots):** `gemma4:e4b` (`8/10` native schema pass, `p50 = 17.026 s`, `0` diagnostic violations) outperformed `gemma4:e2b` (`5/10` pass, `p50 = 11.814 s`, `0` diagnostic violations); unreachable-Ollama deterministic fallback verified cleanly.
