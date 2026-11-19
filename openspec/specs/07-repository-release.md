# OpenSpec / BMAD Release Contract: Private GitHub Repository & Git Hygiene

- **Parent Spec**: [06-backend-modals-e2e.md](./06-backend-modals-e2e.md)
- **Authoritative Guidelines**: `AGENTS.md` §3, `DESIGNLAYOUTING/PRD(6).md`, `specs/constitution.md`

## Checklist & Invariants

1. **Private Visibility**: Repository created under `Adrian463588/eeg-research-workstation` with `private` visibility (`--private`).
2. **Git Hygiene (`AGENTS.md` §3)**:
   - `/reference/*` clones remain untracked (only `reference/MANIFEST.md` committed).
   - Sensitive `/data/`, `/database/`, raw `.edf`/`.fif`/`.parquet`/`.sqlite*`, model binaries (`.onnx`, `.pt`, `.pkl`), `.venv/`, `node_modules/`, `target/`, `dist/`, and `*.tsbuildinfo` remain excluded via `.gitignore`.
3. **Metadata & Documentation**:
   - Concise technical `README.md` matching verified codebase paths, test suites, architecture boundaries, and non-diagnostic research scope.
   - Repository description and lowercase domain topics applied cleanly via GitHub CLI (`gh`).
