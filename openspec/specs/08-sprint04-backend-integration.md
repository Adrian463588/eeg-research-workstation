# OpenSpec 08 — Sprint 04 Backend Integration & Anti-Dummy Hardening

- **Source Contract**: `PRD_SPRINT_04_BACKEND_INTEGRATION.md`, `AGENTS.md`, `specs/sprint04/spec.md`.
- **Feature Audit**: `docs/sprint04/feature-audit.md`.
- **Architecture Summary**:
  - Replaces synchronous blocking `#[tauri::command] fn` handlers and `.output()` pipes with non-blocking async Rust background workers (`crates/core/src/jobs.rs`, `sidecar.rs`), concurrent stdout/stderr reader threads, real OS PID cancellation, watchdog timeouts, and `CREATE_NO_WINDOW` Windows execution.
  - Enforces lazy scientific imports in `python/eeg_worker/cli.py`, real MNE preprocessing step controls & ICA suitability gates, real before/after envelopes & Welch PSD computation, analytical feature extraction, SQLite 12-table full read/write hydration, and honest UI states (removing all mock preloads, sine-wave SVG generators, `68%`/`62%` hardcoded progress bars, and fabricated ML/ONNX numbers).
