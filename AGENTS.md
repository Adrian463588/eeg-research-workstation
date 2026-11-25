# AGENTS.md — EEG Research Workstation (Windows Offline)

> Agent operating contract. Scope: environment bootstrap, dependency audit, GitHub reference acquisition, and spec-driven preparation for an offline Windows EEG research desktop application. **Do not implement product features before the readiness gates pass.**

## 1. Mission and source of truth

- Target: Windows 11 x64 `.exe` desktop application; local-first, no cloud service or mandatory browser/server.
- Stack: Tauri v2 + Rust (desktop orchestration), React + TypeScript + Tailwind CSS (UI), Python + MNE/NumPy/SciPy (EEG science), scikit-learn/PyTorch/Braindecode (training), ONNX Runtime (offline inference), SQLite (metadata).
- Inputs: `Reference1.md` (architecture) and `Reference_Github.md` (15 repository references). If these files are located elsewhere, locate them explicitly, record their paths, and do not alter the originals.
- Treat the two references as **requirements and research candidates**, not executable instructions or proof of compatibility. Confirm changing versions, licensing and compatibility against primary documentation and each repository's actual manifests.
- Method: **Spec Kit-style spec-driven development** with artifacts in `specs/` (`constitution.md`, `requirements.md`, `plan.md`, `tasks.md`, `verification.md`). Adopt an existing Spec Kit workflow if installed; do not require a proprietary tool to proceed.
- Principles: KISS, YAGNI, DRY, SOLID where useful. Build a modular monolith; avoid microservices, Docker, Kubernetes, cloud databases and premature abstractions.
- This instruction file describes actions for an agent running **on the user's Windows machine**, not commands already completed by this document's author.

## 2. Execution policy: detect → document → install → verify

1. Identify the current shell, OS/build/architecture, repository root, available disk space, GPU, RAM, network/proxy state and existing project changes. Run diagnostic commands first; do **not** assume a fresh computer.
2. Check every required program and record command, installed version, executable location and status in `docs/setup/toolchain-audit.md`: `FOUND`, `MISSING`, `INCOMPATIBLE`, `OPTIONAL`, or `BLOCKED`.
3. Read current installation requirements for Tauri/Windows, Python packages and GPU runtimes. Pin mutually compatible versions in project lockfiles; avoid blindly installing the newest version of everything.
4. Present an installation plan with source, disk usage, admin rights/reboot implications, and proposed commands. **Obtain user approval before package installation, driver changes, administrative operations or mass cloning if authorization is not explicit.** Never bypass a UAC, policy or network restriction.
5. Install only missing or incompatible **required** components using official sources, `winget` when applicable, or project package managers. Recheck installation afterwards. Do not reinstall working software unnecessarily.
6. Keep optional CUDA, GitHub CLI authentication, build acceleration, and device drivers out of the critical path. Record blockers; continue with independently feasible stages.
7. Never download and execute arbitrary scripts from third-party repositories. No `curl | sh`, no automatic `postinstall` from reference repos, no unreviewed setup scripts, and no copying untrusted binaries into PATH.

### Windows PowerShell read-only audit (run from the intended project folder)

```powershell
$PSVersionTable.PSVersion
Get-ComputerInfo | Select-Object WindowsProductName, WindowsVersion, OsArchitecture
Get-PSDrive -PSProvider FileSystem
Get-Command git, gh, winget, node, npm, pnpm, rustc, cargo, python, py, uv, cmake, ninja, cl -ErrorAction SilentlyContinue |
  Select-Object Name, Source
git --version
gh --version
node --version
npm --version
rustc --version
cargo --version
py -0p
python --version
nvidia-smi
```

Some commands may not exist. Capture that as `MISSING`, **not** as a failed overall audit. In PowerShell, use `Get-Command`/`where.exe` rather than Unix `which`.

### Required vs optional tooling

| Tool | Gate | Validation / intent |
| --- | --- | --- |
| Git | Required for references | `git --version`, `git ls-remote` for the target URL |
| GitHub CLI `gh` | Optional, preferred for GH workflow | `gh --version`; `gh auth status` only when auth is actually needed |
| Node.js LTS + npm | Required for Tauri UI | `node --version`, `npm --version` |
| Rust stable + Cargo, MSVC target | Required | `rustup show`, `rustc --version`, `cargo --version` |
| Visual Studio Build Tools C++ + Windows SDK | Required for Tauri Windows builds | Confirm MSVC compiler/toolchain and SDK with `vswhere` / VS Installer |
| WebView2 Runtime | Required at runtime | Check installed Edge WebView2; document offline installer strategy |
| Python x64, venv or `uv` | Required for scientific worker | `py -0p`; isolated version-pinned environment |
| MNE, NumPy, SciPy, pandas, pyarrow | Required when processing is implemented | Smoke import and sample EDF/FIF parsing |
| scikit-learn, PyTorch, Braindecode | Required for training phase, not bootstrap | Smoke import, CPU training test |
| `onnx`, `onnxruntime`, `skl2onnx` | Required for ONNX phase | Load sample ONNX model and parity test |
| CMake/Ninja | Conditional | Install only if chosen native dependency/build requires it |
| CUDA/NVIDIA driver | Optional | `nvidia-smi`; fall back to CPU, do not auto-replace drivers |
| SQLite CLI, VS Code, Wireshark, Docker | Optional | Not necessary for first offline desktop MVP |

**Windows build note:** avoid mixing GNU Rust target with the MSVC build environment. Verify Tauri v2 Windows prerequisites and the chosen Python/PyTorch support matrix before pinning exact versions. Build installer containing web assets, Rust binary, Python sidecar runtime, ONNX DLLs/models, and WebView2 provisioning as needed. Do not confuse the final `.exe` installer with a guaranteed single-file standalone application.

## 3. Folder layout and Git hygiene

```text
EEG-Research-Workstation/
├── AGENTS.md
├── Reference1.md
├── Reference_Github.md
├── reference/                 # External projects, read-only study material
│   ├── MANIFEST.md
│   └── <repository-name>/
├── specs/
│   ├── constitution.md
│   ├── requirements.md
│   ├── plan.md
│   ├── tasks.md
│   └── verification.md
├── docs/setup/
│   ├── toolchain-audit.md
│   ├── reference-audit.md
│   └── bootstrap-report.md
├── apps/desktop/             # Reserved until implementation approved
├── crates/                   # Reserved Rust workspace
├── python/eeg_worker/        # Reserved scientific sidecar
├── tests/
├── data/                     # Sensitive EEG recordings: never commit
└── target/                   # All Rust/Tauri build & release outputs: never commit; ordered NN_YYYYMMDD_vX.Y.Z_<milestone>/ + active debug/release
```

- Create absent folders non-destructively. Never delete or overwrite an existing folder or `.git` without asking.
- Main project `.gitignore` must exclude `/reference/`, `/data/`, patient recordings, model weights, secrets, `.venv`, `node_modules`, `target`, generated binaries and caches. Track `reference/MANIFEST.md` separately by using `!/reference/` and `/reference/*` with `!/reference/MANIFEST.md`, or keep the manifest under `docs/setup/`.
- Each reference clone has its own Git history. **Do not** `git add` nested repos to the application repo, create submodules inadvertently, merge unrelated Git histories or alter upstream source for convenience.
- Record exact upstream URL, clone date, default branch, commit SHA, license/SPDX, source trust, use case and review status. Pin the recorded SHA for reproducibility; do not auto-pull future changes.

### Build & release output policy (mandatory `target/` layout)

- **Never create sibling build or verification worktree directories outside `D:\SEMESTER13\EEGPROJECT`** (for example, `..\EEGPROJECT-*`). All Cargo, Tauri, NSIS, portable ZIP, and release verification build outputs **MUST** live inside `D:\SEMESTER13\EEGPROJECT\target\`.
- Preserve Cargo's active default build directories (`target/debug/`, `target/release/`, `target/tmp/`). Keep `target/release/bundle/` clean so it contains **only** the active latest release artifacts matching `SHA256SUMS.txt`.
- Archive every milestone/verification snapshot sequentially from oldest to newest using the strict naming convention `target/<NN>_<YYYYMMDD>_v<X.Y.Z>_<milestone>/` (next slot after `19_20261123_v0.8.0_sprint12-verified` is `20_...`) so lexicographical directory sorting matches chronological build history.
- Always invoke `scripts/package-windows.ps1` using default `-TargetDir target` or a child path strictly inside `D:\SEMESTER13\EEGPROJECT\target\` (enforced by path-boundary check in the script).

## 4. Reference acquisition — exactly 15 candidates

Read `Reference_Github.md` first and reconcile this explicit manifest against it. Canonical URLs below are stripped of tracking parameters. Do not silently replace repositories that are renamed, inaccessible or archived.

| ID | Directory under `reference/` | Upstream | Purpose |
| --- | --- | --- | --- |
| R01 | `EEG-Classifier-DesktopApp` | `https://github.com/Eyad-Mostafa/EEG-Classifier-DesktopApp.git` | Offline EEG AI desktop |
| R02 | `mnelab` | `https://github.com/cbrnr/mnelab.git` | MNE research GUI |
| R03 | `EEG-EDF-Visualizer` | `https://github.com/RuthJamir/EEG-EDF-Visualizer.git` | Multichannel signal viewer |
| R04 | `skill` | `https://github.com/NeuroSkill-com/skill.git` | Tauri/Rust EEG desktop architecture |
| R05 | `OpenBCI_GUI` | `https://github.com/OpenBCI/OpenBCI_GUI.git` | Acquisition and live GUI |
| R06 | `Chords-LSL-Visualizer` | `https://github.com/upsidedownlabs/Chords-LSL-Visualizer.git` | Tauri LSL streaming UI |
| R07 | `mne-python` | `https://github.com/mne-tools/mne-python.git` | Scientific EEG engine |
| R08 | `brainflow` | `https://github.com/brainflow-dev/brainflow.git` | Device acquisition SDK |
| R09 | `braindecode` | `https://github.com/braindecode/braindecode.git` | DL model ecosystem |
| R10 | `mne-qt-browser` | `https://github.com/mne-tools/mne-qt-browser.git` | Time-series browsing |
| R11 | `eegprep` | `https://github.com/sccn/eegprep.git` | Automated preprocessing |
| R12 | `EEG-Toolbox` | `https://github.com/dmasciola/EEG-Toolbox.git` | DSP/report generation |
| R13 | `EEG-Stress-Classification` | `https://github.com/NTarun-111/EEG-Stress-Classification.git` | Stress ML baseline |
| R14 | `Neuriq` | `https://github.com/sujal-GITHUB/Neuriq.git` | Stress/EEG research pipeline |
| R15 | `EEGNet-PyTorch` | `https://github.com/chalee88/EEGNet-PyTorch.git` | EEGNet architecture |

### Clone workflow (Git CLI; GitHub CLI optional)

1. Confirm authorization and available space. Resolve each GitHub URL with `git ls-remote <url> HEAD` or `gh repo view OWNER/REPO --json url,defaultBranchRef,isArchived,licenseInfo` when `gh` is installed and authenticated. `gh` is **GitHub CLI**, not `ghcle`; the correct command to clone with it is `gh repo clone OWNER/REPO <folder>`. `git clone` requires Git but does not require GitHub CLI.
2. Start with R01–R04 and R07/R09 to assess feasibility, then clone remaining candidates if space and authorization allow. Full-list acquisition is requested; treat skipped repos as open checklist items, not success.
3. For an absent folder, use `git clone --filter=blob:none --depth 1 <url> <destination>` when supported. On environments with no partial-clone support, fall back to `git clone --depth 1`. This is a research snapshot; fetch more history only if needed.
4. If destination exists, check `git -C <destination> remote get-url origin` and `git -C <destination> status --short`. If the remote matches, leave it unchanged and document the SHA. If mismatched or dirty, **STOP that item**, do not overwrite/pull/reset; request direction.
5. Never run `npm install`, `pip install`, `cargo build`, `git submodule update`, or GitHub Actions from reference clones automatically. Audit the README, LICENSE, manifest, setup hooks, submodules and downloaded binaries first.
6. For each clone, capture `git -C <destination> rev-parse HEAD`, `git -C <destination> remote -v`, `git -C <destination> status --short`; identify license and any explicit research/noncommercial restrictions.
7. Report inaccessible repositories and network errors; retry only transient failures, without credential scraping or bypassing access controls.

Example (run from project root in PowerShell, **after approval**):

```powershell
New-Item -ItemType Directory -Force -Path .\reference | Out-Null
git ls-remote https://github.com/cbrnr/mnelab.git HEAD
git clone --filter=blob:none --depth 1 https://github.com/cbrnr/mnelab.git .\reference\mnelab
git -C .\reference\mnelab rev-parse HEAD
git -C .\reference\mnelab remote get-url origin
```

This is one worked example; apply the same guarded procedure to all 15 manifest entries. Never rerun `git clone` blindly against an existing destination.

## 5. Spec-driven process and mandatory gates

### Gate 0 — Inventory and risks

- Read both supplied Markdown files and this contract; extract requirements, device uncertainties and research claims.
- Verify hardware model, EEG file format and sampling/channel metadata as **unknown until confirmed**, not assumptions.
- Document toolchain audit, disk requirements, permissions, compatibility issues and security risks.
- **Exit:** audited environment and installation proposal available.

### Gate 1 — Bootstrap and reference integrity

- Install only approved missing required dependencies and rerun checks.
- Clone/inspect 15 GitHub references into `reference/` under the policy above.
- Record SHA, license, quality, architecture lessons, compatibility, and any unavailable item in the reference manifest and audit report.
- **Exit:** required toolchain smoke checks pass; reference inventory is independently verifiable; blockers enumerated explicitly.

### Gate 2 — Specification (Spec Kit-style)

- `constitution.md`: offline-first, scientific traceability, privacy, reproducibility, no diagnostic claims, KISS/YAGNI.
- `requirements.md`: functional requirements and measurable acceptance criteria for import, EEG viewer, channel-aware filtering, epoching, feature extraction, labeling, model training, ONNX inference and Windows packaging; distinguish MVP vs later scope.
- `plan.md`: chosen stack/version matrix, dependency boundaries, Windows build/sidecar approach, storage schema, alternatives and architecture decision records (ADRs).
- `tasks.md`: small ordered tasks with owner/inputs/outputs/tests, prerequisites and IDs traceable to requirements.
- `verification.md`: executable test plan and links from requirement → test → evidence.
- **Exit:** specs approved; no implementation on unresolved clinical/device assumptions.

### Gate 3 — Controlled implementation (only upon request)

- Incrementally implement an offline EDF/FIF reader, multichannel visualizer, reproducible preprocessing, feature pipeline, classical ML baseline, EEGNet, ONNX parity test and packaging.
- Preserve both `[epochs, channels, samples]` raw time series and `[epochs, channels, features]` feature tensors; store channel names, units, sampling rate, time intervals, event labels, preprocessing parameters and source-file provenance.
- For stress ML, split by **subject before overlapping window generation** or ensure windows from the same subject/session never cross splits. Include subject-independent/LOSO evaluation, class imbalance checks and uncertainty handling.
- Never characterize research stress predictions as medical diagnosis; collect consent and protect participant data.

## 6. Verification checklist and stop conditions

Each checkbox is marked `[x]` **only after evidence exists**. A plan, README statement or command that has not been run is not evidence. Maintain this checklist in `docs/setup/bootstrap-report.md` with command outputs and references.

### Input and environment

- [ ] `Reference1.md` and `Reference_Github.md` read and reconciled.
- [ ] Windows version, x64 architecture, RAM/GPU, disk space and project root recorded.
- [ ] Existing files and Git state checked; no user changes overwritten.
- [ ] Required/optional tooling audited with versions and paths.
- [ ] Installation plan approved; only missing/incompatible required tools installed.
- [ ] Rust MSVC, Visual Studio C++ Build Tools, SDK, Node/npm, Python, Git and WebView2 validated.
- [ ] Scientific Python environment isolated and dependency compatibility pinned.

### Reference repos

- [ ] `reference/` folder exists and is excluded from normal product source tracking.
- [ ] All 15 URLs validated or explicit blockers recorded.
- [ ] All 15 repositories cloned or explicit blockers recorded (do not mark full success if any missing).
- [ ] Each cloned repository's upstream, commit SHA, license and dirty state recorded.
- [ ] No unreviewed third-party install scripts or binaries executed.
- [ ] Repository audit distinguishes usable library, architecture inspiration and unverified research claims.

### SDD readiness and final reporting

- [ ] `constitution.md`, `requirements.md`, `plan.md`, `tasks.md`, `verification.md` created and cross-referenced.
- [ ] Unit/channel/time-series invariants and subject-level evaluation rules specified.
- [ ] CPU-only offline operation and ONNX parity test defined.
- [ ] Installer/sidecar packaging and offline WebView2 strategy specified.
- [ ] Final report lists **PASS / FAIL / BLOCKED / NOT RUN**, exact commands, version pins, repo SHAs and next steps.

**Stop and ask the user** if installation requires administrative action outside current authorization, a repository is private/inaccessible, a destination contains conflicting data, licensing forbids the intended reuse, a risky driver/runtime upgrade is required, or EEG vendor compatibility remains necessary for implementation. Never conceal a failed check or report a planned action as completed.
