# Sprint 10 Verification Matrix & Test Plan

| Suite | Command / Method | Scenarios Covered | Target Gate |
|---|---|---|---|
| **Rust Unit Tests** | `cargo test --workspace` | `find_linked_research_workspaces` (1 valid, multi valid, stale hash, missing, corrupt, unsafe paths), `register_workspace_link`, `resolve_user_manual_path`, existing `crates/core` suite | G3 / G5 |
| **Frontend Vitest + RTL + axe-core** | `npm --prefix apps/desktop test` | Existing `app.test.tsx` + `sprint09-uiux.test.tsx` + new `sprint10-onboarding.test.tsx` (15 PRD Sec. 15 scenarios + keyboard + axe-core) | G3 / G5 |
| **Frontend Typecheck & Build** | `npm --prefix apps/desktop run typecheck && npm --prefix apps/desktop run build` | Strict TypeScript & Vite production bundle | G3 / G5 |
| **Playwright Chromium E2E + axe-core** | `npm --prefix apps/desktop run test:e2e` | Viewports `1280x720`, `1440x900`, `1920x1080`, zero horizontal overflow, spotlight viewport clamping, Escape/Tab/Enter navigation, Batch COMPLETED -> Continue Research 1-click reopen, Help Hub, 0 critical/serious axe violations | G5 |
| **Python Scientific Regression** | `python/eeg_worker/.venv/Scripts/python.exe -m ruff check python/eeg_worker tests/ --ignore E501` & `pytest tests/ -v --tb=short` | Zero regression across 71 existing scientific DSP/MNE/SciPy/stats/LOSO/ONNX tests | G5 |
| **PDF Manual Visual QA** | `pdfcraft` MCP / `pdfcraft-cli` | Inspect every page of `EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`, verify typography, page breaks, bookmarks/links, resolution, zero PII | G4 |
| **Native Windows Desktop E2E** | Fresh `target/release/eeg-research-workstation.exe` + WebView2 CDP | Offline boot, live `get_user_manual_info`, read-only verification of `POST KONTROL` batch -> workspace link lookup, temp end-to-end reopen + cold-restart persistence, zero IPC/console errors | G5 / G6 |
| **DevSecOps & CI Release** | `sh scripts/check-git-hygiene.sh --staged`, `gh run watch`, `gh release view v0.6.0` | Clean git tree, green GitHub Actions CI, valid v0.6.0 NSIS EXE + Offline Portable ZIP + SHA256SUMS.txt | G6 |
