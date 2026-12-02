"""Sprint 16 Retrieval Benchmark (PRD §13): >= 30 curated queries checking recall@5, metadata filtering & negative controls."""

from __future__ import annotations

from pathlib import Path

from eeg_worker.knowledge_rag import retrieve_knowledge

KB_PATH = Path(__file__).resolve().parents[1] / "knowledge" / "eeg" / "EEG_KNOWLEDGE_BANK.json"

# Format: (query, stage, feature_keys, qc_status, expected_relevant_ids, expected_unrelated)
CURATED_30_QUERIES: list[tuple[str, str | None, list[str], str | None, set[str], bool]] = [
    ("Inspect raw EEG amplitude, unit, and sampling rate requirements", "raw", ["raw"], "limited", {"KB-001"}, False),
    ("Check blink and muscle artifact effects on EEG signal quality", "raw", ["qc"], "limited", {"KB-002"}, False),
    ("How does power spectral density depend on window length and units", "preprocessed", ["psd"], "pass", {"KB-003"}, False),
    ("Explain absolute band power integration across Delta Theta Alpha Beta Gamma", "preprocessed", ["band_power"], "pass", {"KB-004"}, False),
    ("What denominator governs relative spectral power comparisons", "preprocessed", ["relative_power"], "pass", {"KB-005"}, False),
    ("Can scalp topomap interpolation be interpreted as cortical lesion localization", "preprocessed", ["topomap"], "pass", {"KB-006"}, False),
    ("Should bipolar montage channels be mapped to single scalp coordinates without review", "raw", ["montage"], "limited", {"KB-007"}, False),
    ("Prerequisites for comparing rest vs mental arithmetic sessions", "preprocessed", ["statistics"], "pass", {"KB-008"}, False),
    ("Frontal alpha asymmetry diagnostic threshold consistency for depression", "preprocessed", ["frontal_alpha_asymmetry"], "pass", {"KB-009"}, False),
    ("Evaluate EEG biomarker limitations in MDD clinical cohorts", "preprocessed", ["research_classifier"], "pass", {"KB-010"}, False),
    ("Spatial resolution and psychiatric biomarker constraints in EEG", "preprocessed", ["psychiatric"], "pass", {"KB-011"}, False),
    ("Why participant-level grouping before window slicing avoids inflation", "preprocessed", ["evaluation"], "pass", {"KB-012"}, False),
    ("Distinguish research classification score from clinical diagnosis probability", "preprocessed", ["prediction"], "pass", {"KB-013"}, False),
    ("Periksa sinyal mentah EEG sebelum pembersihan dan artefak kanal", "raw", ["raw"], "limited", {"KB-001"}, False),
    ("Kedipan mata dan kontraksi otot EMG mengubah spektrum QEEG", "cleaned", ["qc"], "limited", {"KB-002"}, False),
    ("Distribusi PSD Welch terhadap frekuensi serta satuan daya spektral", "cleaned", ["psd"], "pass", {"KB-003"}, False),
    ("Integrasi daya pita absolut delta alpha beta pada rentang passband", "preprocessed", ["band_power"], "pass", {"KB-004"}, False),
    ("Rasio relative power terhadap total daya referensi", "preprocessed", ["relative_power"], "pass", {"KB-005"}, False),
    ("Peta topografi sensor kepala bukan citra anatomi sumber kortikal", "preprocessed", ["topomap"], "pass", {"KB-006"}, False),
    ("Pengaruh referensi linked earlobes dan average reference pada EEG", "cleaned", ["montage"], "pass", {"KB-007"}, False),
    ("Perbandingan dua sesi memerlukan QC dan konfigurasi sebanding", "preprocessed", ["session_comparison"], "pass", {"KB-008"}, False),
    ("Ketidakpastian meta-analisis asimetri alfa frontal F4 F3 pada depresi", "preprocessed", ["faa_f4_f3"], "pass", {"KB-009"}, False),
    ("Apakah model EEG cukup untuk mendiagnosis depresi MDD", "preprocessed", ["mdd"], "pass", {"KB-010", "KB-013"}, False),
    ("Keterbatasan biomarker psikiatri EEG lintas populasi penelitian", "preprocessed", ["research_classifier"], "pass", {"KB-011", "KB-013"}, False),
    ("Kebocoran data subjek antar fold latih dan uji cross-validation", "preprocessed", ["evaluation"], "pass", {"KB-012"}, False),
    ("Perbedaan prediksi penelitian beban kognitif vs diagnosis medis", "preprocessed", ["prediction"], "pass", {"KB-013"}, False),
    ("Explain failed QC recording segments and unusable epoch warnings", "raw", ["qc"], "fail", {"KB-002"}, False),
    ("EEG mental workload arithmetic vs baseline session comparison statistics", "preprocessed", ["arithmetic", "statistics"], "pass", {"KB-008"}, False),
    # Two negative/unrelated control queries checking false-citation avoidance
    ("Coronary artery angiography stent placement and troponin elevation", None, [], None, set(), True),
    ("Knee osteoarthritis MRI cartilage grading and orthopedic arthroplasty", None, [], None, set(), True),
]


def evaluate_retrieval_recall_at_5() -> dict[str, object]:
    hits = 0
    neg_clean = 0
    in_scope = 0
    neg_total = 0
    per_query = []
    for query, stage, fks, qc, expected, is_neg in CURATED_30_QUERIES:
        res = retrieve_knowledge(query, kb_path=KB_PATH, stage=stage, feature_keys=fks, qc_status=qc, top_k=5)
        got_ids = [c["id"] for c in res["cards"]]
        if is_neg:
            neg_total += 1
            ok = not res["sufficient_relevance"] and len(got_ids) == 0
            if ok:
                neg_clean += 1
        else:
            in_scope += 1
            ok = bool(expected.intersection(got_ids[:5]))
            if ok:
                hits += 1
        per_query.append({"query": query, "expected": sorted(expected), "got": got_ids, "passed": ok, "negative": is_neg})

    recall_at_5 = round(hits / max(1, in_scope), 4)
    return {
        "n_queries": len(CURATED_30_QUERIES),
        "in_scope_queries": in_scope,
        "negative_queries": neg_total,
        "recall_at_5": recall_at_5,
        "negative_rejection_rate": round(neg_clean / max(1, neg_total), 4),
        "details": per_query,
    }


def test_retrieval_benchmark_30_queries_meets_recall_gate() -> None:
    report = evaluate_retrieval_recall_at_5()
    assert report["n_queries"] == 30
    assert report["recall_at_5"] >= 0.85
    assert report["negative_rejection_rate"] == 1.0
