# Toolchain Audit (`docs/setup/toolchain-audit.md`)

> Audited on `2026-11-18` (UTC+7) on `d:\SEMESTER13\EEGPROJECT`.
> Policy: `AGENTS.md` §2 (`detect -> document -> install -> verify`). User-space tools were updated/installed non-destructively; machine-wide installers requiring UAC/Admin elevation were audited without bypassing UAC.

## 1. Host Environment

- **OS**: Windows 10/11 Pro 64-bit (`OsBuildNumber: 26300`, `WindowsVersion: 2009`, `OsArchitecture: 64-bit`)
- **CPU**: AMD Ryzen 7 4800H (8 Cores / 16 Logical Processors)
- **RAM**: 42,265,092,096 bytes (~39.4 GiB)
- **GPU**: NVIDIA GeForce RTX 2060 (6144 MiB VRAM), Driver `581.83`, reported `CUDA Version: 13.0` (`nvidia-smi`)
- **Disk Space**: `D:\` 614.3 GB free (1247 GB total); `C:\` 161.9 GB free (473.9 GB total)
- **Network Proxy**: `ProxyEnable=0`, direct GitHub & PyPI connectivity verified
- **Shell Elevation**: Standard non-elevated user (`Administrator == False`)

---

## 2. Core & Optional Tooling Matrix

| Tool | Gate | Status | Version (Observed) | Location / Source | Notes & Upgrade Path |
| --- | --- | --- | --- | --- | --- |
| **Rustup** | Required | **UPDATED** | `1.29.0 -> 1.29.3` (`edbc831ce 2026-11-02`) | `C:\Users\HP OMEN\.cargo\bin\rustup.exe` | Updated cleanly in user space (`rustup self update`). |
| **Rustc / Cargo (MSVC)** | Required | **UPDATED** | `1.96.0 -> 1.100.0` (`0ef1bc386 2026-11-09`), `stable-x86_64-pc-windows-msvc` | `C:\Users\HP OMEN\.cargo\bin\rustc.exe` | Latest stable MSVC toolchain; zero GNU/MSVC mix. |
| **Tauri CLI (v2)** | Required | **UPDATED** | `2.11.4 -> 2.12.6` | `C:\Users\HP OMEN\.cargo\bin\cargo-tauri.exe` | Updated to latest Tauri v2 (`^2.12`); skipped `3.0.0-alpha.6`. |
| **VS 2022 Community C++** | Required | **FOUND** | `17.14.45+37906.3` (MSVC `14.44.35207`) | `C:\Program Files\Microsoft Visual Studio\2022\Community` | `vswhere` confirmed `VC.Tools.x86.x64` installed & complete. |
| **Windows 10/11 SDK** | Required | **FOUND** | `10.0.22621.0`, `10.0.26100.0` | `C:\Program Files (x86)\Windows Kits\10\` | Satisfies Tauri v2 Windows build requirements. |
| **Edge WebView2 Runtime** | Required | **FOUND** | `157.0.4341.60` | `C:\Program Files (x86)\Microsoft\EdgeWebView\Application` | Verified in HKLM registry & running host processes. |
| **Python 3.12 (Isolated venv)** | Required | **INSTALLED** | `3.12.13` (managed by `uv`) | `python\eeg_worker\.venv\Scripts\python.exe` | Chosen over 3.13/3.14 for 100% `win_amd64` wheel coverage (incl. `pyedflib 0.1.42`). |
| **System Python** | Found | **FOUND** | `3.12.10` (`MSC v.1943 64 bit`) | `C:\Users\HP OMEN\AppData\Local\Programs\Python\Python312\python.exe` | Left intact; project uses isolated `python\eeg_worker\.venv`. |
| **pip / uv** | Required | **UPDATED** | `pip 26.2.1 -> 26.3`, `uv 0.11.19 -> 0.13.9` | `Python312\Scripts\uv.exe` | Latest `uv` installed cleanly in user Python scripts. |
| **Spec Kit CLI (`specify`)** | Required (SDD) | **UPDATED** | `0.9.6.dev0 -> 1.4.2` | `C:\Users\HP OMEN\.local\bin\specify.exe` | Upgraded from `github/spec-kit@v1.4.2`; initialized `.specify/` (`--integration agy`). |
| **Kiri Daemon (`libracoder/kiri`)** | Optional / Requested | **INSTALLED & VERIFIED (`D:\Kiri`)** | `Kiri 0.2.1` (Engine `27.5.1`, WSL2 `kiri`) | `D:\Kiri\kiri-win.exe` (Junction `%LOCALAPPDATA%\Kiri -> D:\Kiri`) | `C:` cleaned via UAC; MSI `v0.2.1` SHA-256 verified & unpacked to `D:\Kiri`; `ext4.vhdx` stored at `D:\Kiri\wsl\kiri\ext4.vhdx`; `docker --context kiri run --rm alpine:latest` passed (`kiri_d_drive_ok`). Spec: `specs/002-kiri-daemon-migration.md`. |
| **Node.js + npm** | Required | **FOUND** (`ADMIN_GATED_UPDATE`) | `v24.11.0` / `npm 11.6.1` | `C:\Program Files\nodejs\node.exe` | Active LTS (`>=22.17`), passes Tauri v2 gate. Latest LTS (`v24.22.3` / `v26.13.1`) requires Admin UAC (`Program Files`). |
| **Git for Windows** | Required | **FOUND** (`ADMIN_GATED_UPDATE`) | `2.47.1.windows.2` (`2.47.1.2`) | `C:\Program Files\Git\cmd\git.exe` | Supports `--filter=blob:none --depth 1`. Latest (`2.56.0.4`) requires Admin UAC (`winget upgrade Git.Git`). |
| **GitHub CLI (`gh`)** | Optional | **FOUND** (`ADMIN_GATED_UPDATE`) | `2.97.0` (Auth: `Adrian463588`) | `C:\Program Files\GitHub CLI\gh.exe` | Authenticated & working. Latest (`2.105.0`) requires Admin UAC (`winget upgrade GitHub.cli`). |
| **CMake / Ninja** | Conditional | **FOUND** | Present in PATH | `C:\Strawberry\c\bin\cmake.exe`, `ninja.exe` | Available if native deps require C/C++ build. |
| **WSL 2** | Required for Kiri | **FOUND** | `2.6.3.0` (Kernel `6.6.87.2-1`) | `C:\Windows\System32\wsl.exe` | Working; `Ubuntu-22.04` default, `kiri` imported as WSL2 (`3.0.5` upgrade requires Admin). |
| **SQLite CLI / VS Code / rtk** | Optional | **FOUND** | `rtk 0.37.2`, `sqlite3`, `code 1.145.2` | `rtk.exe`, `platform-tools\sqlite3.exe`, `Code.exe` | Available for diagnostics and token-efficient workflows. |
| **NVIDIA CUDA Toolkit / Driver** | Optional | **FOUND** (Out of Critical Path) | Driver `581.83` (`CUDA 13.0`), Toolkit `12.2` | `CUDA\v12.2\bin` | CPU path verified. Do NOT auto-upgrade drivers per `AGENTS.md`. |
| **Docker Desktop** | Optional | **FOUND** | `4.76.0` | `D:\Docker\bin\resources\bin\docker.exe` | Preserved untouched; Kiri added as lightweight `kiri` context. |

---

## 3. Isolated Python Scientific Stack (`python/eeg_worker/uv.lock`, Python `3.12.13`)

Verified installed versions inside `python/eeg_worker/.venv`:
- `mne==1.13.2`, `edfio==0.4.18`, `eeglabio==0.1.4`, `eegprep==0.5.0`, `pyedflib==0.1.42`
- `numpy==2.5.5`, `scipy==1.18.1`, `pandas==3.1.1`, `pyarrow==26.0.1`
- `scikit-learn==1.9.1`, `torch==2.15.0` (CPU default), `torchaudio==2.11.1`, `braindecode==2.0.0`, `skorch==1.4.0`
- `onnx==1.23.2`, `onnxscript==0.7.2`, `onnx-ir==1.1.0`, `onnxruntime==1.32.0`, `skl2onnx==1.20.0`
- `brainflow==5.24.0`
- `pytest==9.2.0`, `ruff==0.17.5`

---

## 4. Optional Elevated Commands (For User Approval / Elevated Terminal Only)

Existing `Git 2.47.1.2`, `Node.js v24.11.0 LTS`, `gh 2.97.0`, and `WSL 2.6.3.0` already satisfy all project build & runtime gates. If you wish to bump these system-wide machine packages to the newest upstream builds, run in an **Administrator PowerShell**:

```powershell
winget upgrade --id Git.Git --exact --source winget
winget upgrade --id OpenJS.NodeJS.LTS --exact --source winget
winget upgrade --id GitHub.cli --exact --source winget
```
