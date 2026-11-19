# OpenSpec / BMAD Extension: Frontend Alignment, T015 Windows Packaging & T016 P2 Adapter

- **Parent Spec**: [04-gate3-implementation.md](./04-gate3-implementation.md)
- **Authoritative Specs**: `AGENTS.md`, `DESIGNLAYOUTING/PRD(6).md`, `design.md`, `specs/tasks.md` (`T006`, `T015`, `T016`), `specs/verification.md`
- **Methodology**: Spec Kit + BMAD (`Architect`, `Analyst`, `Developer`, `QA / Safety`) via `RED -> GREEN -> KEEP` TDD.

## Scope & Acceptance Additions

1. **Frontend Alignment Audit (`T006` / `PRD(6).md` / `design.md`)**:
   - Importing from an empty workspace on `01 Import` populates full `ChannelState[]` and `EventMarkerItem[]` immediately so `02 Overview` and `03 Signal Explorer` render active traces cleanly.
   - `01 Import` exposes tabular row preview (`Preview First 50 Rows`) + auto-map helper + Tauri IPC binding.
   - `04 Preprocessing` enforces `PRD FR-012` channel adequacy guard (warns visibly when `< 3` good channels remain for FastICA / CAR).
   - `05 Feature Explorer` implements functional tab switching including `Parquet Schema` (`subject_id`, `session_id`, `epoch_id`, `t_start_s`, `t_end_s`, `channel`, `pipeline_hash`).
   - `07 Models` renders Training Loss / Validation F1 SVG curves and supports both Track A (`scikit-learn`) & Track B (`EEGNet-v4`).
   - `08 Results` displays `pipeline_manifest.json` contract details, ONNX parity verification, `ABSTAIN` guard, and `INV-07` non-diagnostic banner.
2. **`T016` — P2 Live Acquisition Adapter Interface (`FR-10` / `FR-017`)**:
   - Implement optional clean-room adapter interface behind explicit `enable_p2` flag (`python/eeg_worker/acquisition_p2.py` + `crates/core/src/acquisition.rs`).
   - Default remains strictly disabled/deferred (`P2AdapterDisabledError` / `HardwareUnconfirmed`) until real target EEG hardware/SDK is confirmed (`AGENTS.md`), while `@pytest.mark.hardware_p2` proves `BrainFlow SyntheticBoard` timestamp monotonicity & unit conversion.
3. **`T015` — Windows x64 Offline Packaging & Release `.exe` Verification (`FR-09`, `NFR-01`)**:
   - Upgrade sidecar root discovery in Rust (`EEG_WORKSPACE_ROOT`, packaged `resources/python/`, and ancestor directory resolution from `current_exe()`) so release `.exe` resolves Python `.venv`, SQLite, and workspace paths cleanly regardless of CWD.
   - Produce Windows release binary / installer via `cargo tauri build` and document WebView2 + Python sidecar bundling in `docs/setup/packaging-offline.md` + `scripts/package-windows.ps1`.
