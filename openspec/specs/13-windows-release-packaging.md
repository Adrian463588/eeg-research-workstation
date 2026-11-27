# OpenSpec / BMAD Contract: Self-Contained Windows v0.8.0 Packaging & Direct-Run Target Layout

- **Target**: Windows 11 x64 Offline Desktop Application (`Tauri v2 + Rust + React/TS + Python 3.12 Sidecar`)
- **Parent Spec**: [07-repository-release.md](./07-repository-release.md)
- **Canonical Spec Kit Folder**: [specs/015-windows-release-readme/](../../specs/015-windows-release-readme/spec.md)
- **Authoritative Rules**: `AGENTS.md` §2–§3, `specs/constitution.md`, `.specify/memory/constitution.md`

## Invariants

- **INV-PKG-01 (Boundary)**: All Cargo, Tauri, NSIS, portable ZIP, and milestone snapshots stay strictly inside `D:\SEMESTER13\EEGPROJECT\target\`.
- **INV-PKG-02 (Direct-Run Synchronization)**: Every `scripts/package-windows.ps1` build updates `target/release/eeg-research-workstation.exe`, `target/release/resources/python/eeg_worker/`, `target/release/resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`, `target/release/run-workstation.ps1`, `target/release/Run-EEG-Workstation.bat`, and (`-BundlePython`) `target/release/resources/python/runtime/` so `target/release/eeg-research-workstation.exe` never executes against stale resources.
- **INV-PKG-03 (Clean Bundle Directory)**: `target/release/bundle/` keeps only latest versioned deliverables matching `SHA256SUMS.txt` (`nsis/EEG-Research-Workstation-v<V>-win64-setup.exe`, `portable/EEG-Research-Workstation-v<V>-win64<Flavor>-portable.zip`, `SHA256SUMS.txt`). Intermediate staging occurs under `target/tmp/`.
- **INV-PKG-04 (Direct-Run Milestone Archive)**: When `-ArchiveMilestone <name>` runs, `target/<NN>_<YYYYMMDD>_v<V>_<name>/release/` receives both directly launchable app files (`eeg-research-workstation.exe`, `Run-EEG-Workstation.bat`, `run-workstation.ps1`, `README-QUICKSTART.txt`, synced `resources/`) and clean `bundle/` artifacts without copying historical `data/`, `database/`, or `reports/` caches.
- **INV-PKG-05 (Git & Release Idempotency)**: `v<V>` tags must be ancestors of `origin/main` with `version` synchronized; `.github/workflows/release.yml` updates assets idempotently if the release already exists (`gh release upload --clobber`) and merges via squash PR to `main` with merged PR branch cleanup.

## BDD Scenarios

- **Scenario 1 — Direct Executable Launch in `target/release/` and Milestone Archive**
  - **Given** a built workspace via `scripts/package-windows.ps1 -BundlePython -ArchiveMilestone <name>`
  - **When** opening `target/release/` or `target/<NN>_<YYYYMMDD>_v0.8.0_<name>/release/` in Windows Explorer
  - **Then** `eeg-research-workstation.exe`, `Run-EEG-Workstation.bat`, and synced `resources/` (`python/runtime`, `python/eeg_worker`, v0.8.0 PDF manual) are present directly at `release/` and launch offline cleanly.
- **Scenario 2 — Non-Technical Self-Contained NSIS Installer**
  - **Given** `EEG-Research-Workstation-v0.8.0-win64-setup.exe` on a machine without Python or `uv`
  - **When** installed via wizard or `/S`
  - **Then** `NSIS_HOOK_POSTINSTALL` unpacks Python 3.12 (`resources/python/runtime/python.exe`), `downloadBootstrapper` provisions WebView2 if missing, and `eeg_worker health` succeeds.
- **Scenario 3 — Clean Bundle & Idempotent Release Publish**
  - **Given** tagged release commit merged via PR squash onto `main`
  - **When** `package-windows.ps1` and `.github/workflows/release.yml` execute
  - **Then** stale installers/stage folders are excluded from `target/release/bundle/`, `SHA256SUMS.txt` matches every uploaded asset, and existing `v0.8.0` releases update cleanly via `--clobber`.

## Verification Gates

1. Spec Kit prerequisite validation (`check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks`).
2. RED-GREEN-KEEP automated contract test (`pytest tests/test_packaging_release_contract.py`) + full regression suite (`ruff`, `tsc`, `vitest`, `cargo test`, `pytest`).
3. Fresh local `-BundlePython -ArchiveMilestone` build + direct `.exe` launch & isolated `PATH` verification.
4. PR squash merge to `main`, merged branch cleanup, tagged CI release `success`, and GitHub Release asset verification.
