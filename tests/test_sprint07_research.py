import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from scipy import signal, stats


def test_research_scan_review_privacy_and_integrity(tmp_path, synthetic_fif_file):
    from eeg_worker.batch import run_batch
    from eeg_worker.batch_sources import scan_batch
    from eeg_worker.research_store import ResearchWorkspace

    scan = scan_batch([synthetic_fif_file])
    batch = run_batch({"sources": scan["sources"], "signature": scan["signature"], "output": str(tmp_path / "batch"),
                       "selections": [{"id": scan["groups"][0]["id"], "participant": "restricted-id",
                                       "selected": scan["groups"][0]["selected"]}]})
    workspace = ResearchWorkspace.create(batch["path"], tmp_path / "research")
    assert workspace.overview()["counts"]["validated"] == 1
    assert workspace.overview()["counts"]["included"] == 0
    from eeg_worker.research import execute
    from eeg_worker.trainer import train_model

    request = {"action": "dataset_unlabeled", "workspace": str(workspace.root), "destination": str(tmp_path / "export")}
    with pytest.raises(ValueError, match="Include at least one"):
        execute(request)
    mapping = tmp_path / "study.tsv"
    mapping.write_text("subject\tsession_id\trecording_id\tcondition\tsource\n"
                       "restricted-id\tses-01\trec-0001\tBaseline\tApproved log\n", encoding="utf-8")
    args = {"file": str(mapping), "columns": {"participant_id": "subject"}}
    preview = workspace.metadata(args)
    assert preview["matched"] == 1 and not workspace.overview()["conditions"]
    workspace.metadata({**args, "token": preview["token"], "actor": "reviewer"})
    assert workspace.overview()["conditions"] == ["Baseline"]
    workspace.qc({"recording_id": "rec-0001", "decision": "include", "reason": "QC inspected", "actor": "reviewer"})
    assert workspace.overview()["counts"]["included"] == 1
    exported = execute(request)
    path = Path(exported["path"])
    dataset = json.loads((path / "dataset_manifest.json").read_text(encoding="utf-8"))
    assert dataset["supervision_status"] == "BLOCKED — LABELS REQUIRED"
    assert dataset["batch_manifest_sha256"] == workspace.config["source_hashes"]["batch"]
    recording = dataset["recordings"][0]
    assert np.load(path / recording["epochs_tensor_path"]).shape == tuple(recording["tensor_shape"])
    features = pd.read_parquet(path / recording["features_table_path"])
    assert not {"condition", "label", "protocol_stage", "source_hash"}.intersection(features.columns)
    assert features["participant_id"].unique().tolist() == ["P001"]
    assert len(features) == recording["feature_rows"]
    assert "restricted-id" not in json.dumps(dataset)
    with pytest.raises(ValueError, match="LABELS REQUIRED"):
        train_model(path / "dataset_manifest.json", tmp_path / "rejected_model")
    manifest = workspace.batch_dir / "batch_manifest.json"
    saved = json.loads(manifest.read_text(encoding="utf-8"))
    manifest.write_text(json.dumps({**saved, "extra": "changed"}), encoding="utf-8")
    with pytest.raises(ValueError, match="Batch manifest changed"):
        ResearchWorkspace(workspace.root)


@pytest.fixture(scope="module")
def reviewed_study(tmp_path_factory):
    import mne
    from eeg_worker.batch import run_batch
    from eeg_worker.batch_sources import scan_batch
    from eeg_worker.research import execute

    directory = tmp_path_factory.mktemp("sprint07")
    files = []
    samples = np.arange(1800) / 100
    segment = (samples // 6).astype(int)
    for i in range(5):
        amplitude = np.choose(segment, [11 + i, 15 + 1.6 * i, 20 + 1.4 * i + .3 * i**2])
        signals = np.stack([amplitude * np.sin(2 * np.pi * 10 * samples),
                            (1 + .1 * i) * amplitude * np.sin(2 * np.pi * 12 * samples),
                            (1.2 + .05 * i) * amplitude * np.sin(2 * np.pi * 7 * samples)]) * 1e-6
        raw = mne.io.RawArray(signals, mne.create_info(["Fp1-A1", "Fp2-A2", "Cz-A1"], 100, "eeg"), verbose=False)
        file = directory / f"test-{i}_raw.fif"
        raw.save(file, overwrite=True, verbose=False)
        files.append(file)
    scan = scan_batch(files)
    batch = run_batch({"sources": scan["sources"], "signature": scan["signature"], "output": str(directory / "batch"),
                       "selections": [{"id": group["id"], "selected": group["selected"], "participant": f"restricted-real-id-{i}"}
                                      for i, group in enumerate(scan["groups"])]})
    w = execute({"action": "create", "batch": batch["path"], "destination": str(directory / "workspaces")})
    base = {"workspace": w["workspace"]}
    execute({**base, "action": "qc_many", "recording_ids": [r["recording_id"] for r in w["recordings"]],
             "actor": "secret-reviewer", "reason": "private comment"})
    mapping = directory / "test.xlsx"
    rows = [{**{k: r[k] for k in ("participant_id", "session_id", "recording_id")},
             "condition": f"private-level-{j + 1}", "source": "restricted provenance text",
             "start_s": j * 6, "end_s": (j + 1) * 6, "timezone": "UTC", "timing_basis": "recording_relative_seconds"}
            for r in w["recordings"] for j in range(3)]
    pd.DataFrame(rows).to_excel(mapping, index=False)
    req = {**base, "action": "metadata", "file": str(mapping)}
    preview = execute(req)
    assert preview["matched"] == 15 and preview["error_count"] == 0
    execute({**req, "token": preview["token"], "actor": "secret-reviewer"})
    return directory, base, w, rows


def test_paired_inference_publication_replay_and_signoff(reviewed_study):
    from eeg_worker.importer import compute_sha256
    from eeg_worker.research import execute
    from statsmodels.stats.multitest import multipletests

    directory, base, _, _ = reviewed_study
    run = execute({**base, "action": "run", "design": "paired_t", "conditions": ["private-level-2", "private-level-1"],
                   "hypothesis": "private-study-question", "dpi": 100, "correction": "fdr_bh"})
    assert len(run["inference"]) == 3 and run["report_status"] == "DRAFT"
    published = Path(base["workspace"]) / "runs" / run["run_id"]
    evidence = published / "evidence"
    people = pd.read_csv(evidence / "participants.csv")
    for row in run["inference"]:
        channel = people[people["channel"] == row["channel"]].pivot(index="participant_id", columns="condition", values="value")
        expected = stats.ttest_rel(channel["C002"], channel["C001"])
        assert row["effective_n"] == 5 and row["statistic"] == pytest.approx(expected.statistic)
        assert row["p_raw"] == pytest.approx(expected.pvalue)
        assert row["ci_low"] == pytest.approx(expected.confidence_interval().low)
        assert row["effect_size"]["value"] == pytest.approx(expected.statistic / np.sqrt(5), abs=1e-5)
    expected = multipletests([r["p_raw"] for r in run["inference"]], method="fdr_bh")[1]
    assert [r["p_adjusted"] for r in run["inference"]] == pytest.approx(expected)
    manifest = json.loads((evidence / "evidence_manifest.json").read_text(encoding="utf-8"))
    assert len(manifest["figures"]) >= 4
    for figure in manifest["figures"]:
        assert figure["source_sha256"] == compute_sha256(evidence / figure["source"])
    preview = execute({**base, "run_id": run["run_id"], "action": "table", "name": "inference"})
    assert preview["total"] == 3
    preview = execute({**base, "run_id": run["run_id"], "action": "figure", "id": manifest["figures"][0]["id"]})
    assert preview["image"].startswith("data:image/png;base64,iVBOR")
    replay = json.loads((published / "replay.json").read_text(encoding="utf-8"))
    again = execute(replay)
    assert again["inference"] == run["inference"]
    assert compute_sha256(evidence / "participants.csv") == compute_sha256(
        published.parent / again["run_id"] / "evidence" / "participants.csv")
    shared = execute({**base, "run_id": run["run_id"], "action": "share", "destination": str(directory / "export")})
    pack = Path(shared["path"])
    reviews = pd.read_csv(pack / "qc_reviews.csv")
    assert len(reviews) >= 5 and reviews["reviewer"].str.startswith("RV").all()
    for file in pack.iterdir():
        data = file.read_bytes()
        assert all(term not in data for term in (b"restricted-real-id", b"secret-reviewer", b"private-level",
                                                 b"private-study-question", b"restricted provenance"))
        assert file.suffix not in {".sqlite", ".fif", ".bdf", ".edf"}
    reviewed = execute({**base, "run_id": run["run_id"], "action": "review_report", "decision": "REVIEW_REQUIRED",
                        "actor": "secret-reviewer", "reason": "QA report, not scientific sign-off",
                        "manifest_sha256": run["manifest_sha256"]})
    assert reviewed["report_status"] == "REVIEW_REQUIRED"
    assert compute_sha256(evidence / "evidence_manifest.json") == run["manifest_sha256"]
    (evidence / "inference.csv").write_text("bad", encoding="utf-8")
    with pytest.raises(ValueError, match="checksum changed"):
        execute({**base, "run_id": run["run_id"], "action": "share", "destination": str(directory / "export")})


def test_repeated_measures_and_incomplete_mapping(reviewed_study):
    from eeg_worker.research import execute
    from eeg_worker.research_analysis import analyze
    from eeg_worker.research_store import ResearchWorkspace
    from statsmodels.stats.anova import AnovaRM

    directory, base, w, mapping = reviewed_study
    design = {"design": "rm_anova", "conditions": ["private-level-1", "private-level-2", "private-level-3"],
              "hypothesis": "Change across reviewed periods.", "channels": ["Fp1-A1"]}
    result = analyze(ResearchWorkspace(base["workspace"]), design)
    reference = AnovaRM(result["participants"], "value", "participant_id", within=["condition"]).fit().anova_table.iloc[0]
    assert result["inference"][0]["effective_n"] == 5
    assert result["inference"][0]["statistic"] == pytest.approx(reference["F Value"])
    assert result["inference"][0]["p_raw"] == pytest.approx(reference["Pr > F"])
    file = directory / "partial.csv"
    pd.DataFrame([*mapping[:-1], mapping[0]]).to_csv(file, index=False)
    req = {**base, "action": "metadata", "file": str(file)}
    conflict = execute(req)
    assert conflict["error_count"] == 1
    with pytest.raises(ValueError, match="resolve its errors"):
        execute({**req, "token": conflict["token"], "actor": "test reviewer"})
    pd.DataFrame(mapping[:-1]).to_csv(file, index=False)
    preview = execute(req)
    execute({**req, "token": preview["token"], "actor": "test reviewer"})
    blocked = analyze(ResearchWorkspace(base["workspace"]), design)["inference"][0]
    assert blocked["status"] == "NOT_ESTIMABLE" and blocked["p_raw"] is None
    assert blocked["n_missing_participants"] == 1
    complete_cases = analyze(ResearchWorkspace(base["workspace"]), {**design, "missing": "complete_cases"})["inference"][0]
    assert complete_cases["status"] == "ESTIMATED" and complete_cases["effective_n"] == 4
    rec = w["recordings"][0]["recording_id"]
    points = execute({**base, "action": "trajectory", "recording_id": rec, "channel": "Fp1-A1", "feature": "rms_uv"})
    assert points["points"] and points["n_epochs"] == w["recordings"][0]["retained_epochs"]


def test_retained_rms_and_alpha_use_published_eeg(reviewed_study):
    import mne
    from eeg_worker.batch_analysis import cohort_correlations
    from eeg_worker.research_store import ResearchWorkspace

    _, base, w, _ = reviewed_study
    work = ResearchWorkspace(base["workspace"])
    recording = w["recordings"][0]["recording_id"]
    row = pd.read_parquet(work.artifact(recording, "features.parquet")).query(
        "channel == 'Fp1-A1' and epoch_index == 0").iloc[0]
    epochs = mne.read_epochs(work.artifact(recording, "epochs_clean-epo.fif"), verbose=False)
    uv = epochs.get_data(picks=["Fp1-A1"], units="uV")[0, 0]
    frequency, psd = signal.welch(uv, fs=epochs.info["sfreq"], nperseg=len(uv), noverlap=len(uv) // 2,
                                  window="hann_periodic", detrend="constant", scaling="density")
    alpha = (frequency >= 8) & (frequency <= 13)
    assert row["rms_uv"] == pytest.approx(np.sqrt(np.mean(uv**2)), rel=1e-6)
    assert row["alpha_abs_uv2"] == pytest.approx(np.trapezoid(psd[alpha], frequency[alpha]), rel=1e-6)
    values = pd.DataFrame({"participant_id": ["P1", "P2", "P3"] * 2, "channel": ["A"] * 3 + ["B"] * 3,
                           "rms_uv": [1, 2, 3, 1, 1, 1]})
    result = cohort_correlations(values, ["rms_uv"]).iloc[0]
    assert result.n_participants == 3 and pd.isna(result.pearson_r) and pd.isna(result.spearman_rho)


def test_failed_publication_never_exposes_partial_run(reviewed_study, monkeypatch):
    from eeg_worker import research_export
    from eeg_worker.research import execute

    _, base, _, _ = reviewed_study
    before = execute({**base, "action": "overview"})["runs"]

    def simulate_write_failure(stage, *_):
        stage.mkdir()
        (stage / "partial.csv").write_text("incomplete", encoding="utf-8")
        raise OSError("Injected write failure")

    monkeypatch.setattr(research_export, "build_pack", simulate_write_failure)
    with pytest.raises(OSError, match="Injected write failure"):
        execute({**base, "action": "run"})
    reopened = execute({**base, "action": "overview"})
    assert reopened["runs"] == before
    assert not list((Path(base["workspace"]) / "runs").glob(".analysis-*"))


def test_worker_termination_hides_staging_and_allows_retry(reviewed_study):
    from eeg_worker.research import execute

    _, base, _, _ = reviewed_study
    before = execute({**base, "action": "overview"})["runs"]
    program = """
import os
import sys
from eeg_worker import research_export
from eeg_worker.research import execute

def interrupt(stage, *_):
    stage.mkdir()
    (stage / 'interrupted.csv').write_text('partial export')
    os._exit(91)

research_export.build_pack = interrupt
execute({'workspace': sys.argv[1], 'action': 'run'})
"""
    env = {**os.environ, "PYTHONPATH": str(Path(__file__).resolve().parents[1] / "python")}
    worker = subprocess.run([sys.executable, "-c", program, base["workspace"]], env=env, check=False)
    assert worker.returncode == 91
    assert execute({**base, "action": "overview"})["runs"] == before
    assert list((Path(base["workspace"]) / "runs").glob(".analysis-*"))
    retried = execute({**base, "action": "run", "dpi": 72, "channels": ["Fp1-A1"]})
    assert retried["report_status"] == "DRAFT"
    assert execute({**base, "action": "overview"})["runs"] == [*before, retried["run_id"]]
