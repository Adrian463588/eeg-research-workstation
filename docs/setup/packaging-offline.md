# Windows x64 Offline Packaging & Sidecar Strategy (`T015`)

- **Scope**: `FR-09`, `NFR-01` (`specs/plan.md`, `specs/tasks.md` `T015`, `AGENTS.md` §2–§3).
- `scripts/package-windows.ps1 -BundlePython` produces a synced direct-run `target/release/eeg-research-workstation.exe`, a self-contained NSIS `.exe` installer, a machine-wide WiX `.msi` installer, and an offline portable `.zip` containing the desktop executable, `eeg_worker` modules, locked CPython `3.12` scientific runtime (`resources/python/runtime/`), and bundled PDF User Manual while keeping `target/release/bundle/` strictly aligned to `SHA256SUMS.txt`.

## 1. Packaged Sidecar & Workspace Resolution (`crates/core/src/sidecar.rs`, `apps/desktop/src-tauri/src/lib.rs`)

1. **Read-only bundled resources (`exe_dir`)**: `resolve_sidecar_paths_with_exe` resolves `<exe_dir>/resources/python/runtime/python.exe` (installed via `EEG-Research-Workstation-v0.9.3-win64-setup.exe` or `EEG-Research-Workstation-v0.9.3-win64.msi`, run directly from `target/release/`, or unpacked from `-offline-portable.zip`), followed by `EEG_WORKSPACE_ROOT` and repository ancestor environments.
2. **Writable research workspace (`workspace_root`)**:
   - Portable ZIP and per-user NSIS (`%LOCALAPPDATA%\EEG Research Workstation`) keep `database/`, `data/`, `reports/`, and `analyses/` alongside the writable executable directory (unless overridden by `EEG_WORKSPACE_ROOT`).
   - Machine-wide MSI (`C:\Program Files\EEG Research Workstation`) and read-only directories automatically store mutable workspace state under `%LOCALAPPDATA%\org.eegresearch.workstation\workspace` so non-admin users never encounter Program Files write-permission errors.

## 2. Microsoft Edge WebView2 Strategy

- Verified host WebView2 runtime: `158.0.4370.61` (`C:\Program Files (x86)\Microsoft\EdgeWebView\Application`).
- `tauri.conf.json` configures `bundle.windows.webviewInstallMode = { "type": "downloadBootstrapper", "silent": true }` so build time requires zero CDN access, Windows 11 hosts skip WebView2 installation offline when preinstalled, and Windows machines lacking WebView2 install the official Evergreen Bootstrapper automatically during NSIS or MSI setup.
- For strictly air-gapped Windows 10 machines lacking WebView2, pre-install Microsoft's official x64 WebView2 redistributable alongside the offline portable bundle (`Run-EEG-Workstation.bat` and `run-workstation.ps1` verify WebView2 presence before launch).

## 3. Reproducible Build & Milestone Archival Commands

From the repository root, build the direct-run release binary, NSIS installer, WiX MSI installer, offline portable ZIP, and `SHA256SUMS.txt`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython
```

To archive the verified snapshot chronologically under `target/<NN>_<YYYYMMDD>_v0.9.3_<milestone>/release/` with both the directly launchable `eeg-research-workstation.exe` (+ `resources/`) and `bundle/`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython -ArchiveMilestone verified-release
```

All three deliverables (`EEG-Research-Workstation-v0.9.3-win64-setup.exe` via `apps/desktop/src-tauri/nsis/hooks.nsh`, `EEG-Research-Workstation-v0.9.3-win64.msi` via `apps/desktop/src-tauri/wix/python-runtime.wxs`, and `EEG-Research-Workstation-v0.9.3-win64-offline-portable.zip`) run without terminal setup on clean Windows 10/11 x64 systems.
