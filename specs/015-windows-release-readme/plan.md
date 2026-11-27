# Implementation Plan: Spec 015 — Windows Release, Direct-Run Target & Packaging Hygiene

**Branch**: `codex/release-target-exe-sdd` | **Date**: `2026-11-27` | **Spec**: [spec.md](./spec.md)

## Summary

Synchronize `target/release/` and chronological milestone archives (`target/<NN>_<YYYYMMDD>_v0.8.0_<milestone>/release/`) so both expose a directly launchable `eeg-research-workstation.exe` with current `resources/` (`docs/`, `python/eeg_worker/`, `python/runtime/`), keep `target/release/bundle/` strictly limited to checksummed deliverables under `AGENTS.md` §3, make `.github/workflows/release.yml` idempotent for existing tags, clean merged PR branches, and validate via RED-GREEN-KEEP TDD plus full local and CI execution.

## Technical Context

- **Desktop / Build**: Tauri v2 (`apps/desktop/src-tauri/`), React 19 + TypeScript (`apps/desktop/`), PowerShell packaging (`scripts/package-windows.ps1`), NSIS (`apps/desktop/src-tauri/nsis/hooks.nsh`).
- **Python Sidecar**: Locked CPython `3.12.13` via `uv.lock` (`python/eeg_worker/`).
- **Target Platform**: Windows 11 x64 (`x86_64-pc-windows-msvc`).
- **CI / Release**: GitHub Actions (`devsecops.yml`, `release.yml`), GitHub CLI (`gh`).

## Constitution Check

- **Offline-First**: Direct-run `target/release/`, portable ZIP, and NSIS `.exe` bundle CPython `3.12.13` locally (`resources/python/runtime/`); zero external telemetry.
- **No Raw Data Leakage**: Milestone archival copies only binary, launchers, `resources/`, and `bundle/` — never `data/`, `database/`, or `reports/`; `.gitignore` + `check-git-hygiene.sh` unchanged and enforced.
- **KISS / DRY / Ponytail**: Single shared resource-sync helper inside `scripts/package-windows.ps1` populates portable stage and `target/release/` identically without external dependencies.

## Architecture & Vertical Slices

### Slice 1 — RED Contract Test (`tests/test_packaging_release_contract.py`)
- Encode invariants FR-001 through FR-007 as failing assertions before modifying scripts/workflows (`package-windows.ps1` direct resource sync, `-ArchiveMilestone`, clean `bundle/`, idempotent `release.yml`, version parity).

### Slice 2 — `scripts/package-windows.ps1` Direct-Run Sync, Clean Bundle & `-ArchiveMilestone`
1. Stage portable layout cleanly under `target/tmp/portable-stage/EEG-Research-Workstation-v<V>-win64<Flavor>` so `target/release/bundle/portable/` holds only the final `.zip` archive (removing legacy staging folders or unbundled mismatches).
2. Extract reusable `Sync-WorkstationResources` helper inside `scripts/package-windows.ps1` to sync `resources/python/eeg_worker/`, `resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`, `run-workstation.ps1`, `Run-EEG-Workstation.bat`, `README-QUICKSTART.txt`, and (`-BundlePython`) `resources/python/runtime/` into both portable staging and `$ReleaseDir`.
3. Replace duplicate NSIS installer copy with `Move-Item -Force` (`EEG Research Workstation_<V>_x64-setup.exe` -> `EEG-Research-Workstation-v<V>-win64-setup.exe`) so `bundle/` matches `SHA256SUMS.txt` 1:1.
4. Add optional `-ArchiveMilestone <name>` parameter to compute next sequential slot `target/<NN>_<YYYYMMDD>_v<V>_<name>/release/` and mirror the clean direct-run executable + launchers + `resources/` + `bundle/` cleanly.

### Slice 3 — Idempotent Release Workflow (`.github/workflows/release.yml`) & Docs
- Update `Smoke check & publish` step to check `gh release view "$GITHUB_REF_NAME"` and run `gh release upload ... --clobber` + `gh release edit` when already present, else `gh release create ...`.
- Update `docs/setup/packaging-offline.md` and `specs/015-windows-release-readme/verification.md`.

### Slice 4 — Full Packaging Build, Execution Verification, PR Squash Merge & Release Sync
- Clean stale `target/release/bundle/` leftovers, run `package-windows.ps1 -BundlePython -ArchiveMilestone verified-release`, verify `target/release/eeg-research-workstation.exe` and `target/30_.../release/eeg-research-workstation.exe` directly, open PR -> pass CI -> squash merge to `main` -> prune merged PR branches -> update tag `v0.8.0` -> confirm `release.yml` publishes updated assets cleanly.
