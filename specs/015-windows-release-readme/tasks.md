---
description: "Ordered tasks for Spec 015 — Direct-run target executable, clean bundle packaging, idempotent CI release, and Git/SDD completion"
---

# Tasks: Spec 015 — Windows Installer, Direct-Run Target & Release Completion

## Phase 1: Spec Kit & OpenSpec Alignment (Done before code)
- [x] T001 [FR-006/FR-007] Author [openspec/specs/13-windows-release-packaging.md](../../openspec/specs/13-windows-release-packaging.md), update [spec.md](./spec.md), create [plan.md](./plan.md), [tasks.md](./tasks.md), and [tests.md](./tests.md), and point `.specify/feature.json` to `specs/015-windows-release-readme`.

## Phase 2: TDD Contract (RED)
- [x] T002 [FR-001..FR-007] Add failing contract suite `tests/test_packaging_release_contract.py` verifying version parity, NSIS runtime hooks, WebView2 bootstrapper config, `package-windows.ps1` direct `$ReleaseDir` resource sync + clean `bundle/` + `-ArchiveMilestone`, and idempotent `release.yml` publishing. Run `pytest tests/test_packaging_release_contract.py` and confirm RED.

## Phase 3: Minimal-Diff Implementation (GREEN)
- [x] T003 [FR-006] Refactor `scripts/package-windows.ps1` using a shared `Sync-WorkstationResources` helper to stage cleanly in `target/tmp/portable-stage/`, sync `$ReleaseDir` (`resources/`, `run-workstation.ps1`, `Run-EEG-Workstation.bat`, `README-QUICKSTART.txt`), keep `target/release/bundle/` strictly aligned with `SHA256SUMS.txt`, and add `-ArchiveMilestone`.
- [x] T004 [FR-007] Update `.github/workflows/release.yml` so existing release tags update idempotently via `gh release upload --clobber` and `gh release edit`.
- [x] T005 [FR-004] Update [docs/setup/packaging-offline.md](../../docs/setup/packaging-offline.md) to reflect direct-run `target/release/eeg-research-workstation.exe`, clean `bundle/`, and `-ArchiveMilestone`.

## Phase 4: Local Build, Direct-Run & Verification (KEEP)
- [x] T006 [SC-001..SC-003] Run `ruff`, `tsc --noEmit`, `vitest`, `cargo test --workspace --locked`, and `pytest` (`test_packaging_release_contract.py` GREEN + full suite); execute `scripts/package-windows.ps1 -BundlePython -ArchiveMilestone verified-release` and test direct execution of `target/release/eeg-research-workstation.exe` and `target/30_20261127_v0.8.0_verified-release/release/eeg-research-workstation.exe` under isolated `PATH`.

## Phase 5: Commit, PR Squash-Merge, Branch Hygiene & Release Sync
- [ ] T007 [SC-004] Push `codex/release-target-exe-sdd`, open PR to `main`, wait for CI green, squash-merge (`gh pr merge --squash --delete-branch`), prune merged PR branches `codex/v0.8.0-installer-readme` & `codex/fix-release-smoke`, point annotated tag `v0.8.0` to `main` HEAD, verify `Build & Publish Windows Release` passes, and validate live release `v0.8.0` assets & `SHA256SUMS.txt`.
