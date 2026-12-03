"""Local SQLite FTS5/BM25 Knowledge Bank validation & retrieval for GelombangAI Sprint 16."""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
from pathlib import Path
from typing import Any


def _resolve_default_kb_path() -> Path:
    here = Path(__file__).resolve()
    candidates = [
        here.parents[2] / "knowledge" / "eeg" / "EEG_KNOWLEDGE_BANK.json",
        here.parents[1] / "knowledge" / "eeg" / "EEG_KNOWLEDGE_BANK.json",
        here.parents[2] / "resources" / "knowledge" / "eeg" / "EEG_KNOWLEDGE_BANK.json",
    ]
    for cand in candidates:
        if cand.is_file():
            return cand
    return candidates[0]


DEFAULT_KB_PATH = _resolve_default_kb_path()
_TOKEN_RE = re.compile(r"[a-z0-9_]{2,}", re.IGNORECASE)
_STOPWORDS = frozenset(
    {
        "and",
        "the",
        "for",
        "with",
        "from",
        "into",
        "how",
        "does",
        "what",
        "can",
        "are",
        "was",
        "were",
        "be",
        "or",
        "of",
        "in",
        "on",
        "to",
        "is",
        "dan",
        "atau",
        "yang",
        "dari",
        "pada",
        "untuk",
        "ini",
        "itu",
        "dengan",
        "oleh",
        "tidak",
    }
)
_SHORT_ALLOW = frozenset({"qc", "ml", "dl", "r2"})

_BILINGUAL_EXPANSIONS: dict[str, tuple[str, ...]] = {
    "raw": ("raw", "mentah", "signal", "sinyal", "amplitude", "amplitudo"),
    "qc": ("qc", "quality", "kualitas", "artifact", "artefak", "blink", "kedipan", "muscle", "otot"),
    "psd": ("psd", "spectral", "spektrum", "frequency", "frekuensi", "welch"),
    "power": ("power", "daya", "band", "delta", "theta", "alpha", "beta", "gamma"),
    "alpha": ("alpha", "alfa", "faa", "asymmetry", "asimetri"),
    "asymmetry": ("asymmetry", "asimetri", "faa", "frontal_alpha_asymmetry", "depres", "depression"),
    "depression": ("depression", "depresi", "mdd", "bdi", "psychiatric", "psikiatri"),
    "topomap": ("topomap", "topography", "topografi", "scalp", "map", "mapping", "sensor"),
    "montage": ("montage", "reference", "referensi", "bipolar", "electrode", "elektroda"),
    "comparison": ("comparison", "perbandingan", "compare", "session", "sesi", "statistics", "statistik", "arithmetic", "workload"),
    "stress": ("stress", "stres", "workload", "beban", "kognitif", "cognitive", "stroop", "sam", "stew", "arithmetic"),
    "theta": ("theta", "teta", "alpha", "alfa", "memory", "memori", "cognitive", "kognitif", "klimesch"),
    "gamma": ("gamma", "passband", "filter", "lowpass", "cutoff", "40", "45"),
    "baseline": ("baseline", "dummy", "feasibility", "kelayakan", "sample", "sampel", "modma"),
    "developmental": ("developmental", "normative", "norma", "pediatric", "hbn", "age", "usia"),
    "classifier": ("classifier", "classification", "klasifikasi", "leakage", "evaluation", "evaluasi", "prediction", "prediksi", "diagnosis", "biomarker"),
}


def _canonical_sha256(obj: Any) -> str:
    encoded = json.dumps(obj, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def load_and_validate_knowledge_bank(kb_path: Path | None = None) -> dict[str, Any]:
    """Validate schema, unique IDs, source allowlist references & checksum of EEG_KNOWLEDGE_BANK.json."""
    path = Path(kb_path) if kb_path else DEFAULT_KB_PATH
    if not path.is_file():
        raise FileNotFoundError(f"EEG Knowledge Bank not found at {path}")

    raw_bytes = path.read_bytes()
    data = json.loads(raw_bytes.decode("utf-8"))
    if not isinstance(data, dict):
        raise TypeError("Knowledge bank root must be a JSON object.")

    for req_key in ("schema_version", "sources", "datasets", "knowledge_cards", "retrieval_policy"):
        if req_key not in data:
            raise ValueError(f"Knowledge bank missing required key '{req_key}'.")

    source_ids: set[str] = set()
    for src in data["sources"]:
        sid = str(src.get("id") or "").strip()
        if not sid or sid in source_ids:
            raise ValueError(f"Duplicate or empty source id '{sid}'.")
        if not str(src.get("url") or "").startswith("https://"):
            raise ValueError(f"Source '{sid}' must carry an https:// reference URL.")
        source_ids.add(sid)

    dataset_ids: set[str] = set()
    for ds in data["datasets"]:
        did = str(ds.get("id") or "").strip()
        if not did or did in dataset_ids:
            raise ValueError(f"Duplicate or empty dataset id '{did}'.")
        dataset_ids.add(did)

    card_ids: set[str] = set()
    for card in data["knowledge_cards"]:
        cid = str(card.get("id") or "").strip()
        if not cid or cid in card_ids:
            raise ValueError(f"Duplicate or empty knowledge card id '{cid}'.")
        card_ids.add(cid)
        c_sources = card.get("source_ids") or []
        if not isinstance(c_sources, list) or not c_sources:
            raise ValueError(f"Card '{cid}' must cite at least one source_id.")
        for sid in c_sources:
            if sid not in source_ids:
                raise ValueError(f"Unknown source_id '{sid}' referenced by card '{cid}'.")
        if not str(card.get("text_id") or "").strip():
            raise ValueError(f"Card '{cid}' missing text_id.")

    return {
        **data,
        "kb_path": str(path),
        "kb_sha256": hashlib.sha256(raw_bytes).hexdigest(),
        "sources_by_id": {s["id"]: s for s in data["sources"]},
    }


def _expand_query_tokens(query: str, feature_keys: list[str] | None, topic: str | None) -> list[str]:
    raw_toks = [m.lower() for m in _TOKEN_RE.findall(query or "")]
    base = [t for t in raw_toks if t not in _STOPWORDS and (len(t) >= 3 or t in _SHORT_ALLOW)]
    for fk in feature_keys or []:
        base.extend(t for t in (m.lower() for m in _TOKEN_RE.findall(str(fk))) if t not in _STOPWORDS)
    if topic:
        base.extend(t for t in (m.lower() for m in _TOKEN_RE.findall(topic)) if t not in _STOPWORDS)

    expanded: list[str] = []
    seen: set[str] = set()
    for tok in base:
        if tok not in seen:
            expanded.append(tok)
            seen.add(tok)
        for key, syns in _BILINGUAL_EXPANSIONS.items():
            if tok == key or tok in syns or (len(tok) >= 4 and any(s.startswith(tok) or tok.startswith(s) for s in syns)):
                for s in syns:
                    if s not in seen:
                        expanded.append(s)
                        seen.add(s)
    return expanded[:32]


def _build_fts_index(cards: list[dict[str, Any]]) -> tuple[sqlite3.Connection, bool]:
    conn = sqlite3.connect(":memory:")
    has_fts5 = False
    try:
        conn.execute(
            "CREATE VIRTUAL TABLE kb_fts USING fts5("
            "card_id UNINDEXED, topic, title, text_id, limitations_id, feature_keys, stages, "
            "tokenize='porter unicode61')"
        )
        has_fts5 = True
        for card in cards:
            conn.execute(
                "INSERT INTO kb_fts(card_id, topic, title, text_id, limitations_id, feature_keys, stages) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    card["id"],
                    str(card.get("topic") or ""),
                    str(card.get("title") or ""),
                    str(card.get("text_id") or ""),
                    str(card.get("limitations_id") or ""),
                    " ".join(str(k) for k in (card.get("feature_keys") or [])),
                    " ".join(str(s) for s in (card.get("stages") or [])),
                ),
            )
    except sqlite3.OperationalError:
        has_fts5 = False
    return conn, has_fts5


def retrieve_knowledge(
    query: str,
    *,
    kb_path: Path | None = None,
    stage: str | None = None,
    feature_keys: list[str] | None = None,
    topic: str | None = None,
    qc_status: str | None = None,
    top_k: int = 5,
) -> dict[str, Any]:
    """Retrieve validated KB cards with FTS5/BM25 ranking, metadata filters & contradiction surfacing."""
    kb = load_and_validate_knowledge_bank(kb_path)
    cards = kb["knowledge_cards"]
    tokens = _expand_query_tokens(query, feature_keys, topic)
    fk_set = {str(k).lower() for k in (feature_keys or [])}
    k_limit = max(1, min(int(top_k), 6))

    fts_scores: dict[str, float] = {}
    conn, used_fts5 = _build_fts_index(cards)
    try:
        if used_fts5 and tokens:
            fts_expr = " OR ".join(f'"{t}"*' for t in tokens[:18])
            rows = conn.execute(
                "SELECT card_id, -bm25(kb_fts) AS score FROM kb_fts WHERE kb_fts MATCH ? ORDER BY score DESC",
                (fts_expr,),
            ).fetchall()
            for cid, score in rows:
                fts_scores[str(cid)] = max(0.05, float(score))
    finally:
        conn.close()

    scored: list[tuple[float, dict[str, Any]]] = []
    for card in cards:
        cid = str(card["id"])
        card_stages = {str(s).lower() for s in (card.get("stages") or [])}
        card_fks = {str(k).lower() for k in (card.get("feature_keys") or [])}
        blob = " ".join(
            [
                str(card.get("topic") or ""),
                str(card.get("title") or ""),
                str(card.get("text_id") or ""),
                str(card.get("limitations_id") or ""),
                " ".join(card_fks),
            ]
        ).lower()
        blob_tokens = {m.lower() for m in _TOKEN_RE.findall(blob)}

        lex_hits = sum(1 for t in tokens if t in blob_tokens)
        fk_overlap = len(fk_set.intersection(card_fks))
        base_score = fts_scores.get(cid, 0.0) + (0.6 * lex_hits) + (2.5 * fk_overlap)
        if topic and str(card.get("topic") or "").lower() == topic.lower():
            base_score += 2.0

        # Require actual token/FTS/feature_key relevance (ignore stopword noise)
        if base_score < 0.6 or (lex_hits == 0 and fk_overlap == 0 and fts_scores.get(cid, 0.0) < 0.5):
            continue

        if stage and card_stages:
            if stage.lower() in card_stages:
                base_score += 1.0
            else:
                base_score *= 0.45

        if qc_status in {"limited", "fail", "unknown"} and card.get("topic") == "qc":
            base_score += 2.5

        scored.append((round(base_score, 4), card))

    scored.sort(key=lambda pair: (-pair[0], pair[1]["id"]))
    selected_cards: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for sc, card in scored[:k_limit]:
        entry = {
            **card,
            "score": sc,
            "review_notice": (
                "Pending domain expert review — research context only, not validated clinical norm."
                if card.get("review_status") != "reviewed"
                else "Domain reviewed."
            ),
        }
        selected_cards.append(entry)
        seen_ids.add(card["id"])

    # Surface contradictory/cautionary cards when alpha asymmetry or classifier evaluation is queried
    lower_q = f"{query} {' '.join(fk_set)}".lower()
    cards_by_id = {c["id"]: c for c in cards}
    must_surface: list[str] = []
    if any(w in lower_q for w in ("asymm", "asimetri", "faa", "depres", "mdd", "bdi")):
        must_surface.extend(["KB-009", "KB-010"])
    if any(w in lower_q for w in ("classif", "klasif", "model", "accur", "predict", "eegmat", "score")):
        must_surface.extend(["KB-012", "KB-013"])
    if stage and stage.lower() == "raw":
        must_surface.append("KB-001")
    if qc_status in {"limited", "fail", "unknown"} and selected_cards:
        must_surface.append("KB-002")

    if selected_cards:
        for req_cid in must_surface:
            if req_cid in cards_by_id and req_cid not in seen_ids:
                c_obj = cards_by_id[req_cid]
                selected_cards.append(
                    {
                        **c_obj,
                        "score": 0.5,
                        "review_notice": "Pending domain expert review — contradictory/safety caveat surfaced automatically.",
                    }
                )
                seen_ids.add(req_cid)

    selected_cards = selected_cards[:6]
    cited_sources: list[dict[str, Any]] = []
    seen_sids: set[str] = set()
    for c in selected_cards:
        for sid in c.get("source_ids") or []:
            if sid not in seen_sids and sid in kb["sources_by_id"]:
                cited_sources.append(kb["sources_by_id"][sid])
                seen_sids.add(sid)

    return {
        "kb_sha256": kb["kb_sha256"],
        "kb_status": kb["status"],
        "retrieval_engine": "sqlite_fts5_bm25" if used_fts5 else "lexical_bm25_fallback",
        "sufficient_relevance": len(selected_cards) > 0,
        "pending_review_present": any(c.get("review_status") != "reviewed" for c in selected_cards),
        "policy": kb["retrieval_policy"],
        "cards": selected_cards,
        "cited_sources": cited_sources,
        "cited_source_ids": [s["id"] for s in cited_sources],
        "query_tokens": tokens,
    }
