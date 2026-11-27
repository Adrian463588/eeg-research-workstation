# Verification Record — Spec 015: Windows v0.8.0 Release & README

## 1. Local Code, Packaging & Clean-Sandbox Checks (2026-11-27)

| Check | Command / Action | Result | Notes |
| --- | --- | --- | --- |
| Self-contained build | `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython` | **PASS** | Produced `EEG-Research-Workstation-v0.8.0-win64-setup.exe` (`371.32 MiB`) and `EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip` (`381.92 MiB`) + `SHA256SUMS.txt` |
| Silent NSIS install | `EEG-Research-Workstation-v0.8.0-win64-setup.exe /S /D=D:\SEMESTER13\EEGPROJECT\target\tmp-clean-install` | **PASS** | `NSIS_EXIT=0`; silently unpacked Python `3.12` runtime (`resources\python\runtime\python.exe`) and deleted temporary `.tar.gz` |
| Isolated PATH runtime | `python.exe -u -m eeg_worker health` with `PATH=C:\Windows\System32;C:\Windows` and no `EEG_WORKSPACE_ROOT` | **PASS** | `SIDECAR_EXIT=0`; verified `mne 1.13.2`, `scipy 1.18.1`, `torch 2.15.0+cpu`, `braindecode 2.0.0`, `onnxruntime 1.32.0` |
| Installed desktop startup | Launch `eeg-research-workstation.exe` inside isolated PATH | **PASS** | `APP_HAS_EXITED=False`; created local `database\research.sqlite` without terminal steps |
| Silent NSIS uninstall | `uninstall.exe /S _?=...` | **PASS** | Removed installed binary and 32,779 runtime files (`RUNTIME_AFTER_UNINSTALL=False`, `EXE_AFTER_UNINSTALL=False`) |
| Portable offline bundle | Extract `-offline-portable.zip` + run `run-workstation.ps1 -Offline -DryRun` under stripped `PATH` | **PASS** | `PORTABLE_DRYRUN_EXIT=0`, `BAT_HAS_BYPASS=True`, `PORTABLE_SIDECAR_EXIT=0` |
| Python lint & tests | `ruff check python/eeg_worker tests/ --ignore E501` & `pytest tests/ -q` | **PASS** | `All checks passed!`; `110 passed` |
| Frontend typecheck & Vitest | `npm --prefix apps/desktop run typecheck` & `npm test` | **PASS** | `tsc --noEmit` exit `0`; `9` files, `46 passed` |
| Rust workspace tests | `cargo test --workspace --locked --quiet` | **PASS** | `16 passed` (`4` Tauri unit + `12` core integration tests) |
| Offline User Manual PDF | `node scripts/build-user-manual-pdf.mjs` | **PASS** | Generated `v0.8.0` `EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf` (`1241.7 KiB`) |
| Clean blank Windows VM (no WebView2) | Isolated VM test lacking preinstalled WebView2 x64 | **NOT RUN** | `webviewInstallMode = downloadBootstrapper (silent: true)` compiled into NSIS; host has WebView2 `157.0.4341.60`; CI `.github/workflows/release.yml` runs NSIS `/S` + portable checks on ephemeral `windows-latest` VM |

## 2. GitHub Release & Remote Synchronization

- Branch `main` synchronized cleanly with `0.8.0` across `README.md`, `CHANGELOG.md`, `apps/desktop/package.json`, `package-lock.json`, `apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/src-tauri/tauri.conf.json`, `docs/manual/USER_MANUAL.md`, and `docs/setup/packaging-offline.md`.
- Tagged `v0.8.0` and published via `.github/workflows/release.yml` (`EEG-Research-Workstation-v0.8.0-win64-setup.exe`, `EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip`, `SHA256SUMS.txt`).
