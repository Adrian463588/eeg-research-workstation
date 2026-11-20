"""Reproducible multi-format Statistical & EDA export (CSV, XLSX, PDF, HTML)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import openpyxl
import pandas as pd

from .constants import RESEARCH_DISCLAIMER
from .reports import _write_searchable_pdf


def export_statistics_bundle(output_dir: Path, payload: dict[str, Any]) -> dict[str, str]:
    """Export statistical overview, EDA tables, correlation pairs, tests & caveats to 4 formats."""
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    run_id = str(payload.get("run_id") or "stat-run")
    sha = str(payload.get("source_recording_sha256") or "unknown")
    feature = str(payload.get("feature_name") or "rms_uv")
    unit = str(payload.get("unit") or "uV")
    descriptives: list[dict[str, Any]] = list(payload.get("descriptives") or [])
    pairs: list[dict[str, Any]] = list(payload.get("correlation_pairs") or [])
    stat_test: dict[str, Any] = dict(payload.get("statistical_test") or {})
    provenance: dict[str, Any] = dict(payload.get("provenance") or {})
    metadata: dict[str, Any] = dict(payload.get("metadata") or {})

    # 1) CSV (tidy descriptive summary enriched with run provenance)
    df_desc = pd.DataFrame(descriptives) if descriptives else pd.DataFrame([{"note": "No descriptive rows"}])
    df_desc.insert(0, "run_id", run_id)
    df_desc["source_recording_sha256"] = sha
    df_desc["disclaimer"] = RESEARCH_DISCLAIMER
    csv_path = out_dir / "statistics_eda_report.csv"
    df_desc.to_csv(csv_path, index=False)

    # 2) Multi-sheet XLSX via openpyxl
    xlsx_path = out_dir / "statistics_eda_report.xlsx"
    wb = openpyxl.Workbook()
    ws_ov = wb.active
    ws_ov.title = "Overview_Provenance"
    ws_ov.append(["Field", "Value"])
    for k, v in [
        ("Run ID", run_id),
        ("Disclaimer", RESEARCH_DISCLAIMER),
        ("Source Recording SHA-256", sha),
        ("Primary Feature", feature),
        ("Unit", unit),
        ("Recording Metadata", json.dumps(metadata, sort_keys=True)),
        ("Provenance / Library Versions", json.dumps(provenance, sort_keys=True)),
        ("Caveat", "Sensor-space correlation is statistical association only, NOT causal neural connectivity."),
    ]:
        ws_ov.append([k, v])

    ws_desc = wb.create_sheet("Descriptive_EDA")
    if descriptives:
        cols = ["channel", "n_valid", "missing_count", "mean", "sd", "min", "max", "median", "q1", "q3", "iqr", "unit"]
        present = [c for c in cols if c in descriptives[0]] + [c for c in descriptives[0] if c not in cols]
        ws_desc.append(present)
        for row in descriptives:
            ws_desc.append([row.get(c) if not isinstance(row.get(c), (list, dict)) else json.dumps(row.get(c)) for c in present])
    else:
        ws_desc.append(["Note"])
        ws_desc.append(["No descriptive EDA rows computed"])

    ws_corr = wb.create_sheet("Correlation_Pairs")
    corr_cols = ["channel_a", "channel_b", "coefficient", "method", "n_valid", "status"]
    ws_corr.append(corr_cols)
    for p_row in pairs:
        ws_corr.append([p_row.get(c) for c in corr_cols])

    ws_test = wb.create_sheet("Hypothesis_Tests")
    ws_test.append(["Parameter", "Value"])
    for k, v in stat_test.items():
        if k != "assumptions":
            ws_test.append([k, json.dumps(v) if isinstance(v, (dict, list)) else v])

    ws_assump = wb.create_sheet("Assumptions")
    ws_assump.append(["Diagnostic", "Details"])
    for k, v in dict(stat_test.get("assumptions") or {}).items():
        ws_assump.append([k, json.dumps(v) if isinstance(v, (dict, list)) else str(v)])

    wb.save(xlsx_path)

    # 3) Searchable PDF 1.4
    pdf_path = out_dir / "statistics_eda_report.pdf"
    pdf_lines = [
        f"Statistical & EDA Report | Run: {run_id}",
        "NOTICE: RESEARCH CLASSIFICATION ONLY - NOT FOR CLINICAL OR MEDICAL DIAGNOSIS",
        f"Raw SHA-256: {sha}",
        f"Metadata: {json.dumps(metadata, sort_keys=True)}",
        f"Provenance: {json.dumps(provenance, sort_keys=True)}",
        f"EDA Channels: {len(descriptives)} | Correlation Pairs: {len(pairs)}",
        f"Hypothesis Test Status: {stat_test.get('status', 'NOT_RUN')} | Design: {stat_test.get('design', 'none')}",
    ]
    if stat_test.get("status") == "ESTIMATED":
        pdf_lines.append(
            f"Test={stat_test.get('test_name')} stat={stat_test.get('statistic')} "
            f"p_raw={stat_test.get('p_raw')} p_adj={stat_test.get('p_adjusted')} "
            f"n={stat_test.get('effective_n')} effect={stat_test.get('effect_size')}"
        )
    elif stat_test.get("reason"):
        pdf_lines.append(f"Reason: {stat_test.get('reason')}")
    for row in descriptives[:12]:
        pdf_lines.append(
            f"CH {row.get('channel')}: mean={row.get('mean')} sd={row.get('sd')} "
            f"min={row.get('min')} max={row.get('max')} [{row.get('unit', unit)}]"
        )
    _write_searchable_pdf(pdf_path, pdf_lines)

    # 4) Offline Standalone HTML Report
    html_path = out_dir / "statistics_eda_report.html"
    desc_rows_html = "\n".join(
        f"<tr><td>{r.get('channel')}</td><td>{r.get('n_valid')}</td><td>{r.get('mean')}</td>"
        f"<td>{r.get('sd')}</td><td>{r.get('min')}</td><td>{r.get('max')}</td><td>{r.get('median')}</td><td>{r.get('iqr')}</td></tr>"
        for r in descriptives
    )
    html_doc = f"""<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>EEG32 Statistics &amp; EDA Report - {run_id}</title>
<style>body{{background:#0b0c0f;color:#f5f5f6;font-family:Segoe UI,sans-serif;padding:24px}}table{{border-collapse:collapse;width:100%;margin-top:12px}}th,td{{border:1px solid #30333c;padding:6px 8px;text-align:left;font-size:12px}}th{{background:#17191e}}.warn{{background:#2e2618;border:1px solid #e0af5a;padding:10px;border-radius:8px;margin-bottom:16px}}</style>
</head>
<body>
<h1>EEG32 Statistical Analysis &amp; EDA Report ({run_id})</h1>
<div class="warn"><strong>{RESEARCH_DISCLAIMER}</strong><br>Sensor-space correlation is statistical association only, NOT causal neural connectivity.</div>
<p><strong>Source SHA-256:</strong> <code>{sha}</code></p>
<p><strong>Metadata:</strong> <code>{json.dumps(metadata, sort_keys=True)}</code></p>
<h2>Hypothesis Test / ANOVA Summary</h2>
<pre>{json.dumps(stat_test, indent=2)}</pre>
<h2>Descriptive EDA ({len(descriptives)} Channels)</h2>
<table><thead><tr><th>Channel</th><th>n_valid</th><th>Mean</th><th>SD</th><th>Min</th><th>Max</th><th>Median</th><th>IQR</th></tr></thead>
<tbody>{desc_rows_html}</tbody></table>
</body></html>"""
    html_path.write_text(html_doc, encoding="utf-8")

    return {
        "csv_path": str(csv_path),
        "xlsx_path": str(xlsx_path),
        "pdf_path": str(pdf_path),
        "html_path": str(html_path),
    }
