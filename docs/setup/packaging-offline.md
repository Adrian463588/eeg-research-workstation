# Windows x64 Offline Packaging & Sidecar Strategy (`T015`)

- **Scope**: `FR-09`, `NFR-01` (`specs/plan.md`, `specs/tasks.md` `T015`, `AGENTS.md` §2).
- **Important Boundary (`AGENTS.md`)**: Tauri release output produces BOTH the desktop executable (`eeg-research-workstation.exe`) and NSIS installer (`EEG Research Workstation_0.1.0_x64-setup.exe`). A compiled desktop installer is **not** falsely claimed to contain the entire Python/PyTorch/MNE `.venv` inside one standalone `.exe` binary unless those runtime artifacts are explicitly staged in `resources/python/` alongside the installed application.

## 1. Packaged Sidecar Resolution Order (`crates/core/src/sidecar.rs`)

1. `EEG_WORKSPACE_ROOT` environment override (when explicitly configured).
2. `<exe_dir>/resources/python/eeg_worker/.venv/Scripts/python.exe` (installed offline sidecar bundle).
3. Ancestor search from `current_exe()` / `current_dir()` locating `python/eeg_worker/.venv/Scripts/python.exe`.

## 2. Microsoft Edge WebView2 Strategy

- Verified host WebView2 runtime: `157.0.4341.60` (`C:\Program Files (x86)\Microsoft\EdgeWebView\Application`).
- `tauri.conf.json` configures `bundle.windows.webviewInstallMode.type = "skip"` for local offline builds so packaging never silently reaches external Microsoft CDN endpoints at build time.
- For clean air-gapped target Windows 11 machines lacking pre-installed WebView2, bundle Microsoft's official `MicrosoftEdgeWebView2RuntimeInstallerX64.exe` into the distribution folder and switch `webviewInstallMode` to `"offlineInstaller"` pointing to its relative path prior to final air-gapped VM smoke QA.

## 3. Reproducible Build Command

Run from repository root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1
```
