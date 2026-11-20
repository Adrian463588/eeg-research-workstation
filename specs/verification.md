# Verification Plan & Traceability Matrix — EEG Research Workstation

> Status: Gate 2 Verification Specification (Spec Kit + BMAD QA / Safety Gate).
> Rule: Every requirement (`FR-*`, `NFR-*`, `INV-*`) maps to an executable test and objective evidence. No gate passes on assumptions.

## 1. Mandatory Gate Criteria

| Gate | Scope | Pass Criteria | Current Status |
| --- | --- | --- | --- |
| **Gate 0** | Inventory & Risks | `Reference1.md`, `Reference_Github.md`, `AGENTS.md` read/reconciled; system audit logged in `docs/setup/toolchain-audit.md`; hardware/format unknowns explicitly documented. | Complete (documented in `docs/setup/`) |
| **Gate 1** | Bootstrap & References | Required non-admin tools updated/installed & verified; isolated `.venv` smoke tests pass (MNE, SciPy, PyTorch, Braindecode, BrainFlow, ONNX/ORT, skl2onnx); Kiri daemon verified; all 15 repos cloned into `reference/` and audited in `docs/setup/reference-manifest.md` & `docs/setup/reference-audit.md`. | **PASS** (tracked in `docs/setup/bootstrap-report.md`) |
| **Gate 2** | SDD Specifications | `constitution.md`, `requirements.md`, `plan.md`, `tasks.md`, `verification.md`, `design.md`, and FigCraft Gate `G1` complete and approved. | **PASS** |
| **Gate 3** | Controlled Implementation | Approved product tasks (`T001`–`T016`) executed via RED-GREEN-KEEP TDD; Python (`19` tests incl. P2 synthetic board), Rust core (`5` tests), React UI (`11` tests), and `cargo tauri build --bundles nsis` (`2.62 MiB` setup `.exe` + release `.exe`) verified; clean-machine offline VM installer smoke test pending target VM pass (`T015` / `PRD NFR-008`). | **PASS (`T001`–`T016` code/build) / PENDING (Clean VM QA)** |

---

## 2. Requirement -> Test -> Evidence Traceability Matrix

| Req / Inv ID | Verification Method | Test Target / Command | Pass Threshold / Assertion |
| --- | --- | --- | --- |
| **INV-01** | Checksum Integrity Test | `pytest tests/test_immutability.py` | `sha256(raw_file_before) == sha256(raw_file_after)` across import, viewer, preprocess, feature runs. |
| **INV-02** | Schema & Tensor Metadata Test | `pytest tests/test_tensor_metadata.py` | Derived FIF/Parquet contains `channel_names`, `units="µV"`, `sfreq>0`, `time_interval`, `source_recording_id`. |
| **INV-03** | IPC Payload & Path Guard | `cargo test ipc_contract` | Rust<->Python IPC messages carry file paths/metadata only (`< 64 KB` control payload); path traversal rejected. |
| **INV-04** | Adversarial Subject-Leakage Test | `pytest tests/test_subject_split.py` | Overlapping windows from same `participant_id` / `session_id` have `0` overlap across train/val/test/LOSO folds. |
| **INV-05** | ONNX Bundle Completeness Test | `pytest tests/test_onnx_manifest.py` | Bundle includes `.onnx` + JSON with `channel_order`, `sfreq`, `epoch_samples`, `filters`, `reref`, `scaler`, `labels`, `qc_thresholds`, `abstain_rule`, `pipeline_version`. |
| **INV-06** | Numerical Parity Test | `pytest tests/test_onnx_parity.py` & `cargo test onnx_parity` | `max(abs(py_logits - ort_logits)) <= 1e-5` on deterministic float32 test batch; probability ordering identical. |
| **INV-07** | UI & Report Disclaimer Audit | Playwright/Vitest + PDF text assert | Non-diagnostic research disclaimer visible on inference views and present in exported PDF/CSV metadata. |
| **INV-08** | Offline CPU-Only Smoke Test | `pytest -m cpu_only` (network off, `CUDA_VISIBLE_DEVICES=""`) | Import, preprocessing, classical ML + EEGNet smoke training, ONNX export, and inference succeed on CPU offline. |
| **FR-01** | EDF/FIF/BrainVision/EEGLAB Import | `pytest tests/test_import.py` | Standard formats parse channels/sfreq/events; CSV missing `sfreq` or unit fails cleanly with zero partial DB rows. |
| **FR-02** | Viewer Windowing & Decimation | `cargo test viewer_buffer` + Vitest | Pan/zoom transfers `< 1 MB` per request; bad channels visibly flagged; PSD matches Welch reference. |
| **FR-03** | Preprocessing & QC Pipeline | `pytest tests/test_preprocess.py` | Band-pass, notch, re-reference, epoching deterministic; flatline/NaN channels flagged and quarantined by QC. |
| **FR-04** | Feature Extraction & Missing Pairs | `pytest tests/test_features.py` | Spectral/statistical/Hjorth/entropy features finite; missing frontal pairs emit `unavailable_channel_pair` cleanly. |
| **FR-05** | Labeling & Dataset Versioning | `pytest tests/test_dataset_builder.py` | Labels preserve `label_source`, protocol stage, and dataset manifest SHA-256. |
| **FR-06** | Classical ML & EEGNet Evaluation | `pytest tests/test_training.py` | Reports `macro_f1`, `balanced_accuracy`, per-class sensitivity/specificity, confusion matrix under LOSO/subject split. |
| **FR-07** | ONNX Inference & Abstain Rule | `cargo test inference_abstain` | High-artifact or channel-mismatched inputs return `ABSTAIN` with explicit QC reason instead of class prediction. |
| **FR-08** | Report Generation | `pytest tests/test_reports.py` | Exports valid PDF, CSV, Parquet with manifest hashes and audit log row in SQLite. |
| **FR-09** | Windows Offline Installer Smoke | Clean VM / offline sandbox test | `.exe` installs without internet, launches Tauri UI, verifies bundled sidecar + WebView2 availability. |
| **FR-10** | P2 Live Acquisition (Deferred) | `pytest -m hardware_p2` | Deferred until target EEG device and SDK are confirmed. |

---

## 3. Bootstrap Smoke Verification Suite (Gate 1)

Run inside `python/eeg_worker/.venv` before declaring Gate 1 passed:
1. **Package Import Check**: `mne`, `edfio`, `numpy`, `scipy`, `pandas`, `pyarrow`, `sklearn`, `torch`, `braindecode`, `onnx`, `onnxruntime`, `skl2onnx`, `brainflow`, `eegprep`.
2. **Synthetic EEG Roundtrip Check**: Create 8-channel 256 Hz `mne.io.RawArray`, apply 1–40 Hz bandpass + 50 Hz notch + average reference, save/reload `.fif` and `.edf`, verify shape, channel names, and `µV`/SI scaling integrity.
3. **CPU ONNX Export & Parity Check**: Instantiate compact EEGNet-style `torch.nn.Module` `(1, 8, 512)`, export with `torch.onnx.export(..., dynamo=True, opset_version=18)`, execute in `onnxruntime.InferenceSession(..., providers=['CPUExecutionProvider'])`, assert `max_abs_diff <= 1e-5`.
4. **Classical ML -> `skl2onnx` Parity Check**: Fit `StandardScaler + LogisticRegression` / `SVC(probability=True)` on synthetic `[N, F]` features, convert with `skl2onnx`, verify ONNX Runtime CPU parity `max_abs_diff <= 1e-5`.
