# Spec 015: Non-Technical Windows Installer, v0.8.0 Release & User-First README

## 1. Problem Statement
- `README.md` places developer/architecture context before download instructions, requires readers to navigate GitHub Releases manually, and notes that `v0.8.0` is not yet published.
- The existing NSIS `.exe` installer (`EEG-Research-Workstation-v0.8.0-win64-setup.exe`, ~4.6 MB) omits the bundled Python 3.12 scientific runtime and skips WebView2 checks (`webviewInstallMode.type = "skip"`), forcing non-technical users to run PowerShell scripts manually.
- The portable `.zip` launcher (`Run-EEG-Workstation.bat`) invokes `run-workstation.ps1` without `-ExecutionPolicy Bypass`, which fails under Windows default `Restricted` PowerShell policy.

## 2. Requirements
1. **R1 — Self-Contained Windows Installer (`EEG-Research-Workstation-v0.8.0-win64-setup.exe`)**:
   - Bundle the locked Python 3.12 + MNE/SciPy/PyTorch/ONNX Runtime sidecar inside the NSIS installer and extract it silently into `$INSTDIR\resources\python\runtime\` during installation (`NSIS_HOOK_POSTINSTALL`), cleaning up temporary archive files afterward and removing `resources\python\runtime\` during uninstall (`NSIS_HOOK_PREUNINSTALL`) while preserving user research folders.
   - Set `bundle.windows.webviewInstallMode` to `"downloadBootstrapper"` (`silent: true`) in `apps/desktop/src-tauri/tauri.conf.json` so Windows 11 systems with preinstalled WebView2 require zero network calls while clean Windows 10 machines lacking WebView2 install it automatically without terminal commands.
2. **R2 — Standalone Offline Portable Bundle (`EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip`)**:
   - Include `-ExecutionPolicy Bypass` in `Run-EEG-Workstation.bat` and verify standalone launch with `PATH` stripped of system Python/`uv`.
3. **R3 — Non-Technical User-First `README.md`**:
   - Place **Download & Installation** immediately after project title and brief summary, with a clear **Download for Windows** action linking directly to `EEG-Research-Workstation-v0.8.0-win64-setup.exe`, a 4-step **Download -> Install -> Launch -> Ready to Use** guide, offline portable `.zip` instructions, and `SHA256SUMS.txt` link.
   - Keep HGI Studio / Faculty of Psychology UGM attribution, capabilities, screenshots, workflow diagrams, limitations, privacy/security, and developer/testing sections accurate, clean, and concise while removing outdated `v0.6.0` notices.
4. **R4 — Version Synchronization & GitHub Release `v0.8.0`**:
   - Align `0.8.0` across `README.md`, `CHANGELOG.md`, `docs/manual/USER_MANUAL.md`, `OnboardingPrimitives.tsx`, `ModelsResultsSettingsScreens.tsx`, `apps/desktop/package.json`, `package-lock.json`, `Cargo.toml`, `tauri.conf.json`, Git tag `v0.8.0`, and published GitHub Release `v0.8.0`.
5. **R5 — Clean Windows Verification**:
   - Test NSIS `.exe` installation, sidecar scientific imports, desktop startup without terminal/system Python/`uv`, uninstallation, and portable offline launch under isolated environment variables inside `target/`.
