# Security Policy — EEG Research Workstation

## Security & Data Privacy Scope

This workstation enforces strict offline-first isolation and research data protection (`specs/constitution.md`, `AGENTS.md`):

- **Zero Credential Storage in Git**: Never commit `.env`, API tokens, personal access tokens (`gho_*`, `ghp_*`), signing keys (`.pem`, `.pfx`, `.p12`, `.key`), or certificates.
- **No Participant Data in Git**: Raw/processed EEG files (`.edf`, `.bdf`, `.fif`, `.vhdr`, `.set`, `.parquet`), participant pseudonyms, SQLite databases (`/database/`), and model artifacts (`/models/`, `*.onnx`, `*.pt`, `*.pkl`) are excluded via `.gitignore`.
- **No Reference Code Contamination**: Everything under `/reference/` (upstream repositories and local manifests) remains completely excluded via `.gitignore`, blocked by `.githooks/pre-commit`, and rejected in Git history (`docs/setup/reference-manifest.md` holds the tracked SHAs). Never add nested repositories as submodules.
- **Runtime Sandboxing**:
  - `crates/core/src/storage.rs` canonicalizes workspace paths and blocks `..`, UNC network paths, and absolute drive escapes.
  - `crates/core/src/sidecar.rs` enforces `< 64 KB` JSON control payloads and invokes Python sidecar binaries directly without shell interpolation.
  - `crates/core/src/inference.rs` and `python/eeg_worker/infer.py` enforce `max_abs_diff <= 1e-5` ONNX parity and emit `ABSTAIN` on signal QC failure or channel-order mismatch.

## Reporting a Vulnerability

Because this repository is **private**, report security concerns or accidental data exposure directly to the repository owner via GitHub Security Advisories or private issue before distributing any release artifact.
