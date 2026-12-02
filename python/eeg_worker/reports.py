"""Offline PDF, CSV, and Parquet research report generator with INV-07 disclaimers."""

from __future__ import annotations

import json
import textwrap
from pathlib import Path
from typing import Any

import pandas as pd

from .constants import RESEARCH_DISCLAIMER


def _escape_pdf_text(text: str) -> str:
    font_text = text.encode("cp1252", "replace").decode("cp1252")
    return font_text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _write_searchable_pdf(pdf_path: Path, lines: list[str]) -> None:
    """Emit compact valid searchable PDF 1.4 without external font/reportlab bloat."""
    stream_cmds = ["BT", "/F1 11 Tf", "50 760 Td", "14 TL"]
    wrapped = [part for line in lines for part in textwrap.wrap(line, width=78)]
    for idx, line in enumerate(wrapped):
        esc = _escape_pdf_text(line)
        stream_cmds.append(f"({esc}) Tj" if idx == 0 else f"T* ({esc}) Tj")
    stream_cmds.append("ET")
    stream_bytes = "\n".join(stream_cmds).encode("cp1252")

    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        b"4 0 obj << /Length " + str(len(stream_bytes)).encode("ascii") + b" >>\nstream\n" + stream_bytes + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> endobj\n",
    ]

    buf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(buf))
        buf.extend(obj)

    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(offsets)}\n".encode("ascii"))
    buf.extend(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.extend(f"trailer << /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    pdf_path.write_bytes(bytes(buf))


def export_research_report(
    output_dir: Path,
    study_title: str,
    raw_sha256: str,
    pipeline_params: dict[str, Any],
    loso_metrics: dict[str, Any],
    predictions: list[dict[str, Any]],
) -> dict[str, str]:
    """Export deterministic CSV, Parquet, and searchable PDF research report."""
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    source_hash = raw_sha256 if raw_sha256 and raw_sha256 != "workspace_study" else None
    predictions = [pred for pred in predictions if pred.get("status") != "METRICS_SUMMARY"]
    rows = [
        {
            **pred,
            "study_title": study_title,
            "raw_sha256": source_hash,
            "dataset_sha256": loso_metrics.get("dataset_sha256"),
            "split_strategy": loso_metrics.get("split_strategy"),
            "synthetic": loso_metrics.get("synthetic"),
            "macro_f1": loso_metrics.get("macro_f1"),
            "balanced_accuracy": loso_metrics.get("balanced_accuracy"),
            "disclaimer": RESEARCH_DISCLAIMER,
        }
        for pred in (predictions or [{"status": "METRICS_SUMMARY"}])
    ]
    df = pd.DataFrame(rows)
    if "probabilities" in df:
        df["probabilities"] = df["probabilities"].map(lambda values: values if values else None)
    csv_path = out_dir / "research_report.csv"
    parquet_path = out_dir / "research_report.parquet"
    pdf_path = out_dir / "research_report.pdf"

    df.to_csv(csv_path, index=False)
    df.to_parquet(parquet_path, index=False)

    pdf_lines = [
        f"Study: {study_title}",
        "NOTICE: RESEARCH CLASSIFICATION ONLY - NOT FOR CLINICAL OR MEDICAL DIAGNOSIS",
    ]
    if source_hash:
        pdf_lines.extend(["Raw SHA-256:", source_hash])
    if dataset_sha := loso_metrics.get("dataset_sha256"):
        pdf_lines.extend(["Dataset SHA-256:", str(dataset_sha)])
    if loso_metrics.get("synthetic"):
        pdf_lines.append("Cohort: Synthetic benchmark")
    if pipeline_params:
        pdf_lines.append(f"Pipeline Params: {json.dumps(pipeline_params, sort_keys=True)}")
    for key, label in (
        ("task_type", "Task type"),
        ("split_strategy", "Cross-validation"),
        ("accuracy", "Accuracy"),
        ("balanced_accuracy", "Balanced accuracy"),
        ("precision_macro", "Precision (macro)"),
        ("recall_macro", "Recall (macro)"),
        ("macro_f1", "Macro F1"),
        ("roc_auc", "ROC-AUC"),
        ("brier_score", "Brier score"),
        ("ece", "ECE"),
        ("mae", "MAE"),
        ("rmse", "RMSE"),
        ("r2", "R^2"),
        ("pearson_r", "Pearson r"),
        ("confusion_matrix", "Confusion matrix"),
    ):
        if key in loso_metrics and loso_metrics[key] is not None and loso_metrics[key] != []:
            pdf_lines.append(f"{label}: {loso_metrics[key]}")
    pdf_lines.append(f"Total Predictions Logged: {len(predictions)}")
    for pred in predictions[:12]:
        pdf_lines.append(
            f"Epoch {pred.get('epoch_index')} | {pred.get('recording_id')} | "
            f"{pred.get('status')} -> {pred.get('predicted_label') or pred.get('abstain_reason')}"
        )
    _write_searchable_pdf(pdf_path, pdf_lines)

    return {
        "pdf_path": str(pdf_path),
        "csv_path": str(csv_path),
        "parquet_path": str(parquet_path),
    }
