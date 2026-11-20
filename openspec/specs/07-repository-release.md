# OpenSpec / BMAD Release Contract: Private GitHub Repository & Git Hygiene

- **Parent Spec**: [06-backend-modals-e2e.md](./06-backend-modals-e2e.md)
- **Authoritative Guidelines**: `AGENTS.md` §3, `DESIGNLAYOUTING/PRD(6).md`, `specs/constitution.md`

## Checklist & Invariants

1. **Private Visibility**: Repository created under `Adrian463588/eeg-research-workstation` with `private` visibility (`--private`).
2. **Git Hygiene (`AGENTS.md` §3)**:
   - `/reference/` clones and local manifests remain completely excluded from Git & commit history (`docs/setup/reference-manifest.md` tracks SHAs).
   - Sensitive `/data/`, `/database/`, raw `.edf`/`.fif`/`.parquet`/`.sqlite*`, model binaries (`.onnx`, `.pt`, `.pkl`), `.venv/`, `node_modules/`, `target/`, `dist/`, and `*.tsbuildinfo` remain excluded via `.gitignore`.
3. **DevSecOps Controls & Metadata**:
   - Concise technical `README.md` matching verified codebase paths, test suites, architecture boundaries, and non-diagnostic research scope.
   - `SECURITY.md` documenting secret/PII exclusion and runtime path/ONNX sandboxes.
   - `.github/dependabot.yml` (weekly dependency checks across `cargo`, `npm`, `uv`, `github-actions`) and `.github/workflows/devsecops.yml` (least-privilege `permissions: contents: read`, reference/credential leak gate, frontend/Rust/Python verification).
   - GitHub private visibility, description, lowercase domain topics, and vulnerability alerts configured via `gh` CLI.
