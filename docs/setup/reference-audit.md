# Reference Repository Audit (`docs/setup/reference-audit.md`)

> Gate 1 Audit per `AGENTS.md` §4–§5. All 15 repositories from `Reference_Github.md` and `AGENTS.md` were validated via `gh repo view`, cloned shallow/blobless into `reference/`, and inspected read-only without running any third-party install scripts, submodules, or build hooks.

## 1. Reconciliation (`Reference_Github.md` vs `AGENTS.md`)

All 15 entries in `Reference_Github.md` match `AGENTS.md` §4 (`R01`–`R15`) 1-to-1 after stripping `?utm_source=chatgpt.com` tracking parameters. All 15 upstream repositories are public, non-archived, and cloned cleanly (`15 / 15`).

---

## 2. Category Breakdown & Compatibility Lessons

### A. Usable Python Libraries (Install via pinned PyPI wheels, NOT from `reference/` source)
1. **R07 `mne-python`** (`BSD-3-Clause`, SHA `e145acf72f952cc97414b67e9a72f02e1576f543`): Core EEG data structures (`Raw`, `Epochs`), EDF/BDF/BrainVision/EEGLAB/FIF readers, FIR/IIR filtering, re-referencing, ICA, Welch PSD.
2. **R09 `braindecode`** (`BSD-3-Clause`, SHA `a1d5176a113bdbb0e8e970ef054293e4209accb0`): PyTorch deep-learning EEG models (`EEGNetv4` / `EEGNet`, shallow/deep ConvNet, windowing). `pyproject.toml` notes `eegprep >= 0.4.0` requires Python `>=3.12`.
3. **R08 `brainflow`** (`MIT`, SHA `a2ddb720a16778cf5caff409e5c98632a88feaee`): Multi-language (C++/Rust/Python) board acquisition SDK including `SyntheticBoard` for testing; relevant to **P2 live acquisition** once hardware is confirmed.
4. **R11 `eegprep`** (`BSD-2-Clause` in `LICENSE`, SHA `eec2f0f6328e9f134d76cdac432001553d0b68f4`): EEGLAB-compatible Python `>=3.12` preprocessing toolkit; also includes `tools/iclabel/export_iclabel_onnx.py` & parity patterns. Note: requires `pyedflib>=0.1.42`, whose latest Windows binary wheel targets Python `<=3.12` (`cp312`).

### B. Architecture & UI Inspiration (Clean-Room Implementation Required)
5. **R04 `skill` (NeuroSkill)** (`GPL-3.0-only`, SHA `3d028d9e6625d80f030e026cbc323c3d973c5877`):
   - *Lessons*: Tauri v2 (`tauri = "2"`, `tauri-build = "2.5.6"`), single Cargo workspace `target-dir` avoiding multi-GB duplication, `crate-type = ["rlib"]` for desktop builds, explicit `rustls` crypto provider init, Node `>=22.17`.
   - *Risks*: **GPL-3.0-only** copyleft license, contains `.gitmodules` and `package.json` `postinstall` (`git config core.hooksPath .githooks`) — **must NOT copy code or execute install hooks**.
6. **R06 `Chords-LSL-Visualizer`** (`GPL-3.0`, SHA `852514fd1ca7954b461fac206bf92fa8662e0c34`):
   - *Lessons*: Tauri `2.5.0` + `tauri-build 2.2.0` + Radix UI + LSL Rust integration for live P2 streaming.
   - *Risks*: **GPL-3.0** license; requires external LSL stream producer.
7. **R02 `mnelab`** (`BSD-3-Clause`, SHA `8b8fd997aff3a5ca55a3dca9fc90e8725a39bee2`):
   - *Lessons*: Clean researcher workflow around MNE history/pipelines, optional `autoreject` / `python-picard`, Python `>=3.12`. (Qt desktop app, not Tauri/React).
8. **R03 `EEG-EDF-Visualizer`** (`MIT`, SHA `0e7c514fef780886f1e4eed9337a8d318ad6c6cb`):
   - *Lessons*: Vectorized NumPy channel QC (`models/signal_quality.py`: flatline `< 0.01 µV`, clipping `>= 3500 µV`, NaN count, RMS, PTP, name-based EOG/EMG/ECG channel fallback), Welch PSD, explicit research-only non-diagnostic disclaimer.
9. **R10 `mne-qt-browser`** (`BSD-3-Clause`, SHA `868999060b7ba16f48c29c88eeaff480214dd51f`):
   - *Lessons*: Decimation and multichannel time-series scroll ergonomics (PyQtGraph-based; informs React Canvas/WebGL viewport design).
10. **R05 `OpenBCI_GUI`** (`MIT`, SHA `e23869e7b5cc621e733d8fa0d81f05d477264306`):
    - *Lessons*: P2 OpenBCI device control, montage/impedance/playback UI conventions (Processing/Java codebase).
11. **R12 `EEG-Toolbox`** (`GPL-3.0`, SHA `c07c2f654aa74092f45282128c4dc6f5c270e874`):
    - *Lessons*: IIR notch 50/60 Hz, FIR design comparison, CAR/IDW interpolation, dynamic PDF report generation (`fpdf2`). **GPL-3.0** — study concepts only.

### C. Research Baselines & Unverified / Restricted Repositories
12. **R13 `EEG-Stress-Classification`** (`MIT`, SHA `a1757f2c52c50bd06565279e0ff282427e8c21b1`):
    - *Key Empirical Finding*: On SAM40 (40 subjects, 32ch Emotiv EPOC Flex @ 128 Hz), rigorous **40-fold LOSO-CV** yielded `0.587` (Random Forest) and `0.581` (tuned SVM) vs `0.552 ± 0.118` (compact 2.3k-param CNN) and `0.525` (EEGNet on 4 held-out subjects), highlighting that many 85–95% literature claims suffer from subject leakage across overlapping windows. Strongly validates our `INV-04` (subject-grouped split BEFORE windowing) and dual Classical ML + DL tracks.
13. **R01 `EEG-Classifier-DesktopApp`** (Proprietary EULA in `src/electron/license.txt`, SHA `749a5a62502ac52decbd97f8cc854ed78147687b`):
    - *Audit Warning*: No OSS license; EULA restricts usage to personal/non-commercial object code and claims trade-secret ownership of source structure. Uses Electron + Angular + FastAPI/Alembic (`mne==1.11`, `torch==2.11.0`). **DO NOT copy or adapt source code.**
14. **R14 `Neuriq`** (No License, SHA `9d5014808305274a8c0a9ef6f9ed8ad1100506d0`):
    - *Audit Warning*: Unlicensed repository; bundles `.mat`/`.npz`/`.joblib`/`.pyc` artifacts directly in Git; claims *"Clinical EEG-Based Anxiety & Stress Detection"* without clinical validation. Treat strictly as unverified research reference; **DO NOT reuse code, checkpoints, or clinical claims**.
15. **R15 `EEGNet-PyTorch`** (No License, SHA `e6f2d8f28d4a9a12039eb5ae8652052edfb2fd3e`):
    - *Audit Warning*: Unlicensed repository implementing *subject-dependent* motor-imagery EEGNet on BCI Competition IV-2a. **DO NOT use subject-dependent splitting or copy code**; use `braindecode` (`BSD-3-Clause`) for EEGNet with subject-independent LOSO splits.

---

## 3. Security & Cleanliness Confirmation
- No `npm install`, `pip install`, `cargo build`, `git submodule update`, or GitHub workflows were run inside `reference/`.
- All 15 clones have `git status --short` = clean and are completely excluded from main repository tracking and Git history via `.gitignore` (`reference/` and `/reference/`), with pinned SHAs documented in `docs/setup/reference-manifest.md`.
