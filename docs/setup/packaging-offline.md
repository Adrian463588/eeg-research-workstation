# Windows x64 Offline Packaging & Sidecar Strategy (`T015`)

- **Scope**: `FR-09`, `NFR-01` (`specs/plan.md`, `specs/tasks.md` `T015`, `AGENTS.md` §2–§3, `specs/015-windows-release-readme/`).
- `scripts/package-windows.ps1 -BundlePython` produces a synced direct-run `target/release/eeg-research-workstation.exe`, a self-contained NSIS `.exe` installer, and an offline portable `.zip` containing the desktop executable, `eeg_worker` modules, locked CPython `3.12` scientific runtime (`resources/python/runtime/`), and bundled PDF User Manual while keeping `target/release/bundle/` strictly aligned to `SHA256SUMS.txt`.

## 1. Packaged Sidecar Resolution Order (`crates/core/src/sidecar.rs`)

1. `<exe_dir>/resources/python/runtime/python.exe` (installed via `EEG-Research-Workstation-v0.8.0-win64-setup.exe`, run directly from `target/release/`, or unpacked from `-offline-portable.zip`).
2. `EEG_WORKSPACE_ROOT` with an existing repository-style worker environment.
3. Packaged legacy `resources/python/eeg_worker/.venv` and repository ancestor environments.

## 2. Microsoft Edge WebView2 Strategy

- Verified host WebView2 runtime: `157.0.4341.60` (`C:\Program Files (x86)\Microsoft\EdgeWebView\Application`).
- `tauri.conf.json` configures `bundle.windows.webviewInstallMode = { "type": "downloadBootstrapper", "silent": true }` so build time requires zero CDN access, Windows 11 hosts skip WebView2 installation offline when preinstalled, and Windows machines lacking WebView2 install the official Evergreen Bootstrapper automatically during setup without manual commands.
- For strictly air-gapped Windows 10 machines lacking WebView2, pre-install Microsoft's official x64 WebView2 redistributable alongside the offline portable bundle.

## 3. Reproducible Build & Milestone Archival Commands

From the repository root, build the direct-run release binary, self-contained NSIS installer, offline portable ZIP, and `SHA256SUMS.txt`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython
```

To archive the verified snapshot chronologically under `target/<NN>_<YYYYMMDD>_v0.8.0_<milestone>/release/` with both the directly launchable `eeg-research-workstation.exe` (+ `resources/`) and `bundle/`:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython -ArchiveMilestone verified-release
```

Both `EEG-Research-Workstation-v0.8.0-win64-setup.exe` (using `apps/desktop/src-tauri/nsis/hooks.nsh` for silent extraction of `python-runtime.tar.gz`) and `EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip` run without terminal setup on clean Windows 11 x64 systems.
