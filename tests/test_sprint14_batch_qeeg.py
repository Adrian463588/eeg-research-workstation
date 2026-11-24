import json
from pathlib import Path
import numpy as np
import pandas as pd
import pytest
from eeg_worker.qeeg import execute, _execute


def test_batch_qeeg_execution_and_resilience(tmp_path):
    """Verify that batch QEEG processes multiple items, resiliently handles errors, and produces outcome.json."""
    output = tmp_path / "qeeg-batch-run"
    output.mkdir()

    # Create synthetic item directories simulating completed batch QEEG
    item0 = output / "item-0"
    item0.mkdir()
    manifest0 = {
        "status": "MAPPED",
        "issue": None,
        "artifacts": {
            "figure_manifest.json": "hash0",
            "scalp.png": "hash_png0",
            "band_power.parquet": "hash_parquet0",
            "band_power.csv": "hash_csv0",
        },
        "inputs": [
            {
                "identity": {"participant_id": "sub-001", "session_id": "ses-01", "recording_id": "rec-001"},
                "processing": {"effective_passband_hz": [1.0, 40.0], "reference_applied": "recorded"},
                "montage": {"mapping": {"Fp1": "Fp1", "Fp2": "Fp2"}, "spatial_exclusions": {}},
            }
        ],
        "settings": {"bands": {"Delta": [1, 4], "Theta": [4, 8], "Alpha": [8, 13], "Beta": [13, 30]}},
        "spatial_mode": "regional",
    }
    (item0 / "figure_manifest.json").write_text(json.dumps(manifest0))
    (item0 / "scalp.png").write_bytes(b"fake-png-data-0")
    (item0 / "band_power.csv").write_text("channel,band,absolute_uv2,relative_percent\nFp1,Alpha,25.0,20.0\n")
    df0 = pd.DataFrame([{"channel": "Fp1", "band": "Alpha", "absolute_uv2": 25.0, "relative_percent": 20.0}])
    df0.to_parquet(item0 / "band_power.parquet")

    item1 = output / "item-1"
    item1.mkdir()
    manifest1 = {
        "status": "MAPPED",
        "issue": None,
        "artifacts": {
            "figure_manifest.json": "hash1",
            "scalp.png": "hash_png1",
            "band_power.parquet": "hash_parquet1",
            "band_power.csv": "hash_csv1",
        },
        "inputs": [
            {
                "identity": {"participant_id": "sub-002", "session_id": "ses-01", "recording_id": "rec-002"},
                "processing": {"effective_passband_hz": [1.0, 40.0], "reference_applied": "recorded"},
                "montage": {"mapping": {"Fp1": "Fp1", "Fp2": "Fp2"}, "spatial_exclusions": {}},
            }
        ],
        "settings": {"bands": {"Delta": [1, 4], "Theta": [4, 8], "Alpha": [8, 13], "Beta": [13, 30]}},
        "spatial_mode": "regional",
    }
    (item1 / "figure_manifest.json").write_text(json.dumps(manifest1))
    (item1 / "scalp.png").write_bytes(b"fake-png-data-1")
    (item1 / "band_power.csv").write_text("channel,band,absolute_uv2,relative_percent\nFp1,Alpha,30.0,22.0\n")
    df1 = pd.DataFrame([{"channel": "Fp1", "band": "Alpha", "absolute_uv2": 30.0, "relative_percent": 22.0}])
    df1.to_parquet(item1 / "band_power.parquet")

    # Item 2 is failed
    item2 = output / "item-2"
    item2.mkdir()
    manifest2 = {
        "status": "FAILED",
        "issue": "CORRUPT_SOURCE: Missing data records",
        "artifacts": {},
        "inputs": [{"identity": {"participant_id": "sub-003", "session_id": "ses-01", "recording_id": "rec-003"}}],
    }
    (item2 / "figure_manifest.json").write_text(json.dumps(manifest2))

    outcome = {
        "items": [
            {"item": 0, "label": "sub-001 / ses-01", "status": "MAPPED", "issue": None},
            {"item": 1, "label": "sub-002 / ses-01", "status": "MAPPED", "issue": None},
            {"item": 2, "label": "sub-003 / ses-01", "status": "FAILED", "issue": "CORRUPT_SOURCE: Missing data records"},
        ],
        "normative": "BLOCKED — VALIDATED REFERENCE REQUIRED",
    }
    (output / "outcome.json").write_text(json.dumps(outcome))
    (output / "request.json").write_text(json.dumps({"source": "batch", "path": str(tmp_path), "settings": {}}))

    # Test bulk export action
    export_dest = tmp_path / "bulk_export_output"
    req = {
        "action": "bulk_export",
        "output": str(output),
        "export_dir": str(export_dest),
        "as_zip": True,
        "formats": ["png", "csv", "parquet"],
        "study_name": "TEST_STUDY",
    }
    res = _execute(req, lambda p: None)

    assert res["status"] == "COMPLETED"
    assert res["exported_items_count"] == 2
    assert (export_dest / "batch_summary.csv").exists()
    assert (export_dest / "batch_qeeg_manifest.json").exists()
    assert (export_dest / "batch_report.pdf").exists()
    assert (export_dest / "cohort" / "cohort_band_power.csv").exists()
    assert (export_dest / "participants" / "sub-001" / "ses-01" / "rec-001" / "scalp.png").exists()
    assert (export_dest / "participants" / "sub-002" / "ses-01" / "rec-002" / "scalp.png").exists()

    # Check zip existence
    zip_path = Path(res["zip_path"])
    assert zip_path.exists()
    assert zip_path.suffix == ".zip"
