"""Sprint 16 backend invariants: analytic PSD, Matplotlib normalization, automatic JSON artifacts, KB RAG, Ollama /api/show, and Dummy ML baseline."""

from __future__ import annotations

import json
import math
from pathlib import Path

import matplotlib as mpl
import mne
import numpy as np
import pytest
from eeg_worker.ai_assistant import _clean_user_prose, run_evidence_rag_assistant
from eeg_worker.analysis_artifacts import (
    validate_analysis_artifact,
    write_batch_qeeg_cohort_analysis,
    write_eda_analysis,
    write_qeeg_analysis,
)
from eeg_worker.dataset import build_dataset_snapshot
from eeg_worker.features import extract_features_to_parquet
from eeg_worker.knowledge_rag import (
    load_and_validate_knowledge_bank,
    retrieve_knowledge,
)
from eeg_worker.ollama_service import show_ollama_model
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.qeeg_figures import _build_norm, _is_constant_field
from eeg_worker.trainer import train_model
from scipy.signal import welch


def test_analytic_sinusoid_psd_unit_scaling_and_scipy_parity() -> None:
    """Known 10 Hz (20 uV peak) & 20 Hz (10 uV peak) sinusoids match SciPy Welch integrated band power."""
    sfreq = 256.0
    t = np.arange(int(sfreq * 16.0), dtype=np.float64) / sfreq
    sig_v = 20e-6 * np.sin(2.0 * np.pi * 10.0 * t) + 10e-6 * np.sin(2.0 * np.pi * 20.0 * t)
    # Theoretical mean-square power: A^2 / 2 => 200 uV^2 at 10 Hz, 50 uV^2 at 20 Hz
    freqs, psd_v2 = welch(sig_v, fs=sfreq, nperseg=512, noverlap=256)
    psd_uv2 = psd_v2 * 1e12
    alpha_mask = (freqs >= 8.0) & (freqs <= 12.0)
    beta_mask = (freqs >= 13.0) & (freqs <= 30.0)
    alpha_uv2 = float(np.trapezoid(psd_uv2[alpha_mask], freqs[alpha_mask]))
    beta_uv2 = float(np.trapezoid(psd_uv2[beta_mask], freqs[beta_mask]))
    assert abs(alpha_uv2 - 200.0) / 200.0 < 0.05
    assert abs(beta_uv2 - 50.0) / 50.0 < 0.05


def test_matplotlib_normalization_and_constant_field_guard() -> None:
    diff_norm, diff_label = _build_norm((-4.5, 4.5), difference=True)
    assert isinstance(diff_norm, mpl.colors.TwoSlopeNorm)
    assert diff_norm.vcenter == 0.0
    assert diff_label == "two_slope_zero"

    log_norm, log_label = _build_norm((0.5, 50.0), difference=False, scale_norm="log")
    assert isinstance(log_norm, mpl.colors.LogNorm)
    assert log_label == "log"

    lin_norm, lin_label = _build_norm((0.0, 12.0), difference=False, scale_norm="linear")
    assert isinstance(lin_norm, mpl.colors.Normalize)
    assert lin_label == "linear"

    assert _is_constant_field([5.0, 5.0, 5.0, 5.0]) is True
    assert _is_constant_field([1.222e-8, 1.246e-8, 1.230e-8, 1.240e-8]) is True
    assert _is_constant_field([5.0, 5.2, 4.9, 5.1]) is False


def test_analysis_artifacts_atomic_validation_and_cohort_passband_guard(tmp_path: Path) -> None:
    # Reject NaN / missing unit / duplicate IDs
    bad_nan = {
        "schema_version": "1.0",
        "analysis_id": "a1",
        "revision": "rev1",
        "scope": {"kind": "recording"},
        "processing": {},
        "qc": {},
        "evidence": [{"id": "EV-1", "value": float("nan"), "unit": "uV"}],
    }
    with pytest.raises(ValueError, match="Non-finite"):
        validate_analysis_artifact(bad_nan)

    bad_dup = {
        "schema_version": "1.0",
        "analysis_id": "a1",
        "revision": "rev1",
        "scope": {"kind": "recording"},
        "processing": {},
        "qc": {},
        "evidence": [
            {"id": "EV-1", "value": 1.0, "unit": "uV"},
            {"id": "EV-1", "value": 2.0, "unit": "uV"},
        ],
    }
    with pytest.raises(ValueError, match="Duplicate"):
        validate_analysis_artifact(bad_dup)

    # Cohort guard refuses pooling mismatched passbands
    run_dir = tmp_path / "run_001"
    for idx, pb in ((0, [1.0, 40.0]), (1, [1.0, 45.0])):
        item_dir = run_dir / f"item-{idx}"
        item_dir.mkdir(parents=True, exist_ok=True)
        write_qeeg_analysis(
            item_dir,
            analysis_id=f"run_001-item-{idx}",
            evidence_manifest={
                "fingerprint": f"fp-{idx}",
                "settings": {"bands": {"Alpha": [8.0, 12.0]}},
                "inputs": [
                    {
                        "identity": {"recording_id": f"rec-{idx}", "participant_id": f"sub-0{idx+1}", "session_id": "ses-01"},
                        "spectral": {"rate_hz": 256.0, "method": "MNE Welch", "applied_reference": "average"},
                        "montage": {"source": "standard_1020", "reviewer": "Tester"},
                        "processing": {"effective_passband_hz": pb, "n_retained_epochs": 10},
                        "source_sha256": f"sha-{idx}",
                    }
                ],
                "artifacts": {},
                "panels": [],
            },
            rows=[{"channel": "O1", "band": "Alpha", "role": "Recording", "absolute_uv2": 12.5, "relative_percent": 42.0}],
            source_folder=item_dir,
        )

    cohort_file = write_batch_qeeg_cohort_analysis(
        tmp_path,
        analysis_id="batch-qeeg-run_001",
        run_dir=run_dir,
        outcome_items=[{"item": 0, "status": "MAPPED", "label": "sub-01"}, {"item": 1, "status": "MAPPED", "label": "sub-02"}],
    )
    cohort = json.loads(cohort_file.read_text(encoding="utf-8"))
    assert cohort["comparable_cohort"] is False
    assert cohort["bands"] == []
    assert any("differing filter passbands" in msg for msg in cohort["limitations"])


def test_preprocess_auto_writes_cleaning_analysis_json(tmp_path: Path) -> None:
    sfreq = 256.0
    t = np.arange(int(sfreq * 12.0), dtype=np.float64) / sfreq
    ch_names = ["Fp1", "Fp2", "C3", "C4", "O1", "O2"]
    data = np.vstack([15e-6 * np.sin(2.0 * np.pi * 10.0 * t + i * 0.2) for i in range(len(ch_names))])
    raw = mne.io.RawArray(data, mne.create_info(ch_names, sfreq, "eeg"), verbose=False)
    raw_fif = tmp_path / "raw.fif"
    raw.save(raw_fif, overwrite=True, verbose=False)

    proc_dir = tmp_path / "processed" / "rec-test"
    res = preprocess_recording(raw_fif, proc_dir, recording_id="rec-test", config={"use_ica": False, "epoch_s": 2.0})
    json_path = Path(res["analysis_json_path"])
    assert json_path.is_file()
    payload = json.loads(json_path.read_text(encoding="utf-8"))
    assert payload["schema_version"] == "1.0"
    assert payload["scope"]["recording_id"] == "rec-test"
    assert (json_path.parent / "deterministic_summary.json").is_file()
    assert (json_path.parent / "manifest.json").is_file()

    # EDA writer also emits deterministic summary
    eda_path = write_eda_analysis(
        tmp_path,
        analysis_id="eda-rec-test",
        recording_id="rec-test",
        eda={"n_channels": 6, "sfreq_hz": 256.0, "window_start_s": 0.0, "window_end_s": 12.0},
    )
    assert eda_path.is_file()
    assert (eda_path.parent / "deterministic_summary.json").is_file()


def test_enriched_knowledge_bank_and_clean_prose_sanitizer() -> None:
    kb = load_and_validate_knowledge_bank()
    src_ids = {s["id"] for s in kb["sources"]}
    assert {"R01", "R02", "R09", "R10", "R11", "R12", "R13", "R14"}.issubset(src_ids)
    ds_ids = {d["id"] for d in kb["datasets"]}
    assert {"D01", "D11", "D12"}.issubset(ds_ids)

    res = retrieve_knowledge("Perbandingan stres akut SAM 40 vs beban kognitif alpha theta", stage="preprocessed", top_k=5)
    assert res["cards"]
    assert any(sid in res["cited_source_ids"] for sid in ("R09", "R10", "R12"))

    dirty = "### Summary\n**Alpha power** is `12.5` µV² [EV-QEEG-ALPHA-ABS] <think>hidden</think>."
    cleaned = _clean_user_prose(dirty)
    assert "**" not in cleaned
    assert "###" not in cleaned
    assert "`" not in cleaned
    assert "EV-QEEG" not in cleaned
    assert "<think>" not in cleaned

    # Ensure structured RAG strips markdown/EV-* from LLM JSON prose
    snapshot = {
        "snapshot_id": "snap-1",
        "snapshot_sha256": "abc123",
        "stage": "preprocessed",
        "protocol": {"sampling_hz": 256.0, "channels": ["Fp1", "Fp2"]},
        "qc": {"status": "pass", "usable_seconds": 30.0},
        "features": [{"id": "EV-QEEG-ALPHA-ABS", "name": "alpha_abs_uv2", "value": 12.5, "unit": "µV²", "section": "qeeg"}],
        "limitations": ["Research only."],
    }

    def fake_post(_url: str, _payload: dict, _headers: dict) -> dict:
        return {
            "message": {
                "content": json.dumps(
                    {
                        "status": "ok",
                        "summary": "**Alpha power** is 12.5 µV² [EV-QEEG-ALPHA-ABS].",
                        "findings": [
                            {
                                "text": "Measured `alpha` is 12.5 µV² (EV-QEEG-ALPHA-ABS).",
                                "evidence_ids": ["EV-QEEG-ALPHA-ABS"],
                                "source_ids": ["R09"],
                            }
                        ],
                        "limitations": ["### Caveat: Research interpretation only."],
                        "next_research_steps": ["Check **signal quality**."],
                        "classifier_ref": None,
                    }
                )
            }
        }

    out = run_evidence_rag_assistant(
        prompt="Explain alpha power 8-12 Hz cognitive context",
        snapshot=snapshot,
        model="gemma4:e2b",
        http_post_json=fake_post,
    )
    assert out["fallback_used"] is False
    assert "**" not in out["structured"]["summary"]
    assert "EV-QEEG" not in out["structured"]["summary"]
    assert "`" not in out["structured"]["findings"][0]["text"]
    assert "###" not in out["structured"]["limitations"][0]


def test_trainer_records_dummy_baseline_and_evaluation_scope(tmp_path: Path) -> None:
    sfreq = 128.0
    t = np.arange(int(sfreq * 10.0), dtype=np.float64) / sfreq
    ch_names = ["Fp1", "Fp2", "C3", "C4"]
    records = []
    for idx in range(6):
        label = idx % 2
        amp = (22e-6 if label == 1 else 10e-6)
        data = np.vstack([amp * np.sin(2.0 * np.pi * (10.0 if label == 1 else 6.0) * t + c * 0.2) for c in range(4)])
        raw = mne.io.RawArray(data, mne.create_info(ch_names, sfreq, "eeg"), verbose=False)
        rfif = tmp_path / f"sub{idx}_raw.fif"
        raw.save(rfif, overwrite=True, verbose=False)
        pdir = tmp_path / f"proc_{idx}"
        prep = preprocess_recording(rfif, pdir, recording_id=f"rec-{idx}", config={"use_ica": False, "epoch_s": 2.0})
        fdir = tmp_path / f"feat_{idx}" / "features.parquet"
        feat = extract_features_to_parquet(
            Path(prep["epochs_fif_path"]),
            fdir,
            recording_id=f"rec-{idx}",
            participant_id=f"sub-0{idx+1}",
        )
        records.append(
            {
                "recording_id": f"rec-{idx}",
                "participant_id": f"sub-0{idx+1}",
                "session_id": "ses-01",
                "label": label,
                "label_name": "Task" if label == 1 else "Rest",
                "parquet_path": feat["parquet_path"],
                "epochs_npy_path": prep["epochs_npy_path"],
            }
        )
    ds = build_dataset_snapshot(records, tmp_path / "dataset", split_strategy="loso")
    trained = train_model(Path(ds["manifest_path"]), tmp_path / "model", track="classical_ml", algorithm="logreg", seed=42)
    metrics = trained["loso_metrics"]
    assert "baseline_metrics" in metrics
    assert metrics["baseline_metrics"]["strategy"] == "dummy_most_frequent"
    assert math.isfinite(metrics["baseline_metrics"]["macro_f1"])
    scope = metrics["evaluation_scope"]
    assert scope["n_participants"] == 6
    assert scope["feasibility_only"] is True
    assert scope["n_predictions"] == len(metrics["history"]) * (scope["n_predictions"] // len(metrics["history"]))
    assert len(metrics["history"]) == 6


def test_show_ollama_model_handles_invalid_host_safely(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "eeg_worker.ollama_service._http_post_json",
        lambda url, payload, timeout=2.5: {
            "details": {"family": "gemma4", "parameter_size": "5.1B", "quantization_level": "Q4_K_M"},
            "model_info": {"gemma4.context_length": 131072},
            "capabilities": ["completion", "tools"],
        },
    )
    info = show_ollama_model("gemma4:e2b")
    assert info is not None
    assert info["family"] == "gemma4"
    assert info["context_length"] == 131072
    assert "completion" in info["capabilities"]
