# Change Proposal: Sprint 16 — GelombangAI Evidence-Based EEG Interpretation & RAG (`eeg-evidence-rag`)

- **Tagline:** *Ask your EEG data. See the evidence.*
- **Scope Guard:** Research-only offline assistance grounded strictly in MNE/SciPy numerical outputs, local SQLite FTS5/BM25 knowledge cards, and local Ollama structured inference (`gemma4:e4b` / `gemma4:e2b`); zero clinical diagnosis or cloud upload by default.
- **Canonical Spec:** `openspec/changes/eeg-evidence-rag/spec.md` (linked via `openspec/specs/15-sprint-16-eeg-evidence-rag.md` & `specs/sprint-16-eeg-evidence-rag/verification.md`).
- **Authorized Assets:**
  - Seed Knowledge Bank: `knowledge/eeg/EEG_KNOWLEDGE_BANK.json` (13 cards, 8 primary sources, 10 datasets)
  - Evidence Schema: `schemas/EEG_EVIDENCE.schema.json`
  - Pilot Dataset (P0): `EEGMAT` (`PhysioNet 1.0.0`, ODC-By v1.0, 36 subjects, `datasets/local/eegmat/` gitignored)
