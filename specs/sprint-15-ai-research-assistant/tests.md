# Test Strategy & Evaluation Plan (`tests.md`)

- **Frontend Unit & Component Integration (Vitest):** Zero synthetic controls, navigation labels, `Datasets & Labels` CSV/Excel audit states, `Model Results` confusion/regression/participant views, `AssistantScreen` streaming/Stop/Retry/stale-banner/EV-ref click/cloud-consent modal, `axe-core` checks.
- **Browser E2E & Visual/DPI (Playwright + Chromium + `axe-core`):** Responsive matrix `1024x768`, `1280x720`, `1440x900`, `1920x1080` at `100%`, `125%`, `150%`, `prefers-reduced-motion`, keyboard navigation & focus traps across all views including `AI Research Assistant` & `Datasets & Labels`.
- **Rust Workspace (`cargo test --workspace --locked`):** `SPRINT15_SQL` migrations (`003`), `dataset_label_imports`/`participant_targets`/`ai_sessions`/`ai_messages` CRUD & cascade integrity, path sandbox enforcement on exports.
- **Python Scientific, Modeling & AI (`pytest tests/`):**
  - Independent MNE vs SciPy/NumPy numerical PSD/band-power tolerance checks on `A1` & `POST KONTROL` EDF/BDF.
  - External CSV/Excel label alignment (matched, unmatched, duplicate, missing), `label_audit.csv` verification.
  - GroupKFold/LOSO leakage guard + train-only imputer/scaler, classification + regression metrics, `CleanEEGNet` early-stopping curves, ONNX `<= 1e-5` parity.
  - Mocked Ollama runtime scenarios + real live local Ollama (`127.0.0.1:11434`) 20-question Evidence-Grounding Evaluation (`QEEG`, `EDA`, `ML`, `missing`, `stale`, `cross-session isolation`, `prompt injection`).
