# Sprint 15 Release & Verification Report (`RELEASE_REPORT.md`)

**Date:** 2026-12-01  
**Release Version:** `v0.9.0`  
**Branch:** `codex/sprint-15-ai-research-assistant`  
**Milestone Archive:** `D:\SEMESTER13\EEGPROJECT\target\32_20261201_v0.9.0_sprint15-release-verified`

---

## 1. Windows Release Artifacts (`target/release/`)

Built cleanly via `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package-windows.ps1 -BundlePython -ArchiveMilestone "sprint15-release-verified"` (exit code `0`) after version alignment across `package.json`, `Cargo.toml`, `tauri.conf.json`, `Cargo.lock`, `CHANGELOG.md`, `README.md`, `docs/manual/USER_MANUAL.md`, `scripts/build-user-manual-pdf.mjs`, and `docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`:

| Artifact | Path | Exact Size (Bytes) | Verified SHA-256 (`SHA256SUMS.txt`) |
|---|---|---|---|
| Desktop Binary | `target\release\eeg-research-workstation.exe` | `14,432,768` | Unbundled executable inside portable & archive |
| Windows Installer (NSIS) | `target\release\bundle\nsis\EEG-Research-Workstation-v0.9.0-win64-setup.exe` | `390,073,162` | `2ad4f6374b647a24d34f4c557f13f2620ea6c7eee777fa6ae5c5299e15141feb` |
| Offline Portable Bundle | `target\release\bundle\portable\EEG-Research-Workstation-v0.9.0-win64-offline-portable.zip` | `400,661,805` | `34c772677056e879f2b36437fa750f6b649f28480f6064a540417c9465b835fe` |
| Offline User Manual (PDF) | `target\release\resources\docs\EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf` | `1,287,546` | Rebuilt from `docs/manual/USER_MANUAL.md` (`v0.9.0`) |
| Checksum Manifest | `target\release\bundle\SHA256SUMS.txt` | — | Matched via `Get-FileHash -Algorithm SHA256` |

- `bundle/` hygiene preserved: only the active `v0.9.0` NSIS installer, portable ZIP, and `SHA256SUMS.txt` remain under `target\release\bundle\`.
- Chronological archive preserved under `D:\SEMESTER13\EEGPROJECT\target\32_20261201_v0.9.0_sprint15-release-verified` (`release\` executable, bundled Python runtime, PDF manual, and clean `bundle\`).

---

## 2. Final Automated Verification Matrix (Post-Final-Edit)

All software suites ran after the final documentation/manual parity update and build:

| Layer / Tool | Command | Outcome | Counts & Notes |
|---|---|---|---|
| Python Lockfile Check | `uv sync --project python\eeg_worker --locked --offline --check` | **PASS** | `Resolved 114 packages`, `Checked 94 packages` (`Would make no changes`) |
| Python Lint | `python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501` | **PASS** | `All checks passed!` |
| Python Test Suite | `python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -q --tb=short` | **PASS** | `127 passed` (`0` failed, `0` skipped, `210.97s`) |
| Rust Workspace Tests | `cargo test --workspace --locked` | **PASS** | `17 passed` (`4` lib unit + `2` `backend_pipeline_e2e` + `5` `core_contracts` + `3` `sprint04_jobs_and_db` + `2` `sprint05_stats_db` + `1` `sprint15_db_contracts`; `0` failed, `0` ignored) |
| TypeScript Check | `npm --prefix apps/desktop run typecheck` | **PASS** | `tsc --noEmit` (`0` errors) |
| Frontend Unit & Integration | `npm --prefix apps/desktop test` | **PASS** | `vitest run`: `14 files passed (14)`, `54 tests passed (54)` (`57.52s`) |
| Browser E2E & WCAG 2.2 AA | `npx playwright test` (inside `apps/desktop`) | **PASS** | `24 passed` (`0` failed, `1.4m`) across `batch-redesign`, `qeeg-redesign`, `sprint09-uiux`, `sprint10-onboarding`, `sprint11-qeeg`, `sprint12-qeeg` (`1024x768`–`1920x1080`, `100%`–`150%` DPI, `axe-core` `0` critical/serious violations) |
| Native WebDriver UI Automation | `Get-Command tauri-driver, msedgedriver` | **BLOCKED** | Host missing `tauri-driver` and `msedgedriver` binaries; mitigated via Chromium Playwright E2E + Rust sidecar integration + isolated `.exe` startup test |

---

## 3. Bundled Runtime & Native Binary Smoke Verification

1. **Bundled Python `3.12.13` Health Check (`target\release\resources\python\runtime\python.exe -u -m eeg_worker health --fast`):**
   - Exited `0`: `status = "ok"`, `pipeline_version = "1.1.0"`, `mne = "1.13.2"`, `scipy = "1.18.1"`, `pandas = "3.1.1"`, `pyarrow = "26.0.1"`, `sklearn = "1.9.1"`, `torch = "2.15.0"`, `braindecode = "2.0.0"`, `onnx = "1.23.2"`, `onnxruntime = "1.32.0"`, `skl2onnx = "1.20.0"`, `eegprep = "0.5.0"`.
2. **Bundled Ollama Runtime Probe (`probe_ollama_runtime()`):**
   - Exited `0`: `status = "running"`, `version = "0.40.19"`, `local_count = 12`, `cloud_count = 4`.
3. **Native Desktop Executable Startup (`target\release\eeg-research-workstation.exe`):**
   - Launched cleanly under isolated `WEBVIEW2_USER_DATA_FOLDER`: remained `RUNNING` without exit/crash (`ISOLATED_EXE_ALIVE=True`).
   - *Operational note:* Launching against the default user WebView2 profile failed earlier (`0x800700AA`) only when an older `v0.8.0` desktop instance was already running and holding the WebView2 user-data lock. Close prior workstation windows before launching `v0.9.0`.

---

## 4. Scientific, AI Evaluation & Scope Summary

- **Scientific Computation & Leakage-Free Modeling:** Verified independently against `scipy.signal.welch` on real `POST KONTROL\...\A1\EEG32EDFCase\0000888.EDF` (`welch_psd_max_abs_diff_uv2_hz = 0.0`), `1–40 Hz` vs `1–45 Hz` Gamma passband gating, and 8-participant real-EDF LOSO CV (`logreg` participant Macro F1 `0.6190`, ONNX max abs diff `7.033e-6 <= 1e-5`; `CleanEEGNet` `9.537e-7 <= 1e-5`) — see `revisions/Sprint_15/SCIENTIFIC_VALIDATION.md`.
- **Grounded AI Research Assistant (`qwen3-4b-fleet:latest`, RTX 2060):** `17 / 20` completed strictly grounded in `EvidencePacket` `[EV-*]`, `3 / 20` transparently returned `validation_failed` blocking ungrounded numbers after 1 retry, `0 / 20` unflagged hallucinations, `0 / 1` prompt-injection bypasses — see `revisions/Sprint_15/AI_EVALUATION.md`.
- **Intentional P1 Deferral:** **EP-11** (Exploratory artifact/feature anomaly detection) remains **DEFERRED (P1)** out of P0 release scope to keep lockfiles clean and core P0 workflows verified.
