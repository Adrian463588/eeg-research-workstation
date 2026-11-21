from pathlib import Path
from zipfile import ZipFile

import mne
import numpy as np
import openpyxl
import pandas as pd
import pytest
from eeg_worker.batch import _reviewed, run_batch
from eeg_worker.batch_sources import scan_batch
from eeg_worker.research import execute
from eeg_worker.research_analysis import _comparison, _infer
from eeg_worker.research_store import ResearchWorkspace, read_json
from scipy import stats


def test_reviewed_visit_requires_one_study_group_and_unique_visit():
    groups = [{"id": f"rec-{i}", "alternatives": [{"ref": str(i)}]} for i in (1, 2)]
    rows = [{"id": f"rec-{i}", "selected": str(i), "participant": "sub-01", "study_group": "control", "visit": visit}
            for i, visit in enumerate(("pre", "post"), 1)]
    assert [r["session"] for r in _reviewed({"selections": rows}, {"groups": groups})] == ["ses-pre", "ses-post"]
    rows[1]["visit"] = "pre"
    with pytest.raises(ValueError, match="at most one"):
        _reviewed({"selections": rows}, {"groups": groups})


def test_between_group_change_scores_match_scipy_with_participant_unit():
    pre, post = (9, 10, 12, 8, 10, 14), (10, 12, 16, 15, 20, 19)
    rows, included = [], []
    for subject, (before, after) in enumerate(zip(pre, post, strict=True)):
        participant = f"p{subject}"
        for visit, value in (("pre", before), ("post", after)):
            identity = {"recording_id": f"{subject}-{visit}", "participant_id": participant,
                        "study_group": "control" if subject < 3 else "experiment", "visit": visit}
            included.append(identity)
            rows.extend([{**identity, "channel": "Cz", "value": value}] * 30)
    frame = pd.DataFrame(rows).drop(columns=["study_group", "visit"])
    plan = {"design": "welch_t", "comparison_axis": "group_time", "channels": ["Cz"], "timeline_only": True,
            "covariates": [], "factors": [], "feature": "rms_uv", "unit": "uV", "reference_mean": None,
            "correction": "holm", "alpha": .05, "missing": "require_complete"}
    summary, levels, invalid, expected, _ = _comparison(plan, frame, included)
    measured = _infer({**plan, "conditions": levels}, summary, expected, invalid)[0]
    delta = np.subtract(post, pre)
    reference = stats.ttest_ind(delta[:3], delta[3:], equal_var=False)
    assert measured["effective_n"] == 6
    assert measured["p_raw"] == pytest.approx(reference.pvalue)
    assert abs(measured["statistic"]) == pytest.approx(abs(reference.statistic))


def test_full_experiment_archive_nine_intervals_and_pre_post(tmp_path: Path):
    samples = np.arange(1900)
    sources = []
    sheet_names = ["0000326A11", "0000327A11", "0000328A12"]
    remarks = ["Routine", "Closing eyes", "Opening eyes"] * 3
    for i, sheet in enumerate(sheet_names):
        signal = 20 * np.sin(2 * np.pi * (7 + i) * samples / 100)
        raw = mne.io.RawArray(np.stack([signal, 0.5 * signal]) * 1e-6,
                              mne.create_info(["Fp1-A1", "Fp2-A2"], 100, "eeg"), verbose=False)
        file = tmp_path / f"{sheet[:7]}_raw.fif"
        raw.save(file, verbose=False)
        sources.append(file)
    workbook = openpyxl.Workbook()
    workbook.remove(workbook.active)
    for sheet in sheet_names:
        table = workbook.create_sheet(sheet)
        table.append(["Remark", "Position (data points)", "Size (data points)", "fs", "Duration (seconds)"])
        for i, remark in enumerate(remarks):
            table.append([remark, 101 + i * 200, 200, 100, 2])
    book_path = tmp_path / "timeline.xlsx"
    workbook.save(book_path)
    archive = tmp_path / "study.zip"
    with ZipFile(archive, "w") as zipped:
        zipped.write(book_path, "timeline.xlsx")
        for i, source in enumerate(sources):
            zipped.write(source, f"acquisition/{i}/{sheet_names[i][:7]}.fif")
    scan = scan_batch([archive])
    measured = execute({"action": "experiment_overview", "sources": [str(archive)]})
    assert measured["validated_recordings"] == 3
    assert measured["workbooks"][0]["interval_rows"] == 27
    assert measured["workbooks"][0]["unique_candidates"] == 3
    selections = [{"id": row["id"], "selected": row["selected"], "participant": participant,
                   "study_group": "control", "visit": visit} for row, participant, visit in
                  zip(scan["groups"], ("sub-one", "sub-one", "sub-two"), ("pre", "post", "pre"), strict=True)]
    result = run_batch({"sources": scan["sources"], "signature": scan["signature"], "output": str(tmp_path / "batch"),
                        "selections": selections, "epoch_duration_s": 1})
    assert result["succeeded"] == 3, result
    ws = execute({"action": "create", "batch": result["path"], "destination": str(tmp_path / "study")})
    base = {"workspace": ws["workspace"]}
    score = {**base, "action": "clinical_score", "recording_id": ws["recordings"][0]["recording_id"]}
    assert execute(score)["entry"] is None
    entry = execute({**score, "score": "9", "score_unit": "points", "score_scale": "Synthetic scale",
                     "scale_direction": "higher means larger", "source": "QA protocol", "actor": "QA"})["entry"]
    assert entry["score"] == 9 and execute(score)["entry"] == entry
    export = {**base, "action": "experiment_export", "destination": str(tmp_path / "output"), "csv": True}
    with pytest.raises(ValueError, match="REVIEW_REQUIRED"):
        execute(export)
    execute({**base, "action": "qc", "recording_id": ws["recordings"][0]["recording_id"], "decision": "include",
             "actor": "QA", "reason": "Synthetic QC before timeline approval"})
    continuous = execute({**export, "scope": "recordings"})
    assert continuous["published_recordings"] == 1 and continuous["segment_count"] == 0
    first_publication = Path(continuous["path"])
    capture = next(first_publication.glob("group-control/visit-pre/P001/*/cleaned.parquet"))
    assert len(pd.read_parquet(capture)) == 1900
    assert read_json(capture.with_name("recording_manifest.json"))["condition_state"] == "UNASSIGNED"
    ref = {"source": str(archive), "member": "0:timeline.xlsx"}
    for row, sheet in zip(ws["recordings"], sheet_names, strict=True):
        rec = row["recording_id"]
        profile = execute({"action": "timeline_workbook", "sheet": sheet, "workbook": ref})["eeg32_profile"]
        assert profile["interval_count"] == 9
        mapping = {"recording_id": rec, "workbook": ref, "sheet": sheet, "columns": profile["columns"],
                   "last_row": profile["last_row"], "ending": "duration", "duration_unit": "samples",
                   "labels": {remark: remark for remark in remarks}, "join_evidence": "Exact test acquisition identifier",
                   "timing": {"basis": "samples", "sample_basis": "relative_one", "resolution_s": .01,
                              "evidence": "Test fixture was generated using the exact one-based sample grid."}}
        args = {**base, "action": "timeline_review", "mapping": mapping}
        preview = execute(args)
        assert preview["status"] == "READY_FOR_REVIEW", preview
        assert preview["interval_count"] == 9
        assert preview["intervals"][-1]["repetition"] == 3
        assert preview["intervals"][-1]["end_sample"] == 1900
        execute({**args, "token": preview["token"], "decision": "approve", "actor": "QA", "reason": "Synthetic exact boundaries"})
        execute({**base, "action": "qc", "recording_id": rec, "decision": "include", "actor": "QA", "reason": "Synthetic QC fixture"})
    outcome = execute(export)
    assert outcome["segment_count"] == outcome["published_segments"] == 27
    assert outcome["paired_participants"] == 1
    assert execute(export) == outcome
    root = Path(outcome["path"])
    first = next(root.glob("group-control/visit-pre/P001/*/segments/001"))
    meta = read_json(first / "segment_manifest.json")
    assert (meta["start_sample"], meta["end_sample"]) == (100, 300)
    table = pd.read_parquet(first / "cleaned.parquet")
    assert table["recording_sample"].tolist() == list(range(100, 300))
    assert table["segment_time_s"].iloc[0] == 0
    workspace = ResearchWorkspace(ws["workspace"])
    raw = mne.io.read_raw_fif(workspace.artifact(ws["recordings"][0]["recording_id"], "cleaned_raw.fif"), verbose=False)
    np.testing.assert_array_equal(table["eeg_Fp1-A1_uv"], raw.get_data(picks=["Fp1-A1"], start=100, stop=300, units="uV")[0])
    assert len(pd.read_csv(first / "cleaned.csv")) == len(table)
    features = pd.read_parquet(first / "features.parquet")
    assert features["window_start_sample"].min() >= 100 and features["window_end_sample"].max() <= 300
    from eeg_worker.trainer import train_model

    snapshot = execute({**base, "action": "experiment_training_dataset", "phases": ["Closing eyes", "Opening eyes"],
                        "output": str(tmp_path / "dataset")})
    assert snapshot["n_subjects"] == snapshot["n_folds"] == 2
    assert snapshot["audit"]["leakage_free"]
    model = train_model(Path(snapshot["manifest_path"]), tmp_path / "phase-model", algorithm="random_forest")
    assert model["target"] == "verified_experimental_phase"
    assert model["label_map"] == {"0": "Closing eyes", "1": "Opening eyes"}
    (first / "cleaned.csv").write_text("changed", encoding="utf-8")
    with pytest.raises(ValueError, match="artifacts changed"):
        execute(export)
