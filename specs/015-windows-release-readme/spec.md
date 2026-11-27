# Spec 015: Non-Technical Windows Installer, v0.8.0 Release, Direct-Run Target & README

**Feature Branch**: `codex/release-target-exe-sdd` | **Status**: Active SDD | **Version Target**: `0.8.0`

## 1. Problem Statement

1. Non-technical users need **Download & Installation** (`Download for Windows`, `Download -> Install -> Launch -> Ready to Use`, offline portable `.zip`, `SHA256SUMS.txt`) immediately at the top of `README.md`, backed by a live `v0.8.0` GitHub Release.
2. NSIS installers must bundle the offline Python 3.12 scientific runtime (`hooks.nsh`) and handle absent WebView2 automatically (`downloadBootstrapper`).
3. **Target Direct-Run & Bundle Gap**: `target/29_20261127_v0.8.0_self-contained-release/release/` only archived nested `bundle/` installers/ZIPs with no directly launchable `eeg-research-workstation.exe`, while `target/release/resources/` kept stale Nov 22 manual/worker files and `target/release/bundle/` retained obsolete pre-offline artifacts violating `AGENTS.md` §3.
4. **Release & Branch Hygiene**: `.github/workflows/release.yml` failed if re-run against an existing tag release (`gh release create`), and merged PR branches stayed unpruned on `origin`.

## 2. Functional Requirements & User Stories

- **FR-001 (Self-Contained NSIS Installer)**: Bundle locked CPython 3.12 + MNE/SciPy/PyTorch/ONNX Runtime via `python-runtime.tar.gz` and `apps/desktop/src-tauri/nsis/hooks.nsh` (`NSIS_HOOK_POSTINSTALL` / `NSIS_HOOK_PREUNINSTALL`), plus `webviewInstallMode = downloadBootstrapper (silent: true)` in `apps/desktop/src-tauri/tauri.conf.json`.
- **FR-002 (Standalone Offline Portable Bundle)**: Build `EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip` from an isolated staging folder with `Run-EEG-Workstation.bat` passing `-ExecutionPolicy Bypass`.
- **FR-003 (User-First `README.md`)**: Keep **Download & installation**, CTA button, 4-step quick start, offline portable guide, and `SHA256SUMS.txt` at the top of `README.md`, preserving HGI Studio / UGM context and technical/academic accuracy.
- **FR-004 (Version Synchronization)**: Align `0.8.0` across `package.json`, `package-lock.json`, `Cargo.toml`, `tauri.conf.json`, UI fallbacks, `CHANGELOG.md`, `README.md`, `USER_MANUAL.md`, `EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`, Git tag `v0.8.0`, and GitHub Release `v0.8.0`.
- **FR-005 (Clean-Environment Verification)**: Verify silent NSIS `/S` install/uninstall, `eeg_worker health`, desktop startup, and portable offline dry-run under `PATH` stripped of system Python and `uv`.
- **FR-006 (Direct-Run `target/release/` & Milestone Archive)**:
  - **Given** a developer or reviewer opens `target/release/` or the newest milestone archive `target/<NN>_<YYYYMMDD>_v0.8.0_<milestone>/release/`
  - **When** executing `scripts/package-windows.ps1 -BundlePython [-ArchiveMilestone <name>]`
  - **Then** both `target/release/` and `<archive>/release/` contain freshly synced `eeg-research-workstation.exe`, `Run-EEG-Workstation.bat`, `run-workstation.ps1`, `README-QUICKSTART.txt`, and `resources/` (`docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`, `python/eeg_worker/`, and `python/runtime/` when `-BundlePython`), while `target/release/bundle/` holds only latest artifacts matching `SHA256SUMS.txt`.
- **FR-007 (Idempotent Release & Clean PR/Branch State)**:
  - **Given** a squash-merged PR on `main` and annotated tag `v0.8.0`
  - **When** `.github/workflows/release.yml` runs on tag push
  - **Then** CI runs `System32/tar.exe`, smoke-tests NSIS `/S` + portable ZIP, updates/creates GitHub Release `v0.8.0` idempotently (`gh release upload --clobber` when existing), and merged PR feature branches (`codex/v0.8.0-installer-readme`, `codex/fix-release-smoke`, `codex/release-target-exe-sdd`) are cleaned up.

## 3. Success Criteria

- **SC-001**: `target/release/eeg-research-workstation.exe` and `target/<NN>_.../release/eeg-research-workstation.exe` exist at the latest build timestamp with byte-identical `EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf` SHA-256 to `docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`.
- **SC-002**: `target/release/bundle/` contains strictly `nsis/EEG-Research-Workstation-v0.8.0-win64-setup.exe`, `portable/EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip`, and `SHA256SUMS.txt`.
- **SC-003**: `tests/test_packaging_release_contract.py`, `ruff`, `tsc --noEmit`, `vitest`, `cargo test --workspace`, and `pytest` all pass with zero failures.
- **SC-004**: `main` contains all squash-merged changes, `v0.8.0` points to `main` HEAD, `Build & Publish Windows Release` succeeds on `v0.8.0`, and `gh release view v0.8.0` reports matching uploaded assets.
