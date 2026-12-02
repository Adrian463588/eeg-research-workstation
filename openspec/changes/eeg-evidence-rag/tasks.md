# Sprint 16 Tasks (`openspec/changes/eeg-evidence-rag/tasks.md`)

1. `S16-T1` [Audit & Assets] Harden `.gitignore` & `check-git-hygiene.sh`, acquire authorized EEGMAT v1.0.0 (`datasets/local/eegmat/` + `datasets/manifests/`), pull `gemma4:e2b`, install `tauri-driver` + `msedgedriver`.
2. `S16-T2` [Schema & Snapshots] Implement `schemas/EEG_EVIDENCE.schema.json` validation + `resolve_evidence_snapshot` (`raw`/`cleaned`/`preprocessed`) + `< 64 KB` `data/evidence/` file persistence (`TDD` in `tests/test_sprint16_evidence_rag.py`).
3. `S16-T3` [Knowledge Bank & Local RAG] Validate `knowledge/eeg/EEG_KNOWLEDGE_BANK.json`, implement SQLite FTS5/BM25 retriever with metadata filtering & contradiction surfacing, and run `>= 30`-query retrieval benchmark (`recall@5`).
4. `S16-T4` [Ollama Structured RAG & Deterministic Fallback] Upgrade `ollama_service.py` + `ai_assistant.py` for structured JSON Schema responses, `think=false` Gemma 4 optimization, digest pinning, numeric/citation/diagnostic firewall, 1-retry + deterministic fallback, and benchmark `gemma4:e4b` vs `gemma4:e2b`.
5. `S16-T5` [EEGMAT Classifier Pilot] Implement `eegmat_pilot.py` with participant-grouped evaluation (`LogReg` vs `DummyClassifier`), bootstrap CIs, ONNX parity, applicability gating, and model card.
6. `S16-T6` [FigCraft & UI Implementation] Update FigCraft design & exports; upgrade `AssistantScreen.tsx` (`Ask your EEG`), add `Interpret results` on `Signal Explorer` (`raw`) & `Preprocessing` (`cleaned`), plus Evidence Table, References Drawer, and Export.
7. `S16-T7` [E2E, Security, WebDriver & Competition Docs] Run `ruff`, full `pytest`, `cargo test`, `vitest`, `playwright` + `axe-core`, live Windows `tauri-driver` WebDriver E2E, package build, and author `revisions/Sprint_16/` deliverables.
