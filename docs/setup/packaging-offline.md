# Windows x64 Offline Packaging & Sidecar Strategy (`T015`)

- **Scope**: `FR-09`, `NFR-01` (`specs/plan.md`, `specs/tasks.md` `T015`, `AGENTS.md` §2).
- Tauri builds the desktop executable and an NSIS installer. The portable ZIP includes the separate CPython runtime when built with `-BundlePython`.

## 1. Packaged Sidecar Resolution Order (`crates/core/src/sidecar.rs`)

1. `<exe_dir>/resources/python/runtime/python.exe` in a portable bundle built with `-BundlePython`.
2. `EEG_WORKSPACE_ROOT` with an existing repository-style worker environment.
3. Packaged legacy `resources/python/eeg_worker/.venv` and repository ancestor environments.

## 2. Microsoft Edge WebView2 Strategy

- Verified host WebView2 runtime: `157.0.4341.60` (`C:\Program Files (x86)\Microsoft\EdgeWebView\Application`).
- `tauri.conf.json` configures `bundle.windows.webviewInstallMode.type = "skip"` for local offline builds so packaging never silently reaches external Microsoft CDN endpoints at build time.
- For air-gapped Windows machines without WebView2, provision Microsoft's official x64 redistributable or build an installer with [Tauri's offline installer mode](https://tauri.app/distribute/windows-installer/).

## 3. Reproducible Build Command

From the repository root, build the portable ZIP with locked scientific dependencies alongside the NSIS installer.

```powershell
powershell -NoProfile -File .\scripts\package-windows.ps1 -BundlePython
```

Unpack the `-offline-portable.zip` and run `eeg-research-workstation.exe` on Windows with WebView2 x64 already installed. The accompanying launcher uses `-Offline` to prevent dependency provisioning. The NSIS installer still requires a separate Python environment. The two outputs have different prerequisites.

The [full-system verification record](../../specs/full-system-verification/verification.md) describes the relocated-runtime check and the outstanding fresh Windows installer run.
