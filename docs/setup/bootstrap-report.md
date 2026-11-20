# Bootstrap & SDD Readiness Report (`docs/setup/bootstrap-report.md`)

> Date: `2026-11-18` (UTC+7) | Workspace: `d:\SEMESTER13\EEGPROJECT`
> Methodology: `AGENTS.md` (Gates 0–2) + **GitHub Spec Kit (`v1.4.2`)** + **BMAD-OpenSpec SDD**

---

## 1. Gate Status Summary

| Gate / Check Item | Status | Evidence & Notes |
| --- | --- | --- |
| **Gate 0 — Host & Toolchain Audit** | **PASS** | `docs/setup/toolchain-audit.md`; OS build `26300` x64, 39.4 GiB RAM, RTX 2060 (Driver `581.83`), `D:\` 614.3 GB free. |
| **User-Space Toolchain Updates** | **PASS** | `rustup 1.29.3`, `rustc 1.100.0`, `cargo 1.100.0`, `tauri-cli 2.12.6`, `pip 26.3`, `uv 0.13.9`, `specify-cli 1.4.2`. |
| **System-Wide Machine Updates (`Git`, `Node.js`, `gh`, `CUDA`, `WSL`)** | **BLOCKED (ADMIN UAC)** | Existing `Git 2.47.1.2`, `Node v24.11.0 LTS`, `gh 2.97.0`, `WSL 2.6.3.0`, `CUDA Driver 581.83` already pass compatibility gates. Elevated `winget` commands documented in `docs/setup/toolchain-audit.md` §4. |
| **Kiri Daemon (`libracoder/kiri v0.2.1`)** | **PASS (`D:\Kiri`)** | Previous `C:` installation removed via user UAC & Bitdefender allowed; `Kiri-0.2.1-x86_64.msi` SHA-256 verified and extracted to `D:\Kiri` with Junction `%LOCALAPPDATA%\Kiri -> D:\Kiri`; WSL2 `kiri` VHDX at `D:\Kiri\wsl\kiri\ext4.vhdx`; `setup-tools.ps1` (`TASK 0`–`TASK 4`) passed; `D:\Kiri\kiri-win.exe` running (PID `44708`, Engine `27.5.1`); `docker --context kiri run --rm alpine:latest echo "kiri_d_drive_ok"` returned `kiri_d_drive_ok`. |
| **Isolated Python `.venv` (`python/eeg_worker`)** | **PASS** | `cpython-3.12.13` + 86 pinned packages in `python/eeg_worker/uv.lock` (`mne 1.13.2`, `torch 2.15.0`, `braindecode 2.0.0`, `onnx 1.23.2`, `onnxscript 0.7.2`, `onnxruntime 1.32.0`, `skl2onnx 1.20.0`, `brainflow 5.24.0`, `eegprep 0.5.0`). |
| **Python Scientific + ONNX Smoke Suite (`tests/smoke_bootstrap.py`)** | **PASS** | `ruff check` (`All checks passed!`) and `pytest -v` (**5 passed in 16.36s**, 0 errors, 0 warnings) verified after final edit (`task-247`). |
| **All 15 GitHub Reference Clones (`reference/`)** | **PASS** | `15 / 15` cloned via `git clone --filter=blob:none --depth 1`, all `status=clean`, excluded from tracking via `.gitignore`, audited in `docs/setup/reference-manifest.md` & `docs/setup/reference-audit.md`. |
| **Spec Kit & BMAD-OpenSpec SDD Artifacts** | **PASS** | `specify init --here --script ps --integration agy --force` (`.specify/`, `.agents/skills/speckit-*`), `openspec/specs/01-eeg-workstation-sdd.md`, and `specs/{constitution,requirements,plan,tasks,verification}.md`. |
| **Gate 3 — Product Code Implementation** | **NOT RUN (Blocked by Design)** | Per `AGENTS.md`, product code awaits Gate 2 spec approval and `Reference1.md` §12 confirmation (EEG device, export format, primary mode). |

---

## 2. Verification Checklist (`AGENTS.md` §6)

### Input and environment
- [x] `Reference1.md` and `Reference_Github.md` read and reconciled.
- [x] Windows version, x64 architecture, RAM/GPU, disk space and project root recorded.
- [x] Existing files and Git state checked; no user changes overwritten (`git init -b main` + `.gitignore`).
- [x] Required/optional tooling audited with versions and paths (`docs/setup/toolchain-audit.md`).
- [x] Installation plan executed for authorized user-space updates (`rustup`, `rustc`, `tauri-cli`, `pip`, `uv`, `specify-cli`, Python `.venv`, `Kiri 0.2.1` relocated to `D:\Kiri` per `specs/002-kiri-daemon-migration.md`); admin-gated machine upgrades left untouched and documented.
- [x] Rust MSVC (`1.100.0`), Visual Studio C++ Build Tools (`17.14.45` / MSVC `14.44.35207`), Windows SDK (`10.0.22621.0`, `10.0.26100.0`), Node/npm (`v24.11.0` / `11.6.1`), Python (`3.12.13` venv & `3.12.10` host), Git (`2.47.1.windows.2`), and WebView2 (`157.0.4341.60`) validated.
- [x] Scientific Python environment isolated (`python/eeg_worker/.venv`) and dependency compatibility pinned (`python/eeg_worker/pyproject.toml`, `python/eeg_worker/uv.lock`).

### Reference repos
- [x] `reference/` folder exists locally and is completely excluded from Git & commit history (`.gitignore` excludes `reference/` and `/reference/`, enforced by `.githooks/pre-commit` and DevSecOps CI).
- [x] All 15 URLs validated (`15 / 15` `OK` via `gh repo view`).
- [x] All 15 repositories cloned cleanly (`15 / 15` `status=clean`).
- [x] Each cloned repository's upstream, commit SHA, license and dirty state recorded (`docs/setup/reference-manifest.md`).
- [x] No unreviewed third-party install scripts or binaries executed.
- [x] Repository audit distinguishes usable library, architecture inspiration and unverified/restricted research claims (`docs/setup/reference-audit.md`).

### SDD readiness and final reporting
- [x] `specs/constitution.md`, `specs/requirements.md`, `specs/plan.md`, `specs/tasks.md`, `specs/verification.md` created and cross-referenced (plus `.specify/` and `openspec/specs/`).
- [x] Unit/channel/time-series invariants (`INV-01`, `INV-02`) and subject-level evaluation rules (`INV-04`, LOSO before windowing) specified.
- [x] CPU-only offline operation (`INV-08`) and ONNX parity test (`INV-06`, `<= 1e-5`) defined.
- [x] Installer/sidecar packaging and offline WebView2 strategy specified (`specs/plan.md` §6, ADR-001..005).
- [x] Final report lists **PASS / FAIL / BLOCKED / NOT RUN**, exact commands, version pins, repo SHAs and next steps.

---

## 3. Observed Command Outputs & Reference SHAs

### Toolchain & Smoke Verification Commands Executed
```text
rustup 1.29.3 (edbc831ce 2026-11-02)
rustc 1.100.0 (0ef1bc386 2026-11-09)
cargo 1.100.0 (3acc79c0c 2026-11-05)
tauri-cli 2.12.6
uv 0.13.9 (6b2d39dcc 2026-11-17 x86_64-pc-windows-msvc)
specify-cli 1.4.2
Kiri 0.2.1 (relocated to D:\Kiri via MSI /a + Junction %LOCALAPPDATA%\Kiri -> D:\Kiri; Server version: 27.5.1; wsl kiri Running 2; docker --context kiri run --rm alpine:latest echo "kiri_d_drive_ok" -> kiri_d_drive_ok)
ruff check tests/smoke_bootstrap.py -> All checks passed! | pytest -v tests/smoke_bootstrap.py -> 5 passed in 16.36s
```

### Pinned Reference SHAs (`reference/`)
- `R01 EEG-Classifier-DesktopApp`: `749a5a62502ac52decbd97f8cc854ed78147687b` (Proprietary EULA)
- `R02 mnelab`: `8b8fd997aff3a5ca55a3dca9fc90e8725a39bee2` (`BSD-3-Clause`)
- `R03 EEG-EDF-Visualizer`: `0e7c514fef780886f1e4eed9337a8d318ad6c6cb` (`MIT`)
- `R04 skill`: `3d028d9e6625d80f030e026cbc323c3d973c5877` (`GPL-3.0-only`)
- `R05 OpenBCI_GUI`: `e23869e7b5cc621e733d8fa0d81f05d477264306` (`MIT`)
- `R06 Chords-LSL-Visualizer`: `852514fd1ca7954b461fac206bf92fa8662e0c34` (`GPL-3.0`)
- `R07 mne-python`: `e145acf72f952cc97414b67e9a72f02e1576f543` (`BSD-3-Clause`)
- `R08 brainflow`: `a2ddb720a16778cf5caff409e5c98632a88feaee` (`MIT`)
- `R09 braindecode`: `a1d5176a113bdbb0e8e970ef054293e4209accb0` (`BSD-3-Clause`)
- `R10 mne-qt-browser`: `868999060b7ba16f48c29c88eeaff480214dd51f` (`BSD-3-Clause`)
- `R11 eegprep`: `eec2f0f6328e9f134d76cdac432001553d0b68f4` (`BSD-2-Clause`)
- `R12 EEG-Toolbox`: `c07c2f654aa74092f45282128c4dc6f5c270e874` (`GPL-3.0`)
- `R13 EEG-Stress-Classification`: `a1757f2c52c50bd06565279e0ff282427e8c21b1` (`MIT`)
- `R14 Neuriq`: `9d5014808305274a8c0a9ef6f9ed8ad1100506d0` (No License)
- `R15 EEGNet-PyTorch`: `e6f2d8f28d4a9a12039eb5ae8652052edfb2fd3e` (No License)

---

## 4. Next Steps (Before Gate 3 Implementation)

1. **Optional Elevated System-Wide Tooling Updates** (only if desired; current versions pass all gates):
   ```powershell
   winget upgrade --id Git.Git --exact --source winget
   winget upgrade --id OpenJS.NodeJS.LTS --exact --source winget
   winget upgrade --id GitHub.cli --exact --source winget
   ```
2. **Confirm `Reference1.md` §12 Scope Decisions** to unlock Gate 3 (`T001`+):
   - Target EEG headset/device (or confirm standard offline EDF/BDF/FIF/BrainVision/EEGLAB MVP first)
   - Sample export file / format (especially if proprietary "Health" vendor software is involved)
   - Target MVP priority (Offline EEG Reader + Preprocessing + AI Stress Training/ONNX vs Reader-only vs Live streaming).
