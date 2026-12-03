"""Sprint 16 Regression & TDD Contract: CLI snapshot signature fix, QEEG data/qeeg resolution & Batch QEEG snapshot."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
PYTHON = sys.executable


def test_cli_assistant_chat_handles_null_snapshot_and_use_rag_false(tmp_path: Path, monkeypatch) -> None:
    """Reproduce exact screenshot bug: payload contains snapshot=None and use_rag=False."""
    from eeg_worker import ai_assistant, cli

    called: dict[str, object] = {}

    def fake_grounded(**kwargs):
        called.update(kwargs)
        return {
            "status": "completed",
            "response_markdown": "Ok [EV-QEEG-ALPHA-ABS].",
            "cited_evidence_ids": ["EV-QEEG-ALPHA-ABS"],
            "violations": [],
            "repair_retried": False,
            "evidence_packet_sha256": "a" * 64,
        }

    monkeypatch.setattr(ai_assistant, "run_grounded_assistant", fake_grounded)
    payload_file = tmp_path / "chat_payload.json"
    payload_file.write_text(
        json.dumps(
            {
                "prompt": "Summarize signal quality",
                "evidence_packet": {
                    "schema_version": "1.0",
                    "evidence_packet_sha256": "a" * 64,
                    "scope": {"scope_key": "workspace"},
                    "refs": [],
                    "unavailable_sections": ["qeeg"],
                },
                "snapshot": None,
                "use_rag": False,
                "mode": "local",
                "model": "gemma4:e2b",
                "history": [],
                "consent_approved": False,
            }
        ),
        encoding="utf-8",
    )

    monkeypatch.setattr(sys, "argv", ["eeg_worker", "assistant-chat", "--payload-json", str(payload_file)])
    rc = cli.main()
    assert rc == 0
    assert "snapshot" not in called
    assert "use_rag" not in called
    assert called["prompt"] == "Summarize signal quality"


def test_resolve_snapshot_reads_real_data_qeeg_single_and_batch_and_skips_empty_stats(tmp_path: Path) -> None:
    from eeg_worker.evidence_adapter import (
        resolve_evidence_snapshot,
        validate_evidence_snapshot,
    )

    ws = tmp_path / "ws"
    qeeg_run = ws / "data" / "qeeg" / "qeeg-123"
    for idx, (pid, alpha_val, passband) in enumerate(
        [
            ("sub-01", 28.4, [1.0, 40.0]),
            ("sub-02", 35.6, [1.0, 40.0]),
            ("sub-03", 99.0, [1.0, 20.0]),  # incompatible passband must NOT be silently pooled
        ]
    ):
        item_dir = qeeg_run / f"item-{idx}"
        item_dir.mkdir(parents=True)
        pd.DataFrame(
            [
                {"band": "Delta", "channel": "Fp1", "absolute_uv2": 40.0, "relative_percent": 40.0},
                {"band": "Alpha", "channel": "Fp1", "absolute_uv2": alpha_val, "relative_percent": 32.0},
            ]
        ).to_csv(item_dir / "band_power.csv", index=False)
        (item_dir / "figure_manifest.json").write_text(
            json.dumps(
                {
                    "status": "MAPPED",
                    "inputs": [
                        {
                            "identity": {"recording_id": f"rec-{idx}", "participant_id": pid, "session_id": "ses-1"},
                            "processing": {"effective_passband_hz": passband, "reference_applied": "linked_ear"},
                            "montage": {"mapping": {"Fp1": "Fp1", "Fp2": "Fp2", "F3": "F3", "F4": "F4", "C3": "C3", "C4": "C4", "O1": "O1", "O2": "O2"}},
                        }
                    ],
                }
            ),
            encoding="utf-8",
        )
    (qeeg_run / "outcome.json").write_text(
        json.dumps(
            {
                "items": [
                    {"item": 0, "label": "sub-01 / ses-1", "status": "MAPPED"},
                    {"item": 1, "label": "sub-02 / ses-1", "status": "MAPPED"},
                    {"item": 2, "label": "sub-03 / ses-1", "status": "MAPPED"},
                    {"item": 3, "label": "sub-04 / ses-1", "status": "FAILED", "issue": "Montage missing"},
                ]
            }
        ),
        encoding="utf-8",
    )

    # 1) Single QEEG resolution + empty stats suppression
    snap_single = resolve_evidence_snapshot(
        workspace_root=ws,
        stage="preprocessed",
        recording_id="rec-0",
        participant_id="sub-01",
        qeeg_run_dir=qeeg_run,
        statistics_bundle={"effective_n": None, "statistic": None, "p_raw": None},
    )
    assert validate_evidence_snapshot(snap_single) == []
    feat_map = {f["id"]: f["value"] for f in snap_single["features"]}
    assert feat_map["EV-QEEG-ALPHA-ABS"] == 28.4
    assert "EV-STAT-N" not in feat_map
    assert "statistics" in snap_single["unavailable_sections"]

    # 2) Batch QEEG aggregation isolates incompatible passband sub-03 and FAILED sub-04
    snap_batch = resolve_evidence_snapshot(
        workspace_root=ws,
        stage="preprocessed",
        recording_id="batch:qeeg-123",
        qeeg_run_dir=qeeg_run,
        batch_mode=True,
    )
    assert validate_evidence_snapshot(snap_batch) == []
    b_map = {f["id"]: f["value"] for f in snap_batch["features"]}
    # Mean of compatible sub-01 (28.4) and sub-02 (35.6) = 32.0 (excluding sub-03 99.0!)
    assert b_map["EV-BATCH-POOLED-N"] == 2
    assert b_map["EV-BATCH-EXCLUDED-N"] == 2
    assert abs(float(b_map["EV-BATCH-ALPHA-MEAN"]) - 32.0) < 0.05


def test_cli_subprocess_real_argv_never_raises_snapshot_typeerror(tmp_path: Path) -> None:
    payload_file = tmp_path / "payload.json"
    payload_file.write_text(
        json.dumps(
            {
                "prompt": "Explain signal quality",
                "evidence_packet": {"scope": {"scope_key": "workspace"}, "refs": [], "unavailable_sections": ["qeeg"]},
                "snapshot": None,
                "use_rag": False,
                "mode": "local",
                "model": "gemma4:e2b",
                "base_url": "http://127.0.0.1:19999",
            }
        ),
        encoding="utf-8",
    )
    proc = subprocess.run(
        [PYTHON, "-m", "eeg_worker", "assistant-chat", "--payload-json", str(payload_file)],
        cwd=str(ROOT / "python"),
        capture_output=True,
        text=True,
        check=False,
        timeout=30,
    )
    assert "unexpected keyword argument 'snapshot'" not in proc.stderr
    assert "unexpected keyword argument 'snapshot'" not in proc.stdout


def test_normalize_local_path_accepts_windows_verbatim_prefix_and_rejects_unc(tmp_path: Path) -> None:
    import sys

    import pytest
    from eeg_worker.evidence_adapter import (
        _assert_safe_file_path,
        _normalize_local_path,
    )

    norm_local = _normalize_local_path(Path(r"\\?\D:\SEMESTER13\EEGPROJECT\data\raw\rec\file.edf"))
    assert str(norm_local).replace("\\", "/") == "D:/SEMESTER13/EEGPROJECT/data/raw/rec/file.edf"

    for unsafe in (
        Path(r"\\server\share\file.edf"),
        Path(r"\\?\UNC\server\share\file.edf"),
        Path(r"//server/share/file.edf"),
        Path(r"D:\workspace\..\secret.edf"),
    ):
        with pytest.raises(ValueError):
            _normalize_local_path(unsafe)

    if sys.platform.startswith("win"):
        sample = tmp_path / "sample.txt"
        sample.write_text("ok", encoding="utf-8")
        verbatim = Path(rf"\\?\{sample.resolve()}")
        resolved = _assert_safe_file_path(verbatim)
        assert resolved.is_file()
        assert not str(resolved).startswith("\\\\?\\")
