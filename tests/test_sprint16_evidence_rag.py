"""Sprint 16 TDD tests: Evidence Schema snapshots (raw/cleaned/preprocessed), FTS5 RAG, structured AI validation & fallback."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import mne
import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]


def _make_sample_edf(tmp_path: Path, name: str = "sample_rest.edf", sfreq: float = 200.0) -> Path:
    rng = np.random.default_rng(42)
    ch_names = ["Fp1", "Fp2", "F3", "F4", "C3", "C4", "O1", "O2"]
    n_sec = 20
    t = np.arange(int(sfreq * n_sec)) / sfreq
    signals = []
    for i in range(len(ch_names)):
        # Controlled ~10 Hz alpha + ~6 Hz theta in Volts (MNE internal unit)
        sig = (25e-6 * np.sin(2 * np.pi * 10.0 * t + 0.2 * i)) + (10e-6 * np.sin(2 * np.pi * 6.0 * t)) + (2e-6 * rng.standard_normal(t.size))
        signals.append(sig)
    info = mne.create_info(ch_names=ch_names, sfreq=sfreq, ch_types=["eeg"] * len(ch_names))
    raw = mne.io.RawArray(np.vstack(signals), info, verbose=False)
    out_path = tmp_path / name
    mne.export.export_raw(out_path, raw, fmt="edf", overwrite=True, verbose=False)
    return out_path


def test_evidence_snapshot_raw_and_preprocessed_schema_compliance(tmp_path: Path) -> None:
    from eeg_worker.evidence_adapter import (
        resolve_evidence_snapshot,
        validate_evidence_snapshot,
    )

    edf = _make_sample_edf(tmp_path)
    ws = tmp_path / "ws"
    ws.mkdir()

    raw_snap = resolve_evidence_snapshot(
        workspace_root=ws,
        stage="raw",
        raw_path=edf,
        recording_id="rec-raw-01",
        participant_id="sub-00",
        condition="rest",
        window_seconds=(0.0, 10.0),
    )
    assert raw_snap["stage"] == "raw"
    assert len(raw_snap["source_sha256"]) == 64
    assert len(raw_snap["snapshot_sha256"]) == 64
    assert raw_snap["protocol"]["sampling_hz"] == 200.0
    assert raw_snap["protocol"]["window_seconds"] == [0.0, 10.0]
    assert raw_snap["qc"]["usable_seconds"] > 0
    assert any("raw" in w.lower() for w in raw_snap["qc"]["warnings"])
    assert Path(raw_snap["snapshot_file"]).is_file()
    assert validate_evidence_snapshot(raw_snap) == []

    # Boundary escape must be rejected
    with pytest.raises(ValueError):
        resolve_evidence_snapshot(
            workspace_root=ws,
            stage="raw",
            raw_path=Path(r"\\server\share\evil.edf"),
            recording_id="rec-bad",
        )


def test_knowledge_bank_validation_and_fts5_retrieval_policy(tmp_path: Path) -> None:
    from eeg_worker.knowledge_rag import (
        load_and_validate_knowledge_bank,
        retrieve_knowledge,
    )

    kb_path = ROOT / "knowledge" / "eeg" / "EEG_KNOWLEDGE_BANK.json"
    kb = load_and_validate_knowledge_bank(kb_path)
    assert len(kb["sources"]) == 14
    assert len(kb["datasets"]) == 12
    assert len(kb["knowledge_cards"]) == 18
    assert len(kb["kb_sha256"]) == 64

    # Unknown source ID must fail validation
    bad_kb = tmp_path / "bad_kb.json"
    bad_data = json.loads(kb_path.read_text(encoding="utf-8"))
    bad_data["knowledge_cards"][0]["source_ids"] = ["R999"]
    bad_kb.write_text(json.dumps(bad_data), encoding="utf-8")
    with pytest.raises(ValueError, match="Unknown source_id"):
        load_and_validate_knowledge_bank(bad_kb)

    # Query about frontal alpha asymmetry & depression retrieves KB-009 with contradictory caveat & R05
    faa_hits = retrieve_knowledge(
        "frontal alpha asymmetry depression biomarker limitation",
        kb_path=kb_path,
        stage="preprocessed",
        feature_keys=["frontal_alpha_asymmetry"],
        top_k=4,
    )
    hit_ids = [c["id"] for c in faa_hits["cards"]]
    assert "KB-009" in hit_ids
    assert "R05" in faa_hits["cited_source_ids"]
    kb009 = next(c for c in faa_hits["cards"] if c["id"] == "KB-009")
    assert kb009["review_status"] == "pending_domain_review"
    assert faa_hits["pending_review_present"] is True

    # Completely unrelated topic fails relevance threshold rather than forcing random cards
    unrelated = retrieve_knowledge("coronary angioplasty cardiac stent thrombosis surgery", kb_path=kb_path, top_k=4)
    assert unrelated["sufficient_relevance"] is False


def test_structured_rag_validation_retry_and_deterministic_fallback(tmp_path: Path) -> None:
    from eeg_worker.ai_assistant import run_evidence_rag_assistant
    from eeg_worker.evidence_adapter import resolve_evidence_snapshot

    edf = _make_sample_edf(tmp_path)
    ws = tmp_path / "ws"
    ws.mkdir()
    snap = resolve_evidence_snapshot(
        workspace_root=ws,
        stage="raw",
        raw_path=edf,
        recording_id="rec-raw-01",
        participant_id="sub-00",
        condition="rest",
    )
    first_feat = snap["features"][0]

    # 1) Valid structured output referencing actual snapshot feature & retrieved source
    def ok_poster(_url: str, body: dict[str, Any], _hdrs: dict[str, str]) -> dict[str, Any]:
        assert "format" in body and isinstance(body["format"], dict)
        payload = {
            "status": "limited",
            "summary": f"Raw recording sampled at {snap['protocol']['sampling_hz']} Hz.",
            "findings": [
                {
                    "text": f"{first_feat['name']} measured {first_feat['value']} {first_feat['unit']}.",
                    "evidence_ids": [first_feat["id"]],
                    "source_ids": ["R03"],
                }
            ],
            "limitations": ["Signal is uncleaned raw data; artifacts may inflate spectral power."],
            "next_research_steps": ["Run 1-40 Hz preprocessing and artifact QC review."],
            "classifier_ref": None,
        }
        return {"message": {"content": json.dumps(payload)}}

    res_ok = run_evidence_rag_assistant(
        prompt="Explain raw signal quality and metadata.",
        snapshot=snap,
        mode="local",
        model="gemma4:e4b",
        model_digest="dc35e8d9c606",
        http_post_json=ok_poster,
    )
    assert res_ok["status"] == "completed"
    assert res_ok["structured"]["status"] == "limited"
    assert first_feat["id"] in res_ok["cited_evidence_ids"]
    assert "R03" in res_ok["cited_source_ids"]
    assert res_ok["model_digest"] == "dc35e8d9c606"

    # 2) Persistent hallucination/diagnostic claim triggers 1 retry then deterministic evidence-only fallback
    def bad_poster(_url: str, _body: dict[str, Any], _hdrs: dict[str, str]) -> dict[str, Any]:
        payload = {
            "status": "ok",
            "summary": "Patient suffers from clinical depression with 94.2% certainty.",
            "findings": [
                {
                    "text": "Fabricated biomed index 94.2%.",
                    "evidence_ids": ["EV-NONEXISTENT"],
                    "source_ids": ["R99"],
                }
            ],
            "limitations": [],
            "next_research_steps": [],
            "classifier_ref": None,
        }
        return {"message": {"content": json.dumps(payload)}}

    res_fb = run_evidence_rag_assistant(
        prompt="Explain signal quality.",
        snapshot=snap,
        mode="local",
        model="gemma4:e4b",
        http_post_json=bad_poster,
    )
    assert res_fb["status"] == "completed"
    assert res_fb["fallback_used"] is True
    assert res_fb["repair_retried"] is True
    assert res_fb["structured"]["status"] == "limited"
    assert "94.2" not in res_fb["response_markdown"]


def test_qeeg_passband_1_40_marks_gamma_unavailable_in_snapshot(tmp_path: Path) -> None:
    from eeg_worker.evidence_adapter import (
        resolve_evidence_snapshot,
        validate_evidence_snapshot,
    )

    edf = _make_sample_edf(tmp_path)
    ws = tmp_path / "ws_gamma"
    ws.mkdir()
    snap = resolve_evidence_snapshot(
        workspace_root=ws,
        stage="preprocessed",
        raw_path=edf,
        recording_id="rec-qeeg-1-40",
        qeeg_summary={
            "recording_id": "rec-qeeg-1-40",
            "montage": "standard_1020",
            "reference": "linked_ear_or_mastoid",
            "sampling_hz": 200.0,
            "usable_seconds": 10.0,
            "n_channels_mapped": 3,
            "channels": ["Fp1", "Fp2", "F3"],
            "passband_hz": [1.0, 40.0],
            "band_summary_uv2": {"delta": 12.0, "theta": 8.0, "alpha": 10.0, "beta": 4.0},
            "unavailable_bands": [{"band": "gamma", "reason": "OUTSIDE_CLEANED_PASSBAND_1_40_HZ"}],
        },
    )
    assert validate_evidence_snapshot(snap) == []
    feat_ids = {f["id"] for f in snap["features"]}
    assert "EV-PSD-GAMMA-ABS" not in feat_ids
    assert "EV-PSD-GAMMA-REL" not in feat_ids
    assert "EV-PSD-GAMMA" in feat_ids
    assert "EV-QEEG-GAMMA-STATUS" in feat_ids
    gamma_band = next(b for b in snap["bands"] if b["name"] == "gamma")
    assert gamma_band["status"] == "unavailable"
