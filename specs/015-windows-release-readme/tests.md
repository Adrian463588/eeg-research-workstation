# Tests: Spec 015 — Windows Packaging, Direct-Run Target & Release Verification

| Test ID | Traces To | Verification Command / Assertion | Expected Result |
| --- | --- | --- | --- |
| **PKG-01** | FR-004 | `pytest tests/test_packaging_release_contract.py -k version_parity` | `0.8.0` consistent across `tauri.conf.json`, `Cargo.toml`, `package.json`, `README.md`, `CHANGELOG.md`, `USER_MANUAL.md` |
| **PKG-02** | FR-001, FR-002 | `pytest tests/test_packaging_release_contract.py -k installer_and_portable` | `downloadBootstrapper` silent in `tauri.conf.json`; `hooks.nsh` defines postinstall/preuninstall; `Run-EEG-Workstation.bat` passes `-ExecutionPolicy Bypass` |
| **PKG-03** | FR-006 | `pytest tests/test_packaging_release_contract.py -k target_layout_and_archive` | `package-windows.ps1` syncs `$ReleaseDir\resources\`, moves raw setup into clean name, cleans stale staging from `bundle/`, supports `-ArchiveMilestone` inside `target/` |
| **PKG-04** | FR-007 | `pytest tests/test_packaging_release_contract.py -k release_workflow_idempotent` | `release.yml` uses `System32/tar.exe`, validates NSIS `/S` + `health --fast`, and updates existing tag releases with `--clobber` |
| **PKG-05** | SC-001, SC-002 | `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython -ArchiveMilestone verified-release` | Both `target/release/eeg-research-workstation.exe` and `target/30_.../release/eeg-research-workstation.exe` launch cleanly with synced v0.8.0 PDF/runtime; `bundle/` contains only 3 `SHA256SUMS.txt`-verified artifacts |
| **PKG-06** | FR-005 | Isolated `PATH=C:\Windows\System32;C:\Windows` test on direct `30_.../release/eeg-research-workstation.exe` + NSIS `/S` + uninstall | App starts cleanly, `resources/python/runtime/python.exe -u -m eeg_worker health` exits `0`, manual PDF SHA-256 matches repo `docs/manual/` |
| **PKG-07** | SC-003, SC-004 | Full `ruff`, `tsc`, `vitest`, `cargo test --workspace`, `pytest`, CI `devsecops.yml`, PR squash merge, `release.yml` on tag `v0.8.0` | Zero test failures; live `v0.8.0` release `isDraft=false`, `Latest`, matching `SHA256SUMS.txt` |
