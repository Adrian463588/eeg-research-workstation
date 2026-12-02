# Implementation Plan: Sprint 15 — EEG AI Research Assistant & Competition Readiness

**Branch**: `codex/sprint-15-ai-research-assistant` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

## 1. Technical Context & Stack Boundaries

- **Frontend:** React 19, TypeScript 5.8, Tailwind CSS v4 (`design/tokens.json`, `Inter` + `Cascadia Mono`), Vitest 4, Playwright 1.65 + `axe-core` 4.14.1.
- **Desktop Host / Core:** Rust 2024 + Tauri v2.12, `eeg_workstation_core` with SQLite (`rusqlite` bundled), offline `--locked` workspace (`Cargo.lock`).
- **Scientific & AI Worker (`python/eeg_worker`):** Python 3.12.13 (`pydantic`, `mne`, `scipy`, `numpy`, `pandas`, `pyarrow`, `scikit-learn`, `torch`, `braindecode`, `onnx`, `onnxruntime`, `skl2onnx`, `openpyxl`, `matplotlib`). Zero new third-party dependencies needed: HTTP client uses Python stdlib `http.client` / `urllib.request` + `ssl`; Windows API key encryption uses Win32 DPAPI (`crypt32.dll` `CryptProtectData` / `CryptUnprotectData` via `ctypes`) storing encrypted bytes under `%LOCALAPPDATA%\EEGResearchWorkstation\credentials.dpapi` (overrideable cleanly in tests).
- **Webview Security (`tauri.conf.json`):** Keep CSP `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'` so browser JS never holds API keys or opens external sockets directly. Adjust `"minWidth": 1024, "minHeight": 680`.

## 2. Database & IPC Architecture

### SQLite Schema (`crates/core/src/storage.rs` — `SPRINT15_SQL`)
- `dataset_label_imports`: tracks CSV/Excel source path, `source_sha256`, `target_column`, `task_type`, `matched_count`, `unmatched_count`, `duplicate_count`, `audit_json`, `imported_at`.
- `participant_targets`: (`recording_id`, `target_name`) unique composite; `participant_id`, `session_id`, `task_type`, `raw_value`, `numeric_value`, `class_label`, `condition_name`, `label_source`, `threshold_rule`, `updated_at`. Syncs backward-compatibly with `subject_labels` for PSS stress targets.
- `ai_sessions`: `id`, `title`, `scope_key`, `workspace_path`, `recording_id`, `participant_id`, `session_id`, `analysis_revision`, `model_name`, `execution_mode`, `created_at`, `updated_at`.
- `ai_messages`: `id`, `session_id` (FK cascade), `role`, `status`, `raw_prompt`, `response_markdown`, `structured_json`, `evidence_packet_sha256`, `scope_key`, `model_name`, `execution_mode`, `created_at`.

### Production Isolation (`apps/desktop/src-tauri/src/lib.rs`)
- Gate or remove `generate_sample_file`, `create_and_import_sample`, `start_synthetic_study_job` from Tauri `generate_handler![]` in production builds (`#[cfg(test)]` only) while keeping internal Python test utilities isolated from production UI.

### Module Decomposition (Single-Responsibility Files)
1. **Python (`python/eeg_worker/`):**
   - `labels_import.py`: CSV/Excel parsing, flexible target mapping, mismatch/duplicate/missing validator, `label_audit.csv` writer.
   - `dataset.py` / `trainer.py` / `onnx_export.py` / `infer.py`: unified batch+single snapshot builder, `SimpleImputer` inside fold `Pipeline`, classification + regression (`Ridge`, `SVR`, `RandomForestRegressor`), `CleanEEGNet` internal validation & early stopping, epoch + participant metrics (`accuracy`, `balanced_accuracy`, `precision`, `recall`, `f1`, `roc_auc`, `brier_score`, `ece`, `confusion_matrix`, `mae`, `rmse`, `r2`), real model export bundles.
   - `ollama_service.py`: `/api/version`, `/api/tags`, `/api/ps`, `/api/show`, local vs `:cloud` classification, RTX 2060 VRAM hardware hints, `ollama serve`, verified installer fetch (`https://ollama.com/download/windows` + Authenticode check), `/api/pull` streaming, DPAPI credential storage (`secrets.py`), `/api/chat` streaming (`token`, `done`, `error`).
   - `evidence_adapter.py`: deterministic `EvidencePacket` builder from verified QEEG/EDA/Stats/Features/ML artifacts + immutable `EV-*` reference table + `analysis_revision` SHA-256 + de-identified cloud preview + untrusted-note sanitizer + `validate_ai_response` (ID resolution, numeric tolerance audit, scope check, non-diagnostic guard, 1-retry prompt/repair).
2. **Rust (`apps/desktop/src-tauri/src/`):**
   - `ai.rs` module registered cleanly in `lib.rs`: `ollama_inspect_runtime`, `ollama_start_service`, `ollama_install_official`, `ollama_pull_model_job`, `ollama_save_cloud_key`, `ollama_clear_cloud_key`, `ollama_cloud_status`, `ai_build_evidence_context`, `ai_preview_cloud_payload`, `ai_start_chat_job` (streaming tokens + cancel via `JobManager`), `ai_list_sessions`, `ai_load_session`, `ai_delete_session`, `ai_export_conversation`.
   - `import_participant_labels`, `list_participant_targets` IPC commands + extended `list_subjects` / `build_dataset_snapshot`.
3. **Frontend (`apps/desktop/src/`):**
   - `fixtures.ts` & `App.tsx`: clean sidebar labels, `AI Research Assistant` route (`assistant`), `Help & Manual` bottom item, removal of `Tauri IPC Connected` pill & jargon.
   - `FeatureDatasetScreens.tsx`: `Datasets & Labels` redesign (no synthetic demo button/dropdown, batch+single unified table, CSV/Excel label upload modal & audit summary, flexible target type, `Interpret` or `Train` handoff).
   - `ModelsResultsSettingsScreens.tsx`: `Model Training` (prerequisites card, regression/classification, real training curve chart) + `Model Results` (participant vs epoch metrics grid, dynamic `C x C` confusion matrix, regression residuals/metrics, ONNX parity, JSON/CSV report export, `Interpret results` CTA) + `Settings` (Ollama runtime status, Cloud opt-in toggle & DPAPI key entry).
   - `AssistantScreen.tsx`: compact FigCraft-aligned black/crimson chat workspace (`Select model` + `Local`/`Cloud` badge, `Research context` card with scope/revision/stale indicator, 4 clean prompt starters when empty, streaming response with `Findings / Evidence references / Limitations / Suggested follow-up`, clickable `EV-*` badges navigating back to QEEG/EDA/ML views, Stop, Retry, New chat, Export, Session History drawer with Delete).
   - Contextual `Interpret results` actions on `QeegScreen`, `StatisticsEdaScreen`, `FeatureExplorerScreen`, `ModelsResultsScreen`.

## 3. Constitution & Gate Check

- **KISS / YAGNI / DRY:** Zero vector DBs, LangChain, external web servers, or new Cargo crates.
- **Target Boundary:** Builds strictly inside `D:\SEMESTER13\EEGPROJECT\target\` (`target/31_<date>_v0.9.0_sprint15/`).
- **Evidence First:** Every AI claim, scientific metric, and test result observed after final edits.
