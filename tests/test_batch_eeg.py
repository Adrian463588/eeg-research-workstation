from pathlib import Path
from zipfile import ZipFile

import pytest


def test_archive_scan_groups_alternates_and_ignores_nested(tmp_path):
    from eeg_worker.batch_sources import scan_batch, stage_recording_archive
    from eeg_worker.importer import compute_sha256

    source = tmp_path / "study.zip"
    with ZipFile(source, "w") as archive:
        archive.writestr("Study/A1/EEG32EDFCase/0001.EDF", b"edf")
        archive.writestr("Study/A1/EEG32BDFCase/0001.BDF", b"bdf")
        archive.writestr("Study/A1/nested.rar", b"ignored")
    scan = scan_batch([source])
    assert scan["member_count"] == 3
    assert len(scan["groups"]) == 1
    assert len(scan["groups"][0]["alternatives"]) == 2
    assert scan["groups"][0]["selected"] is None
    assert scan["ignored"] == {"nested_archive": 1}
    result = stage_recording_archive(source, tmp_path / "staged")
    assert result["archive_sha256"] == compute_sha256(source)
    assert sorted(Path(file["path"]).read_bytes() for file in result["extracted_files"]) == [b"bdf", b"edf"]
    assert len(list((tmp_path / "staged").rglob("*.*"))) == 2


@pytest.mark.parametrize("names", [["../outside.edf"], ["A/CON.edf"], ["A/A.edf", "a/a.EDF"]])
def test_archive_unsafe_entries_rejected(tmp_path, names):
    from eeg_worker.batch_sources import scan_batch, stage_recording_archive

    source = tmp_path / "study.zip"
    with ZipFile(source, "w") as archive:
        for name in names:
            archive.writestr(name, b"bytes")
    with pytest.raises(ValueError, match="Unsafe|collision"):
        scan_batch([source])
    with pytest.raises(ValueError, match="Unsafe|collision"):
        stage_recording_archive(source, tmp_path / "staged")
    assert not (tmp_path / "staged").exists()


def test_batch_continuous_epochs_features_and_resume(tmp_path, synthetic_fif_file):
    import json

    import pandas as pd
    from eeg_worker.batch import run_batch
    from eeg_worker.batch_sources import scan_batch

    scan = scan_batch([synthetic_fif_file])
    conf = {"sources": scan["sources"], "signature": scan["signature"], "output": str(tmp_path / "results"),
            "selections": [{"id": scan["groups"][0]["id"], "participant": "sub-test", "selected": scan["groups"][0]["selected"]}]}
    first = run_batch(conf)
    assert first["succeeded"] == 1
    root = Path(first["path"])
    recording = next(root.glob("participants/*/*/recording_manifest.json"))
    saved = json.loads(recording.read_text(encoding="utf-8"))
    assert (recording.parent / "cleaned_raw.fif").is_file()
    cohort = pd.read_parquet(root / "cohort" / "cohort_features.parquet")
    assert len(cohort) == saved["retained_epochs"] * len(saved["feature_channels"])
    assert set(cohort["source_hash"]) == {saved["source_hash"]}
    assert (cohort["window_end_s"] > cohort["window_start_s"]).all()
    resumed = run_batch({**conf, "resume": str(root)})
    assert resumed["succeeded"] == resumed["reused"] == 1
    assert resumed["cohort"] == first["cohort"]


def test_batch_fault_isolation_and_blocked_statistics(tmp_path):
    from conftest import make_synthetic_raw
    from eeg_worker.batch import run_batch
    from eeg_worker.batch_sources import scan_batch

    src = tmp_path / "study_in"
    (src / "A1").mkdir(parents=True)
    (src / "A2").mkdir(parents=True)
    make_synthetic_raw(duration_s=8.0, seed=11).save(src / "A1" / "01_raw.fif", verbose=False)
    (src / "A2" / "02_raw.fif").write_bytes(b"corrupt-fif-payload")

    scan = scan_batch([src])
    assert len(scan["groups"]) == 2
    res = run_batch(
        {
            "sources": scan["sources"],
            "signature": scan["signature"],
            "output": str(tmp_path / "out"),
            "selections": [
                {"id": g["id"], "participant": g["participant"], "selected": g["selected"]}
                for g in scan["groups"]
            ],
            "statistics": {"design": "welch_t", "feature": "rms_uv"},
        }
    )
    assert res["state"] == "COMPLETED_WITH_ERRORS"
    assert res["succeeded"] == 1
    assert res["failed"] == 1
    assert res["statistics"]["status"] == "BLOCKED"
    assert res["supervised_ml"]["status"] == "BLOCKED"
    assert res["cross_participant_waveform"]["status"] == "BLOCKED"
    exclusions = (Path(res["path"]) / "cohort" / "qc_exclusions.csv").read_text(encoding="utf-8")
    assert "rec-0002" in exclusions


def test_batch_verified_labels_fdr_and_aligned_waveform_correlation(tmp_path):
    import json

    import pandas as pd
    from conftest import make_synthetic_raw
    from eeg_worker.batch import run_batch
    from eeg_worker.batch_sources import scan_batch

    src = tmp_path / "cohort_in"
    for idx in range(1, 5):
        sub_dir = src / f"A{idx}"
        sub_dir.mkdir(parents=True)
        make_synthetic_raw(duration_s=8.0, seed=100 + idx, stress_mode=(idx > 2)).save(
            sub_dir / f"0{idx}_raw.fif", verbose=False
        )

    scan = scan_batch([src])
    selections = [
        {"id": g["id"], "participant": g["participant"], "selected": g["selected"]}
        for g in scan["groups"]
    ]

    bad_labels = tmp_path / "bad_labels.csv"
    pd.DataFrame(
        [{"participant_id": "sub-wrong", "recording_id": "rec-0001", "condition": "control"}]
    ).to_csv(bad_labels, index=False)
    with pytest.raises(ValueError, match="mismatched|unknown"):
        run_batch(
            {
                "sources": scan["sources"],
                "signature": scan["signature"],
                "output": str(tmp_path / "out_bad"),
                "labels_path": str(bad_labels),
                "selections": selections,
            }
        )

    labels_csv = tmp_path / "labels.csv"
    pd.DataFrame(
        [
            {
                "participant_id": g["participant"],
                "recording_id": g["id"],
                "condition": "control" if i < 2 else "stress",
                "alignment_group": "sync-session",
                "alignment_offset_s": "0.0",
            }
            for i, g in enumerate(scan["groups"])
        ]
    ).to_csv(labels_csv, index=False)

    res = run_batch(
        {
            "sources": scan["sources"],
            "signature": scan["signature"],
            "output": str(tmp_path / "out_ok"),
            "labels_path": str(labels_csv),
            "selections": selections,
            "statistics": {"design": "welch_t", "feature": "rms_uv"},
        }
    )
    assert res["state"] == "COMPLETED"
    assert res["succeeded"] == 4
    assert res["statistics"]["status"] == "ESTIMATED"
    assert res["supervised_ml"]["status"] == "READY_FOR_REVIEW"
    assert res["cross_participant_waveform"]["status"] == "ESTIMATED"
    assert res["cross_participant_waveform"]["recording_pairs"] == 6
    cohort = Path(res["path"]) / "cohort"
    tests_json = json.loads((cohort / "statistical_tests.json").read_text(encoding="utf-8"))
    assert any("p_fdr_across_channels" in item for item in tests_json)
    assert (cohort / "cross_participant_waveform_correlations.csv").is_file()


def test_verified_cross_participant_alignment_and_reference_test(tmp_path, synthetic_fif_file):
    import mne
    import pandas as pd
    from eeg_worker.batch import run_batch
    from eeg_worker.batch_sources import scan_batch

    raw = mne.io.read_raw_fif(synthetic_fif_file, preload=True, verbose=False)
    raw.apply_function(lambda signal: signal * 1.4, picks="eeg", verbose=False)
    second = tmp_path / "second_raw.fif"
    raw.save(second, verbose=False)
    scan = scan_batch([synthetic_fif_file, second])
    rows = [{"id": row["id"], "participant": row["participant"], "selected": row["selected"]} for row in scan["groups"]]
    mapping = tmp_path / "verified_alignment.csv"
    pd.DataFrame([{"participant_id": row["participant"], "recording_id": row["id"], "condition": "",
                   "alignment_group": "test-clock", "alignment_offset_s": 0}
                  for row in rows]).to_csv(mapping, index=False)
    result = run_batch({"sources": scan["sources"], "signature": scan["signature"], "selections": rows,
                        "output": str(tmp_path / "output"), "labels_path": str(mapping),
                        "statistics": {"design": "one_sample_t", "feature": "rms_uv", "reference_mean": 10}})
    assert result["succeeded"] == 2
    assert result["statistics"]["status"] == "ESTIMATED"
    assert result["cross_participant_waveform"]["recording_pairs"] == 1
    pairs = pd.read_csv(Path(result["path"]) / "cohort" / "cross_participant_waveform_correlations.csv")
    assert len(pairs) == 64
    assert (pairs["n_aligned_retained_samples"] == raw.n_times).all()
    same = pairs.loc[pairs["channel_a"] == pairs["channel_b"], "pearson_r"]
    assert (same > 0.9999).all()
