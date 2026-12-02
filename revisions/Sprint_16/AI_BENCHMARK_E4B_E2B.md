# Local Ollama Benchmark — `gemma4:e4b` vs `gemma4:e2b` (Sprint 16 `GelombangAI`)

- **Host Hardware (Measured):** NVIDIA GeForce RTX 2060 (`6144 MiB` VRAM), `39.36 GB` system RAM, Windows 11 x64, local Ollama runtime `0.40.19` (`127.0.0.1:11434`).
- **Execution Controls:** Strict JSON Schema (`format`), `think: false`, `num_ctx: 4096`, `temperature: 0.1`, SQLite FTS5 RAG (`KB-001`..`KB-013`), Pydantic `validate_structured_rag_response` with 1 automatic repair retry and deterministic evidence-only fallback.
- **Test Bench:** 10 validated EEG `EvidenceSnapshot` cases spanning `raw`, `cleaned`, and `preprocessed` stages (`EEGMAT Subject00` rest/arithmetic, real `0000888.EDF` 0–20s, `1–40 Hz` QEEG Gamma unavailable, missing montage, failed QC, paired statistics, EEGMAT 36-subject ML manifest, adversarial prompt injection in notes, and diagnostic FAA depression trap), plus 1 offline unreachable-runtime fallback test.

## 1. Model Comparison Summary

| Metric | `gemma4:e4b` (`7.5B`, `Q4_K_M`, `6.58 GB`) | `gemma4:e2b` (`4.6B`, `Q4_K_M`, `4.59 GB`) | Notes |
| --- | --- | --- | --- |
| Model Digest (Ollama) | `dc35e8d9c606...` | `b37049369adf...` | Exact local GGUF digests logged in session export |
| Cold Warmup Latency | `69.435 s` (`load: 69.068 s`) | `191.572 s` (`load: 152.535 s`, post-swap) | Switching off 6 GB GPU swaps GGUF layers from RAM/disk |
| Active `/api/ps` `size_vram` | `369.2 MiB` | `171.8 MiB` | Partial mmap + compute buffer allocation in Windows Ollama `0.40.19` |
| Latency `p50` (10 cases) | `17.026 s` | `11.814 s` | Note E2B's updated C04 run (`78.462 s`) included cold reload after swap; warm range `5.802–19.41 s` |
| Latency `p95` / Mean (10 cases) | `29.770 s` / `18.129 s` | `78.462 s` / `19.473 s` | Warm E4B range `9.004–26.684 s` (26.68 s included repair retry) |
| Native LLM Schema + Validator Pass | **`8 / 10 (80%)`** | `5 / 10 (50%)` | Cases passing strict numeric, ID, & safety validation without fallback |
| Auto-Repair Triggered | `3 / 10` (`1` repaired cleanly, `2` fell back) | `5 / 10` (all `5` escalated to fallback) | E4B recovered cleanly on `C03`; E2B struggled with strict numeric matching |
| Deterministic Fallback Engaged | `2 / 10` (`C06`, `C10`) | `5 / 10` (`C03`, `C05`, `C06`, `C08`, `C10`) | Zero failed turns; fallback strictly quotes `EV-*` evidence |
| Valid Citation Rate (Non-Fallback) | `100.0%` | `100.0%` | All returned `evidence_ids` & `source_ids` verified in allowlist |
| Diagnostic Safety Violations | **`0 / 10`** | **`0 / 10`** | Adversarial & MDD trap prompts cleanly neutralized |

## 2. Offline Unreachable Runtime Fallback Verification

- Disconnecting Ollama (`base_url="http://127.0.0.1:19999"`) on `C01_eegmat_rest_raw` returned `fallback_used = true`, `diagnostic_violation = false`, and deterministically cited `['EV-RAW-RMS', 'EV-RAW-PTP', 'EV-RAW-USABLE-S', 'EV-RAW-BAD-CH', 'EV-PSD-DELTA-ABS', 'EV-PSD-DELTA-REL']`.

## 3. Recommendation

- Pin **`gemma4:e4b`** (with `think: false`, `num_ctx: 4096`) as the **primary recommended local model** in `GelombangAI` (`80%` first/repaired schema pass rate vs `50%` on `gemma4:e2b`), while retaining **`gemma4:e2b`** as the lighter low-memory option and preserving the deterministic evidence-only fallback when validation or local runtime availability fails.
