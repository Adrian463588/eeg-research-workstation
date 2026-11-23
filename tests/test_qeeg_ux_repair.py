"""Phase 5 regression & scientific parity tests for QEEG montage repair and interactive outputs."""

from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from eeg_worker.importer import import_recording
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.qeeg import execute
from eeg_worker.qeeg_explorer import channel_spectra_preview
from eeg_worker.research_store import read_json
from test_sprint12_qeeg import REVIEW, write_interactive_fixture

REAL_BDF = Path(r"D:\SEMESTER13\EEGPROJECT\TM EEG\PRE EKSPERIMEN\J8\EEG32BDFCase\0000815.BDF")


def _prepare_single(tmp_path: Path, bdf_or_edf: Path, rec_id: str, *, bandpass=False):
    imported = import_recording(bdf_or_edf, tmp_path / "store", "Sub-QA", recording_id=rec_id)
    config = (
        {"reref": "recorded", "bandpass_enabled": True, "l_freq_hz": 1.0, "h_freq_hz": 30.0, "notch_enabled": False}
        if bandpass
        else {"reref": "recorded", "bandpass_enabled": False, "notch_enabled": False}
    )
    prep = preprocess_recording(
        Path(imported["canonical_raw_path"]),
        tmp_path / "proc" / rec_id,
        rec_id,
        config=config,
        save_cleaned=True,
    )
    return {
        "source": "single",
        "single": {
            "recording_id": rec_id,
            "participant_id": "Sub-QA",
            "session_id": f"ses-{rec_id}",
            "source_hash": imported["sha256"],
            "processing_run_id": f"prep-{rec_id}",
            "raw_source": str(bdf_or_edf),
            "epochs_path": prep["epochs_fif_path"],
        },
    }


def test_panel_png_electrodes_shared_scale_log_power_and_psd_parity(tmp_path):
    raw_file = tmp_path / "synthetic_16ch.edf"
    write_interactive_fixture(raw_file)
    base_req = _prepare_single(tmp_path, raw_file, "rec-syn-01")

    ind_out = tmp_path / "qeeg-ind"
    res = execute(
        {
            **base_req,
            "action": "run",
            "output": str(ind_out),
            "selections": [{"recording_id": "rec-syn-01"}],
            "settings": {"montage": REVIEW, "log_power": True, "color_scale": "independent"},
        },
        lambda _: None,
    )
    assert res["items"][0]["status"] == "MAPPED"
    manifest = read_json(ind_out / "item-0" / "figure_manifest.json")

    # Core artifacts contract unchanged; panel PNG checksums reside safely in panel_artifacts
    assert "panel_artifacts" in manifest
    assert len(manifest["panel_artifacts"]) == len(manifest["panels"])
    assert all(
        0.0 <= pt["x_norm"] <= 1.0 and 0.0 <= pt["y_norm"] <= 1.0
        for pt in manifest["electrodes"]
    )
    assert len(manifest["electrodes"]) == 16

    preview = execute({"action": "preview", "output": str(ind_out), "item": 0}, None)
    assert preview["color_scale"] == "independent"
    assert set(preview["export_files"]) >= {"scalp.png", "scalp.svg", "scalp.pdf", "band_power.csv", "band_power.parquet"}
    assert all(p["png"] for p in preview["panels"])
    assert preview["montage_summary"]["mapped_count"] == 16
    assert preview["montage_summary"]["unmapped_count"] == 1
    assert set(preview["montage_summary"]["spatial_exclusions"]) == {"Add_lead1"}

    # Verify log power matches 10 * log10(abs_uv2) exactly and channel_spectra matches psd.parquet
    table = pd.read_parquet(ind_out / "item-0" / "band_power.parquet")
    alpha_row = table[(table.band == "Alpha") & (table.channel == "Fp1-A1")].iloc[0]
    assert alpha_row.log_power_db == pytest.approx(10.0 * np.log10(alpha_row.absolute_uv2), rel=1e-9)

    cs = preview["channel_spectra"]
    assert cs is not None
    direct_cs = channel_spectra_preview(ind_out / "item-0" / "psd.parquet")
    np.testing.assert_allclose(cs["channels"]["Fp1-A1"], direct_cs["channels"]["Fp1-A1"])

    # Shared color scale gives identical limits across bands for each metric
    shared_out = tmp_path / "qeeg-shared"
    execute(
        {
            **base_req,
            "action": "run",
            "output": str(shared_out),
            "selections": [{"recording_id": "rec-syn-01"}],
            "settings": {"montage": REVIEW, "log_power": True, "color_scale": "shared"},
        },
        lambda _: None,
    )
    shared_prev = execute({"action": "preview", "output": str(shared_out), "item": 0}, None)
    abs_limits = {tuple(p["limits"]) for p in shared_prev["panels"] if p["metric"] == "absolute_uv2"}
    assert len(abs_limits) == 1


@pytest.mark.skipif(not REAL_BDF.is_file(), reason="Real Contec 0000815.BDF corpus absent")
def test_real_0000815_bdf_subset_exclusion_gamma_unavailable_and_interval_recompute(tmp_path):
    base_req = _prepare_single(tmp_path, REAL_BDF, "rec-815", bandpass=True)

    # Confirm default digitized montage flags MONTAGE_REVIEW_REQUIRED with 16 recognized scalp labels
    insp = execute({**base_req, "action": "inspect", "recording_id": "rec-815", "montage": {}}, None)
    assert insp["montage"]["code"] == "MONTAGE_REVIEW_REQUIRED"
    assert sum(1 for row in insp["channel_details"] if row["site"]) == 16

    # Confirm reviewed 10-20 approves 16 sites, excludes Add_lead1..16, never invents Fz/Cz/Pz
    out_early = tmp_path / "qeeg-815-early"
    res_early = execute(
        {
            **base_req,
            "action": "run",
            "output": str(out_early),
            "selections": [{"recording_id": "rec-815", "selection": {"time_range_s": [0, 30]}}],
            "settings": {"montage": REVIEW, "log_power": True, "color_scale": "independent"},
        },
        lambda _: None,
    )
    assert res_early["items"][0]["status"] == "MAPPED"
    prev_early = execute({"action": "preview", "output": str(out_early), "item": 0}, None)
    summary = prev_early["montage_summary"]
    assert summary["mapped_count"] == 16
    assert summary["unmapped_count"] == 16
    assert "T7" in summary["mapping"].values() and "P8" in summary["mapping"].values()
    assert not any(site in summary["mapping"].values() for site in ("Fz", "Cz", "Pz"))
    assert all(ch.startswith("Add_lead") for ch in summary["spatial_exclusions"])

    # Gamma (30-45 Hz) exceeds 1-30 Hz passband -> must NOT have a mapped panel
    panel_bands = {p["band"] for p in prev_early["panels"]}
    assert {"Delta", "Theta", "Alpha", "Beta"}.issubset(panel_bands)
    assert "Gamma" not in panel_bands

    # Recompute over distinct time interval [30, 60] -> genuine different Alpha power + manifest SHA-256
    out_late = tmp_path / "qeeg-815-late"
    res_late = execute(
        {
            **base_req,
            "action": "run",
            "output": str(out_late),
            "selections": [{"recording_id": "rec-815", "selection": {"time_range_s": [30, 60]}}],
            "settings": {"montage": REVIEW, "log_power": True, "color_scale": "independent"},
        },
        lambda _: None,
    )
    assert res_late["items"][0]["status"] == "MAPPED"
    prev_late = execute({"action": "preview", "output": str(out_late), "item": 0}, None)
    assert prev_early["manifest_sha256"] != prev_late["manifest_sha256"]
    assert prev_early["time_range_s"] == [0.0, 30.0]
    assert prev_late["time_range_s"] == [30.0, 60.0]
    fp1_early = next(r["absolute_uv2"] for r in prev_early["rows"] if r["band"] == "Alpha" and r["channel"] == "Fp1-A1")
    fp1_late = next(r["absolute_uv2"] for r in prev_late["rows"] if r["band"] == "Alpha" and r["channel"] == "Fp1-A1")
    assert fp1_early != pytest.approx(fp1_late, rel=1e-6)
