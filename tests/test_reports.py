"""FR-08, INV-07 & T003: Report export (PDF/CSV/Parquet) and sidecar CLI health roundtrip."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pyarrow.parquet as pq
from conftest import PYTHON_SRC
from eeg_worker.reports import export_research_report


def test_export_report_contains_hashes_metrics_and_disclaimer(tmp_path: Path) -> None:
    report = export_research_report(
        output_dir=tmp_path / "reports",
        study_title="Synthetic Stress Study",
        raw_sha256="a" * 64,
        pipeline_params={"bandpass_hz": [1.0, 40.0], "notch_hz": 50.0, "epoch_s": 2.0},
        loso_metrics={"macro_f1": 0.84, "balanced_accuracy": 0.85, "ece": 0.04},
        predictions=[
            {
                "recording_id": "rec-001",
                "epoch_index": 0,
                "status": "PREDICTED",
                "predicted_label": "stress_task",
                "abstain_reason": "",
                "probabilities": {"stress_task": 0.9, "baseline": 0.1},
            }
        ],
    )
    pdf_bytes = Path(report["pdf_path"]).read_bytes()
    csv_text = Path(report["csv_path"]).read_text(encoding="utf-8")
    pq_df = pq.read_table(report["parquet_path"]).to_pandas()

    assert pdf_bytes.startswith(b"%PDF-1.4")
    assert b"RESEARCH CLASSIFICATION ONLY" in pdf_bytes
    assert ("a" * 16).encode("ascii") in pdf_bytes
    assert "RESEARCH CLASSIFICATION ONLY" in csv_text
    assert "0.84" in csv_text
    assert len(pq_df) == 1
    assert "disclaimer" in pq_df.columns
    assert pq_df.loc[0, "probabilities"]["stress_task"] == 0.9


def test_report_metrics_remain_visible_without_predictions(tmp_path: Path) -> None:
    report = export_research_report(
        output_dir=tmp_path,
        study_title="Synthetic benchmark",
        raw_sha256="workspace_study",
        pipeline_params={},
        loso_metrics={"dataset_sha256": "a" * 64, "macro_f1": 0.84, "synthetic": True},
        predictions=[{"status": "METRICS_SUMMARY"}],
    )
    pdf = Path(report["pdf_path"]).read_bytes()
    assert b"(Macro F1: 0.84)" in pdf
    assert b"(Total Predictions Logged: 0)" in pdf
    assert b"Epoch None" not in pdf


def test_report_exports_abstention_without_inventing_probabilities(tmp_path: Path) -> None:
    report = export_research_report(
        tmp_path, "Channel-order QA", "workspace_study", {}, {},
        [{"status": "ABSTAIN", "abstain_reason": "Channel order mismatch", "probabilities": {}}],
    )
    row = pq.read_table(report["parquet_path"]).to_pylist()[0]
    assert row["status"] == "ABSTAIN"
    assert row["abstain_reason"] == "Channel order mismatch"
    assert row["probabilities"] is None
    assert row["raw_sha256"] is None


def test_python_cli_health_returns_json_manifest() -> None:
    proc = subprocess.run(
        [sys.executable, "-m", "eeg_worker", "health"],
        cwd=str(PYTHON_SRC),
        capture_output=True,
        text=True,
        check=True,
    )
    data = json.loads(proc.stdout.strip())
    assert data["status"] == "ok"
    assert "mne" in data["versions"]
    assert "onnxruntime" in data["versions"]
