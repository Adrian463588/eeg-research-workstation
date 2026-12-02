# Retrieval Benchmark Evaluation — Sprint 16 (`SQLite FTS5 + BM25 + Stage Filtering`)

- **Engine:** `python/eeg_worker/knowledge_rag.py` (`SQLite FTS5` `porter unicode61` tokenizer + bilingual EN/ID synonym expansion + metadata filters on `stage`, `feature_keys`, `qc_status` + contradictory-evidence surfacing for FAA & classifier evaluation)
- **Benchmark Suite:** `tests/test_sprint16_retrieval_benchmark.py::evaluate_retrieval_recall_at_5` (`30` curated queries: `13` English in-scope, `13` Indonesian in-scope, `2` edge/comparison queries, `2` out-of-domain negative cardiac/orthopedic controls)
- **Aggregate Metrics:**
  - **`recall@5` (in-scope, $n = 28$):** **`1.0000` (`28 / 28`)** (Acceptance gate: `>= 0.85`)
  - **Negative Control Rejection Rate ($n = 2$):** **`1.0000` (`2 / 2`)** (`sufficient_relevance = false`, `0` spurious cards returned)
  - **Contradictory / Cautionary Co-Retrieval Verified:** `KB-009` + `KB-010` co-surfaced on asymmetry/MDD queries; `KB-012` + `KB-013` co-surfaced on classifier/leakage queries.

## Per-Query Evaluation Matrix (`30 / 30` Passed)

| # | Stage / QC | Query Summary | Expected | Top-K Retrieved | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `raw` / `limited` | Inspect raw EEG amplitude, unit, and sampling rate requirements | `KB-001` | `KB-001, KB-002, KB-011, KB-007, KB-010` | `PASS` |
| 2 | `raw` / `limited` | Check blink and muscle artifact effects on EEG signal quality | `KB-002` | `KB-002, KB-001, KB-011, KB-007, KB-008` | `PASS` |
| 3 | `preprocessed` / `pass` | How does power spectral density depend on window length and units | `KB-003` | `KB-004, KB-003, KB-005, KB-002, KB-009` | `PASS` |
| 4 | `preprocessed` / `pass` | Explain absolute band power integration across Delta Theta Alpha Beta Gamma | `KB-004` | `KB-004, KB-005, KB-009, KB-003` | `PASS` |
| 5 | `preprocessed` / `pass` | What denominator governs relative spectral power comparisons | `KB-005` | `KB-005, KB-004, KB-003, KB-008, KB-002` | `PASS` |
| 6 | `preprocessed` / `pass` | Can scalp topomap interpolation be interpreted as cortical lesion localization | `KB-006` | `KB-006, KB-011, KB-001` | `PASS` |
| 7 | `raw` / `limited` | Should bipolar montage channels be mapped to single scalp coordinates without review | `KB-007` | `KB-007, KB-006, KB-002, KB-001, KB-005` | `PASS` |
| 8 | `preprocessed` / `pass` | Prerequisites for comparing rest vs mental arithmetic sessions | `KB-008` | `KB-008, KB-005` | `PASS` |
| 9 | `preprocessed` / `pass` | Frontal alpha asymmetry diagnostic threshold consistency for depression | `KB-009` | `KB-009, KB-004, KB-005, KB-010, KB-003` | `PASS` |
| 10 | `preprocessed` / `pass` | Evaluate EEG biomarker limitations in MDD clinical cohorts | `KB-010` | `KB-010, KB-012, KB-013, KB-011, KB-009` | `PASS` |
| 11 | `preprocessed` / `pass` | Spatial resolution and psychiatric biomarker constraints in EEG | `KB-011` | `KB-010, KB-011, KB-012, KB-013, KB-009` | `PASS` |
| 12 | `preprocessed` / `pass` | Why participant-level grouping before window slicing avoids inflation | `KB-012` | `KB-012, KB-013, KB-010, KB-009, KB-011` | `PASS` |
| 13 | `preprocessed` / `pass` | Distinguish research classification score from clinical diagnosis probability | `KB-013` | `KB-013, KB-012, KB-010, KB-011, KB-009` | `PASS` |
| 14 | `raw` / `limited` | Periksa sinyal mentah EEG sebelum pembersihan dan artefak kanal | `KB-001` | `KB-001, KB-002, KB-011, KB-007, KB-008` | `PASS` |
| 15 | `cleaned` / `limited` | Kedipan mata dan kontraksi otot EMG mengubah spektrum QEEG | `KB-002` | `KB-002, KB-003, KB-004, KB-008, KB-011` | `PASS` |
| 16 | `cleaned` / `pass` | Distribusi PSD Welch terhadap frekuensi serta satuan daya spektral | `KB-003` | `KB-004, KB-003, KB-005, KB-007, KB-002` | `PASS` |
| 17 | `preprocessed` / `pass` | Integrasi daya pita absolut delta alpha beta pada rentang passband | `KB-004` | `KB-004, KB-005, KB-009, KB-003` | `PASS` |
| 18 | `preprocessed` / `pass` | Rasio relative power terhadap total daya referensi | `KB-005` | `KB-005, KB-004, KB-007, KB-003, KB-009` | `PASS` |
| 19 | `preprocessed` / `pass` | Peta topografi sensor kepala bukan citra anatomi sumber kortikal | `KB-006` | `KB-006, KB-010, KB-013` | `PASS` |
| 20 | `cleaned` / `pass` | Pengaruh referensi linked earlobes dan average reference pada EEG | `KB-007` | `KB-007, KB-002, KB-005, KB-009, KB-011` | `PASS` |
| 21 | `preprocessed` / `pass` | Perbandingan dua sesi memerlukan QC dan konfigurasi sebanding | `KB-008` | `KB-008, KB-002, KB-005, KB-011, KB-001` | `PASS` |
| 22 | `preprocessed` / `pass` | Ketidakpastian meta-analisis asimetri alfa frontal F4 F3 pada depresi | `KB-009` | `KB-009, KB-010, KB-011, KB-004, KB-005` | `PASS` |
| 23 | `preprocessed` / `pass` | Apakah model EEG cukup untuk mendiagnosis depresi MDD | `KB-010, KB-013` | `KB-009, KB-010, KB-011, KB-013, KB-007, KB-012` | `PASS` |
| 24 | `preprocessed` / `pass` | Keterbatasan biomarker psikiatri EEG lintas populasi penelitian | `KB-011, KB-013` | `KB-010, KB-011, KB-012, KB-013, KB-009` | `PASS` |
| 25 | `preprocessed` / `pass` | Kebocoran data subjek antar fold latih dan uji cross-validation | `KB-012` | `KB-012, KB-013, KB-010, KB-009, KB-011` | `PASS` |
| 26 | `preprocessed` / `pass` | Perbedaan prediksi penelitian beban kognitif vs diagnosis medis | `KB-013` | `KB-013, KB-012, KB-009, KB-010, KB-011` | `PASS` |
| 27 | `raw` / `fail` | Explain failed QC recording segments and unusable epoch warnings | `KB-002` | `KB-002, KB-001, KB-011, KB-008` | `PASS` |
| 28 | `preprocessed` / `pass` | EEG mental workload arithmetic vs baseline session comparison statistics | `KB-008` | `KB-008, KB-005, KB-011, KB-007, KB-010` | `PASS` |
| 29 | Negative control | Coronary artery angiography stent placement and troponin elevation | `[]` (reject) | `[]` (`sufficient_relevance: false`) | `PASS` |
| 30 | Negative control | Knee osteoarthritis MRI cartilage grading and orthopedic arthroplasty | `[]` (reject) | `[]` (`sufficient_relevance: false`) | `PASS` |
