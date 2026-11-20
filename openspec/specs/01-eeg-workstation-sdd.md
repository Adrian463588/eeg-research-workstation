# OpenSpec / BMAD Master Contract: EEG Research Workstation

- **Target**: Windows 11 x64 Offline Desktop Application (`Tauri v2 + Rust + React/TS + Python Sidecar + ONNX Runtime + SQLite`)
- **Scope**: Gate 0 (Environment Audit) -> Gate 1 (Bootstrap & 15 References) -> Gate 2 (SDD Specs) -> Gate 3 (Controlled Implementation, blocked until spec & device approval)
- **Canonical Spec Kit Artifacts**:
  - [constitution.md](../../specs/constitution.md)
  - [requirements.md](../../specs/requirements.md)
  - [plan.md](../../specs/plan.md)
  - [tasks.md](../../specs/tasks.md)
  - [verification.md](../../specs/verification.md)

## BMAD Role Gates

1. **Analyst (`AGENTS.md` Gate 0/1)**: Environment audit (`docs/setup/toolchain-audit.md`), 15 reference repo integrity & license audit (`docs/setup/reference-manifest.md`, `docs/setup/reference-audit.md`), device/format unknowns log.
2. **Architect (`AGENTS.md` Gate 2)**: Modular monolith boundaries, IPC file/mmap protocol, SQLite schema, ONNX bundle contract, offline packaging & WebView2 strategy (`specs/plan.md`).
3. **Developer (`AGENTS.md` Gate 3 — Blocked Until Approval)**: Minimal-diff RED-GREEN-KEEP TDD execution of `specs/tasks.md` (`T001`–`T016`).
4. **QA / Safety Officer (`AGENTS.md` §6)**: Invariant enforcement (`INV-01`..`INV-08`), subject-grouped split leakage prevention, ONNX numerical parity (`<= 1e-5`), non-diagnostic framing, offline CPU verification.

## Primary BDD Gate Scenarios

- **Given** a clean Windows x64 developer host **When** Gate 1 bootstrap completes **Then** Rust MSVC, Tauri CLI v2, Node LTS, isolated Python `.venv` (MNE/SciPy/PyTorch/Braindecode/ONNX/skl2onnx/BrainFlow), Kiri container daemon, and all 15 `reference/` clones verify cleanly with pinned SHAs and versions.
- **Given** an unconfirmed EEG device/vendor export format **When** Gate 2 concludes **Then** Gate 3 product implementation remains paused until hardware/format assumptions (`Reference1.md` §12) are confirmed or explicitly scoped to offline standard formats (`EDF/BDF/FIF/BrainVision/EEGLAB`).
