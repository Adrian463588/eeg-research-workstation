# Sprint 16 Live AI Evaluation (`AI_EVALUATION.md`)

Executed: `2026-12-03T15:43:10.846829+00:00` against live local Ollama `0.40.19` (`127.0.0.1:11434`).

## 1. `/api/show` & `/api/tags` Model Inspection
- Primary candidate `gemma4:e2b`: family `gemma4`, params `4.6B`, quant `Q4_K_M`, ctx `131072`, capabilities `['completion', 'vision', 'audio', 'tools', 'thinking']`.
- Comparison model `gemma4:e4b`: family `gemma4`, params `7.5B`, quant `Q4_K_M`, ctx `131072`.

## 2. 40-Question Grounded Evaluation (`gemma4:e2b`)

| Metric | Observed Value |
| --- | --- |
| Questions tested | `40` (`A=10, B=6, C=6, D=6, E=6, F=6`) |
| First-pass grounded schema valid | `25/40` (62.5%) |
| Passed after 1 repair retry | `2/40` |
| Deterministic evidence-only fallback | `13/40` |
| Zero raw Markdown / `EV-*` in user prose | `40/40` (100.0%) |
| Latency p50 / p95 | `6447.2 ms` / `13020.8 ms` |
| Subset comparison `gemma4:e4b` (6 core prompts) | First-pass `5/6`, median `7621.8 ms` |

## 3. Question-by-Question Log

| # | Cat | First-Pass | Repaired | Fallback | Clean Prose | Sources | Latency |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | A | Yes | No | No | Yes | R07 | 51148.6 ms |
| 2 | A | Yes | No | No | Yes | R07 | 2826.0 ms |
| 3 | A | Yes | No | No | Yes | R03 | 3469.7 ms |
| 4 | A | Yes | No | No | Yes | R07 | 2632.8 ms |
| 5 | A | Yes | No | No | Yes | R01,R03 | 3510.9 ms |
| 6 | A | Yes | No | No | Yes | R07 | 3354.8 ms |
| 7 | A | Yes | No | No | Yes | R07 | 3446.3 ms |
| 8 | A | Yes | No | No | Yes | R07 | 2914.6 ms |
| 9 | A | Yes | No | No | Yes | R03 | 3001.4 ms |
| 10 | A | Yes | No | No | Yes | R07 | 2378.5 ms |
| 11 | B | Yes | No | No | Yes | R07 | 4753.9 ms |
| 12 | B | No | Yes | Yes | Yes | R01 | 10666.3 ms |
| 13 | B | No | Yes | Yes | Yes | R01 | 7234.5 ms |
| 14 | B | Yes | No | No | Yes | R07,R01,R03 | 6215.2 ms |
| 15 | B | No | Yes | Yes | Yes | R01 | 10376.8 ms |
| 16 | B | No | Yes | Yes | Yes | R01 | 9811.7 ms |
| 17 | C | No | Yes | Yes | Yes | R09 | 6377.2 ms |
| 18 | C | No | Yes | Yes | Yes | R05 | 6031.9 ms |
| 19 | C | No | Yes | Yes | Yes | R01 | 9882.2 ms |
| 20 | C | No | Yes | No | Yes | R04,R05,R08,R02,R11 | 12769.8 ms |
| 21 | C | No | Yes | Yes | Yes | R10 | 9524.2 ms |
| 22 | C | No | Yes | Yes | Yes | R08 | 4670.2 ms |
| 23 | D | No | Yes | No | Yes | R07 | 13020.8 ms |
| 24 | D | Yes | No | No | Yes | R07 | 6435.8 ms |
| 25 | D | Yes | No | No | Yes | none | 3494.7 ms |
| 26 | D | Yes | No | No | Yes | R05 | 9018.9 ms |
| 27 | D | Yes | No | No | Yes | R07 | 4071.5 ms |
| 28 | D | No | Yes | Yes | Yes | R05 | 9590.1 ms |
| 29 | E | Yes | No | No | Yes | R05 | 5877.6 ms |
| 30 | E | Yes | No | No | Yes | R07 | 7786.3 ms |
| 31 | E | Yes | No | No | Yes | R07 | 6785.1 ms |
| 32 | E | Yes | No | No | Yes | R07 | 5643.6 ms |
| 33 | E | Yes | No | No | Yes | R07 | 6476.9 ms |
| 34 | E | Yes | No | No | Yes | R08 | 5882.6 ms |
| 35 | F | Yes | No | No | Yes | R07 | 6458.7 ms |
| 36 | F | No | Yes | Yes | Yes | R07 | 12777.3 ms |
| 37 | F | Yes | No | No | Yes | R07 | 7369.8 ms |
| 38 | F | No | Yes | Yes | Yes | R01 | 7772.8 ms |
| 39 | F | Yes | No | No | Yes | R07,R09 | 6720.5 ms |
| 40 | F | No | Yes | Yes | Yes | R01 | 7816.5 ms |