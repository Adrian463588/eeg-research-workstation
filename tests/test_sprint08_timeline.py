import json
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from zipfile import ZipFile

import mne
import numpy as np
import openpyxl
import pandas as pd
import pytest
from eeg_worker.batch import run_batch
from eeg_worker.batch_sources import scan_batch
from eeg_worker.importer import compute_sha256
from eeg_worker.research import execute
from eeg_worker.research_store import ResearchWorkspace
from eeg_worker.statistics import run_statistical_analysis
from eeg_worker.timeline import candidates
from eeg_worker.timeline_alignment import (
    calibrate,
    converter,
    observe_markers,
    sample_bounds,
)
from eeg_worker.timeline_signal import channel_statistics
from scipy import stats


def test_clock_rollover_samples_and_marker_residuals():
    signal = mne.io.RawArray(np.zeros((1, 4000)), mne.create_info(["Fp1"], 200, "eeg"), first_samp=10, verbose=False)
    signal.set_annotations(mne.Annotations([1, 5, 9], [0, 0, 0], ["F1", "F2", "F3"]))
    observed = observe_markers(signal)
    assert [r["sample"] for r in observed["markers"]] == [200, 1000, 1800]
    clock = converter({"basis": "clock", "timezone": "+07:00", "workbook_date": "2026-11-21",
                       "eeg_origin": "2026-11-21T23:59:59", "rollover": "next_day_if_before_origin"}, observed)
    assert clock("00:00:00.125") == pytest.approx(1.125)
    assert clock(datetime(2026, 11, 22, 0, 0, 1)) == 2
    assert converter({"basis": "samples", "sample_basis": "device_index"}, observed)("11") == .005
    assert converter({"basis": "elapsed", "numeric_unit": "excel_days"}, observed)(.5) == 43200
    assert sample_bounds(.006, .023, observed) == (2, 5)
    with pytest.raises(ValueError, match="OUT_OF_RANGE"):
        sample_bounds(7, 21, observed)
    settings = {"basis": "markers", "resolution_s": .005, "evidence": "Verified reference",
                "anchors": [{"source_time": x, "marker_id": i, "evidence": "Reviewed test anchor"}
                            for i, x in enumerate([(t - .2) / 1.001 for t in (1, 5, 9)])],
                "fit_drift": True}
    qc = calibrate(settings, observed, converter(settings, observed))
    assert qc["offset_s"] == pytest.approx(.2)
    assert qc["drift_ppm"] == pytest.approx(1000)
    settings["anchors"][1]["source_time"] = 5.4
    with pytest.raises(ValueError, match="residual|drift"):
        calibrate(settings, observed, converter(settings, observed))
    with pytest.raises(ValueError, match="verified anchor"):
        calibrate({**settings, "anchors": [], "fit_drift": False}, observed, converter(settings, observed))


def test_synchronous_statistics_32_channels_constant_and_parity():
    rng = np.random.default_rng(400)
    array = rng.normal(size=(32, 140))
    array[1] = array[0] * -.9 + rng.normal(scale=.1, size=140)
    array[-1] = 4
    channels = [f"Ch {i}" for i in range(32)]
    for method, ref in (("pearson", stats.pearsonr), ("spearman", stats.spearmanr)):
        measured = channel_statistics(array, channels, method)
        assert len(measured["matrix"]) == 32 and len(measured["pairs"]) == 496
        assert measured["invalid_channels"] == [channels[-1]]
        assert measured["matrix"][0][1] == pytest.approx(ref(array[0], array[1]).statistic)
        assert measured["matrix"][0][1] == measured["matrix"][1][0]
        assert measured["matrix"][-1][-1] is None
        assert measured["descriptives"][0]["sample_sd"] == pytest.approx(array[0].std(ddof=1))
        assert measured["descriptives"][0]["rms"] == pytest.approx(np.sqrt(np.mean(array[0] ** 2)))


def test_composite_sheet_names_match_only_complete_acquisition_tokens():
    record = {"participant_id": "P01", "session_id": "S01", "recording_id": "rec-0001", "source": "0:Folder/0012345.BDF"}
    work = SimpleNamespace(records={"rec-0001": record})
    assert candidates(work, "0012345 Group A")[0]["match_basis"] == "EXACT_ACQUISITION_TOKEN"
    assert candidates(work, "00123450 Group A") == []
    other = {**record, "recording_id": "rec-0002", "session_id": "S02"}
    assert len(candidates(SimpleNamespace(records={"rec-0001": record, "rec-0002": other}), "0012345 Group A")) == 2


def test_one_sample_inference_uses_participants_and_matches_scipy():
    values = [8.4, 9.3, 11.8, 12.2, 14.1]
    observations = [{"participant_id": f"P{i}", "condition": "Verified", "value": value}
                    for i, value in enumerate(values) for _ in range(10)]
    result = run_statistical_analysis(observations, design="one_sample_t", ref_mean=9.0)
    reference = stats.ttest_1samp(values, popmean=9.0)
    assert result["effective_n"] == len(values)
    assert result["statistic"] == pytest.approx(reference.statistic)
    assert result["p_raw"] == pytest.approx(reference.pvalue)
    assert result["ci_low"] == pytest.approx(reference.confidence_interval().low)


def test_recorded_stim_and_discontinuities_remain_distinct():
    samples = np.zeros((2, 2000))
    samples[1, 200:203] = 7
    raw = mne.io.RawArray(samples, mne.create_info(["EEG", "Status"], 200, ["eeg", "stim"]), verbose=False)
    raw.set_annotations(mne.Annotations([3.0], [0.5], ["BAD acquisition gap"]))
    observed = observe_markers(raw)
    assert observed["markers"][0]["source_type"] == "DEVICE_TRIGGER"
    assert observed["markers"][0]["code"] == "7"
    assert observed["markers"][0]["sample"] == 200
    assert observed["breaks"][0]["sample"] == 600
    with pytest.raises(ValueError, match="discontinuity"):
        sample_bounds(2, 4, observed)


def test_workbook_review_segments_manifest_and_scientific_export(tmp_path):
    signal = []
    times = np.arange(2400) / 100
    names = [f"EEG{index:02d}" for index in range(32)]
    for index in range(32):
        signal.append((12 + index / 10 + .04 * times) * np.sin(times * np.pi * (8 + index / 10) * 2) * 1e-6)
    raw = mne.io.RawArray(np.array(signal), mne.create_info(names, 100, "eeg"), verbose=False)
    raw.set_annotations(mne.Annotations([.5, 12.5], [0, 0], ["F1", "F2"]))
    file = tmp_path / "synthetic_raw.fif"
    raw.save(file, verbose=False)
    before = compute_sha256(file)
    workbook = tmp_path / "timeline.xlsx"
    book = openpyxl.Workbook()
    book.epoch = openpyxl.utils.datetime.CALENDAR_MAC_1904
    sheet = book.active
    sheet.title = "restricted-worksheet"
    sheet.append(["ID", "Start", "End", "Prompt", "Marker"])
    sheet.append(["private-person", 1.005, 11.01, "Private source label", "F1"])
    sheet.append(["other-person", 11.01, 22.005, "Second", "F2"])
    sheet_hidden = book.create_sheet("hidden")
    sheet_hidden.sheet_state = "hidden"
    book.save(workbook)
    original = compute_sha256(workbook)
    archive = tmp_path / "project.zip"
    with ZipFile(archive, "w") as zipped:
        zipped.write(file, "Cohort/synthetic_raw.fif")
        zipped.write(workbook, "Cohort/timeline.xlsx")
    inventory = execute({"action": "timeline_discover", "sources": [str(archive), str(workbook)]})
    assert inventory["projects"][0]["recording_groups"] == 1
    with ZipFile(tmp_path / "alternate.zip", "w") as alternate:
        alternate.write(file, "Cohort/synthetic_raw.fif")
    multiple = scan_batch([archive, tmp_path / "alternate.zip"])
    assert len(multiple["groups"]) == 2
    assert multiple["groups"][0]["participant"] != multiple["groups"][1]["participant"]
    ref = inventory["projects"][0]["workbooks"][0]
    scan = scan_batch([archive])
    group = scan["groups"][0]
    batch = run_batch({"sources": scan["sources"], "signature": scan["signature"], "output": str(tmp_path / "batches"),
                       "selections": [{"id": group["id"], "participant": "private-person", "selected": group["selected"]}]})
    state = execute({"action": "create", "batch": batch["path"], "destination": str(tmp_path / "workspaces")})
    workspace = state["workspace"]
    raw_req = {"workspace": workspace, "recording_id": group["id"]}
    observed = execute({**raw_req, "action": "timeline_markers"})
    assert [row["code"] for row in observed["markers"]] == ["F1", "F2"]
    inspected = execute({"action": "timeline_workbook", "workbook": ref, "sheet": sheet.title})
    assert inspected["epoch"].startswith("1904") and inspected["sheets"][1]["state"] == "hidden"
    mapping = {"workbook": ref, "sheet": sheet.title, "recording_id": group["id"], "participant_key": "private-person",
               "columns": {"participant": "A", "start": "B", "end": "C", "condition": "D", "marker": "E"},
               "labels": {"Private source label": "Reviewed condition"}, "join_evidence": "Synthetic subject roster",
               "timing": {"basis": "elapsed", "resolution_s": .01, "evidence": "Synthetic common sample clock"}}
    pending = execute({**raw_req, "action": "timeline_review", "mapping": {**mapping, "participant_key": "unknown"}})
    assert pending["status"] == "REVIEW_REQUIRED" and "UNMATCHED" in pending["errors"][0]["reason"]
    pending = execute({**raw_req, "action": "timeline_review", "mapping": mapping})
    interval = pending["intervals"][0]
    assert pending["status"] == "READY_FOR_REVIEW"
    assert (interval["start_sample"], interval["end_sample"]) == (101, 1101)
    with pytest.raises(ValueError, match="approve"):
        execute({**raw_req, "action": "timeline_signal", "scope": "interval", "source_row": 2})
    execute({**raw_req, "action": "qc", "decision": "include", "actor": "software QA", "reason": "Synthetic clean data"})
    unavailable = execute({**raw_req, "action": "run", "timeline_only": True, "design": "welch_t", "dpi": 72,
                           "hypothesis": "Unapproved timeline must yield no inference."})
    assert unavailable["inference"] and all(row["status"] == "NOT_ESTIMABLE" and row["p_raw"] is None
                                              for row in unavailable["inference"])
    reviewed = execute({**raw_req, "action": "timeline_review", "mapping": mapping, "decision": "approve",
                        "token": pending["token"], "actor": "software QA", "reason": "Checked synthetic mapping"})
    assert reviewed["status"] == "VERIFIED"
    timing_scope = {**raw_req, "scope": "condition", "condition": "Reviewed condition"}
    measured = execute({**timing_scope, "action": "timeline_signal"})
    assert measured["n_samples"] == 1000 and len(measured["pairs"]) == 496
    assert measured["segments"][0]["start_sample"] == 101
    exported = execute({**timing_scope, "action": "timeline_segments", "destination": str(tmp_path / "segments")})
    index = pd.read_parquet(Path(exported["path"]) / "segment_index.parquet")
    clipped = mne.io.read_raw_fif(Path(exported["path"]) / index.iloc[0]["filename"], verbose=False)
    source = ResearchWorkspace(workspace).artifact(group["id"], "cleaned_raw.fif")
    cleaned = mne.io.read_raw_fif(source, verbose=False)
    np.testing.assert_allclose(clipped.get_data(), cleaned.get_data(start=101, stop=1101))
    run = execute({**raw_req, "action": "run", "timeline_only": True, "dpi": 100,
                   "waveform": {"recording_id": group["id"], "scope": "condition", "condition": "Reviewed condition"}})
    destination = Path(workspace) / "runs" / run["run_id"] / "evidence"
    assert (destination / "within_recording_heatmap.svg").is_file()
    condition = pd.read_parquet(destination / "condition_intervals.parquet").iloc[0]
    assert condition["condition"] == "C001" and condition["start_sample"] == 101
    features = pd.read_parquet(destination / "retained_features.parquet")
    assert not features.empty and features["window_start_s"].min() >= 1.01
    assert features["window_end_s"].max() <= 11.01 and features["alignment_status"].eq("VERIFIED").all()
    assert "private-person" not in (destination / "condition_intervals.csv").read_text()
    assert "restricted-worksheet" not in (destination / "analysis_plan.json").read_text()
    manifest = json.loads((destination / "evidence_manifest.json").read_text(encoding="utf-8"))
    assert manifest["artifacts"]["events.tsv"] == compute_sha256(destination / "events.tsv")
    assert compute_sha256(file) == before and compute_sha256(workbook) == original
