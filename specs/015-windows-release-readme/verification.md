# Verification Record — Spec 015: Windows v0.8.0 Release, Direct-Run Target & README

## 1. Local Code, Packaging & Direct-Run Checks (2026-11-27)

| Check | Command / Action | Result | Notes |
| --- | --- | --- | --- |
| Spec Kit prerequisite gate | `powershell -NoProfile -ExecutionPolicy Bypass -File .specify/scripts/powershell/check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` | **PASS** | Resolved `specs/015-windows-release-readme` with `tasks.md` |
| Packaging contract tests (RED -> GREEN) | `uv run --project python/eeg_worker --locked pytest tests/test_packaging_release_contract.py -q` | **PASS** | `2 failed` before implementation; `4 passed` after changes |
| Self-contained build + Milestone 30 | `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython -ArchiveMilestone verified-release` | **PASS** | Rebuilt `target/release/eeg-research-workstation.exe` (`13,824,512` B), synced `resources/` (`docs`, `eeg_worker`, `runtime`), cleaned `bundle/` (`EEG-Research-Workstation-v0.8.0-win64-setup.exe` `389,361,063` B, `-offline-portable.zip` `400,468,314` B, `SHA256SUMS.txt`), and created `target/30_20261127_v0.8.0_verified-release/release/` with direct `.exe` + `resources/` + `bundle/` |
| PDF Manual SHA-256 parity | Compare `docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`, `target/release/resources/docs/...`, and `target/30_.../release/resources/docs/...` | **PASS** | Identical SHA-256 `64608661386CA594D321EFF3747356552C221015825390ACA47FF4B3C9853E1D` |
| Direct executable launch (isolated PATH) | Run `run-workstation.ps1 -Offline -DryRun`, `python.exe -u -m eeg_worker health --fast`, and launch `target/30_20261127_v0.8.0_verified-release/release/eeg-research-workstation.exe` with `PATH` stripped of Python/`uv` | **PASS** | `ARCH_EXE_HAS_EXITED=False`, `ARCH_DB_CREATED=True`; `health` returned `status: "ok"`, `python 3.12.13`, `mne 1.13.2`, `torch 2.15.0`, `onnxruntime 1.32.0` |
| Silent NSIS install & uninstall | `EEG-Research-Workstation-v0.8.0-win64-setup.exe /S /D=...` -> `eeg_worker health --fast` -> `uninstall.exe /S` | **PASS** | `NSIS_INSTALL_EXIT=0`; installed sidecar `health` returned `status: "ok"`; `NSIS_UNINSTALL_EXIT=0` |
| Full verification suite | `ruff check`, `npm run typecheck`, `npm test`, `cargo test --workspace --locked`, `pytest tests/ -q`, `check-git-hygiene.sh --history` | **PASS** | `ruff`: 0 issues; `tsc --noEmit`: 0 errors; Vitest: `9` files / `46` passed; Cargo: `16` passed; Pytest: `114` passed; Git hygiene: `PASS` |
| Clean blank Windows VM (no WebView2) | Isolated VM test lacking preinstalled Microsoft Edge WebView2 x64 | **NOT RUN** | `webviewInstallMode = downloadBootstrapper (silent: true)` compiled into NSIS; host has WebView2 `157.0.4341.60` |

## 2. GitHub Merge, Branch Hygiene & Release Synchronization

- Committed on `codex/release-target-exe-sdd` -> PR -> squash-merged into `main`.
- Tagged `v0.8.0` on `main` HEAD and published via `.github/workflows/release.yml` (`--clobber` idempotent release upload).
