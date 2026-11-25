from pathlib import Path
from zipfile import ZipFile

import mne
import numpy as np
import openpyxl
import pandas as pd
import pytest
from edfio import Bdf, BdfSignal, Edf, EdfSignal
from eeg_worker.batch import run_batch
from eeg_worker.batch_sources import scan_batch
from eeg_worker.importer import compute_sha256, import_recording
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.qeeg import execute, selected_spans
from eeg_worker.qeeg_spectral import band_table, estimate, reviewed_montage
from eeg_worker.research import execute as research
from eeg_worker.research_store import read_json
from scipy.signal import welch


def test_mne_density_and_power_match_independent_reference():
    rate = 128
    times = np.arange(6 * rate) / rate
    signal = 20 * np.sin(2 * np.pi * 10 * times) + 10 * np.sin(2 * np.pi * 6 * times)
    window, overlap, n_fft = 256, 128, 256
    density, frequency, counts = estimate(
        [(0, signal.size)],
        lambda a, b: signal[None, a:b],
        1,
        rate,
        window,
        overlap,
        n_fft,
        0.1,
        500,
    )
    independent_frequency, independent = welch(
        signal, rate, nperseg=window, noverlap=overlap, window="hann"
    )
    np.testing.assert_array_equal(frequency, independent_frequency)
    np.testing.assert_allclose(density[0], independent, rtol=1e-12, atol=1e-12)
    assert counts.tolist() == [5]
    rows = band_table(["Cz"], density, frequency, (1, 45), (1, 45), counts)
    alpha = next(row for row in rows if row["band"] == "Alpha")
    assert alpha["absolute_uv2"] == pytest.approx(200, abs=1e-10)
    assert alpha["relative_percent"] == pytest.approx(80, abs=1e-10)
    assert sum(row["relative_percent"] for row in rows) == pytest.approx(100, abs=1e-10)


def test_invalid_windows_zero_denominator_and_gamma():
    data = np.vstack([np.zeros(512), np.full(512, np.nan), np.full(512, 1000)])
    _, freq, counts = estimate(
        [(0, 512)], lambda a, b: data[:, a:b], 3, 128, 256, 128, 256, 0.1, 500
    )
    assert counts.tolist() == [0, 0, 0]
    rows = band_table(
        ["Cz"], np.zeros((1, len(freq))), freq, (1, 40), (1, 40), np.array([3])
    )
    assert rows[0]["relative_percent"] is None
    assert rows[-1]["absolute_uv2"] is None
    assert rows[-1]["status"] == "outside_passband"


def test_reviewed_template_blocks_unmapped_and_duplicate_positions():
    raw = mne.io.RawArray(
        np.zeros((5, 256)),
        mne.create_info(["Fp1", "Fp2", "O1", "O2", "Vendor5"], 128, "eeg"),
    )
    info, review = reviewed_montage(
        raw, raw.ch_names, {"standard": "standard_1020", "reviewer": "Reviewer"}
    )
    assert info is None and "Vendor5" in review["issue"]
    info, review = reviewed_montage(
        raw,
        raw.ch_names,
        {
            "standard": "standard_1020",
            "reviewer": "Reviewer",
            "aliases": {"Vendor5": "Fp1"},
        },
    )
    assert info is None and "Duplicate" in review["issue"]
    info, review = reviewed_montage(
        raw,
        raw.ch_names,
        {
            "standard": "standard_1020",
            "reviewer": "Reviewer",
            "aliases": {"Vendor5": "Cz"},
        },
    )
    assert info is not None and review["mapping"]["Vendor5"] == "Cz"


def write_sample(path, amplitude=1):
    rate = 128
    t = np.arange(10 * rate) / rate
    names = ["Fp1", "Fp2", "F7", "F8", "C3", "Cz", "C4", "T7", "T8", "O1", "O2", "EOG"]
    cls, signal_cls = (Bdf, BdfSignal) if path.suffix == ".bdf" else (Edf, EdfSignal)
    cls(
        [
            signal_cls(
                amplitude * (8 + index * 2) * np.sin(2 * np.pi * (9 + index / 2) * t),
                rate,
                label=channel,
                physical_dimension="uV",
                physical_range=(-150, 150),
            )
            for index, channel in enumerate(names)
        ]
    ).write(path)


def run_qeeg(request, output, selections, **overrides):
    return execute(
        {
            **request,
            "action": "run",
            "output": str(output),
            "selections": selections,
            "settings": {
                "montage": {
                    "standard": "standard_1020",
                    "reviewer": "Synthetic fixture review",
                }
            },
            **overrides,
        },
        lambda _: None,
    )


@pytest.mark.parametrize(("extension", "save_cleaned"), [("edf", True), ("bdf", False)])
def test_single_import_clean_qeeg_and_export(tmp_path, extension, save_cleaned):
    path = tmp_path / f"recording.{extension}"
    write_sample(path)
    imported = import_recording(
        path, tmp_path, "Synthetic P1", recording_id="rec-single"
    )
    prep = preprocess_recording(
        Path(imported["canonical_raw_path"]),
        tmp_path / "processed",
        "rec-single",
        save_cleaned=save_cleaned,
    )
    single = {
        "recording_id": "rec-single",
        "participant_id": "Synthetic P1",
        "session_id": "Synthetic S1",
        "source_hash": imported["sha256"],
        "processing_run_id": "run-single",
        "epochs_path": prep["epochs_fif_path"],
    }
    request = {"source": "single", "single": single}
    selection = [{"recording_id": "rec-single"}]
    inspect = execute({**request, "action": "inspect", **selection[0]}, None)
    assert inspect["montage"]["issue"]
    assert inspect["excluded"]["EOG"] == "auxiliary_or_reference"
    output = tmp_path / "qeeg"
    outcome = run_qeeg(request, output, selection)
    assert outcome["items"][0]["status"] == "MAPPED", outcome
    folder = output / "item-0"
    manifest = read_json(folder / "figure_manifest.json")
    assert set(manifest["artifacts"]) == {
        "scalp.png",
        "scalp.svg",
        "scalp.pdf",
        "preview.png",
        "band_power.csv",
        "band_power.parquet",
        "methods.json",
        "psd.parquet",
    }
    for name, digest in manifest["artifacts"].items():
        assert compute_sha256(folder / name) == digest
    table = pd.read_parquet(folder / "band_power.parquet")
    for panel in manifest["panels"]:
        rows = table.loc[table.band == panel["band"]].set_index("channel")
        np.testing.assert_array_equal(
            rows.loc[panel["channels"], panel["metric"]].to_numpy(), panel["values"]
        )
    assert set(table.loc[table.band == "Gamma"].status) == {"outside_passband"}
    assert execute({"action": "preview", "output": str(output), "item": 0}, None)["png"]
    assert run_qeeg(request, output, selection) == outcome
    missing = run_qeeg(request, tmp_path / "numeric", selection, settings={})
    assert missing["items"][0]["status"] == "NUMERIC_ONLY"
    assert compute_sha256(path) == imported["sha256"]


def test_completed_zip_pair_shared_scales_and_missing_timeline(tmp_path):
    directory = tmp_path / "source"
    directory.mkdir()
    before, after = directory / "pre.edf", directory / "post.edf"
    write_sample(before)
    write_sample(after, amplitude=1.5)
    archive = tmp_path / "pair.zip"
    with ZipFile(archive, "w") as zip_file:
        zip_file.write(before, "Pre/pre.edf")
        zip_file.write(after, "Post/post.edf")
    scan = scan_batch([archive])
    groups = scan["groups"]
    batch = run_batch(
        {
            "sources": scan["sources"],
            "signature": scan["signature"],
            "output": str(tmp_path / "batch"),
            "selections": [
                {
                    "id": group["id"],
                    "participant": "Synthetic-P1",
                    "study_group": "synthetic",
                    "visit": "pre" if group["selected"].endswith("pre.edf") else "post",
                    "selected": group["selected"],
                }
                for group in groups
            ],
        }
    )
    assert batch["succeeded"] == 2
    req = {"source": "batch", "path": batch["path"]}
    catalog = execute({**req, "action": "catalog"}, None)
    records = {row["session_id"]: row["recording_id"] for row in catalog["records"]}
    selections = [
        {"recording_id": records[session]} for session in ("ses-pre", "ses-post")
    ]
    path = tmp_path / "pair-maps"
    result = run_qeeg(req, path, selections, pair_reviewer="Checked synthetic pair")
    assert result["items"][0]["status"] == "MAPPED", result
    manifest = read_json(path / "item-0" / "figure_manifest.json")
    panels = {
        p["role"]: p
        for p in manifest["panels"]
        if p["band"] == "Alpha" and p["metric"] == "absolute_uv2"
    }
    assert panels["Before"]["limits"] == panels["After"]["limits"]
    delta = panels["After − Before"]
    assert delta["limits"][0] == -delta["limits"][1]
    np.testing.assert_allclose(
        delta["values"],
        np.subtract(panels["After"]["values"], panels["Before"]["values"]),
    )
    np.testing.assert_allclose(
        panels["After"]["values"],
        np.asarray(panels["Before"]["values"]) * 2.25,
        rtol=0.002,
    )
    unapproved = run_qeeg(
        req,
        tmp_path / "unapproved",
        [{**selections[0], "selection": {"condition": "Fake", "review_id": 1}}],
    )
    assert "REVIEW_REQUIRED" in unapproved["items"][0]["issue"]
    workspace = research(
        {
            "action": "create",
            "batch": batch["path"],
            "destination": str(tmp_path / "workspace"),
        }
    )["workspace"]
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(["Participant", "Start", "End", "Condition"])
    sheet.append(["Synthetic-P1", 0, 4, "Eyes open"])
    sheet.append(["Synthetic-P1", 5, 9, "Eyes closed"])
    workbook = tmp_path / "condition.xlsx"
    book.save(workbook)
    mapping = {
        "workbook": {"source": str(workbook)},
        "sheet": sheet.title,
        "participant_key": "Synthetic-P1",
        "columns": {"participant": "A", "start": "B", "end": "C", "condition": "D"},
        "labels": {"Eyes open": "Eyes open", "Eyes closed": "Eyes closed"},
        "join_evidence": "Reviewed synthetic roster",
        "timing": {
            "basis": "elapsed",
            "resolution_s": 0.01,
            "evidence": "Common synthetic clock",
        },
    }
    first = selections[0]["recording_id"]
    mapping["recording_id"] = first
    timeline = {
        "action": "timeline_review",
        "workspace": workspace,
        "mapping": mapping,
        "recording_id": first,
    }
    review = research(timeline)
    assert review["status"] == "READY_FOR_REVIEW", review
    approved = research(
        dict(
            timeline,
            decision="approve",
            token=review["token"],
            actor="QA",
            reason="Confirmed synthetic clock and labels",
        )
    )
    condition_source = {"source": "workspace", "path": workspace}
    condition_outputs = tmp_path / "condition-maps"
    condition_result = run_qeeg(
        condition_source,
        condition_outputs,
        [
            {
                "recording_id": first,
                "selection": {
                    "condition": "Eyes closed",
                    "review_id": approved["review_id"],
                },
            }
        ],
    )
    assert condition_result["items"][0]["status"] == "MAPPED", condition_result
    condition_manifest = read_json(
        condition_outputs / "item-0" / "figure_manifest.json"
    )
    evidence = condition_manifest["inputs"][0]
    assert evidence["eligible_sample_spans"] == [[640, 1152]]
    assert evidence["timeline_review"]["workbook_sha256"] == compute_sha256(workbook)
    assert evidence["identity"]["condition"] == "Eyes closed"
    assert selected_spans([(0, 8), (4, 12)], [(2, 9), (10, 12)], [(6, 8)]) == [
        (2, 6),
        (8, 9),
        (10, 12),
    ]
