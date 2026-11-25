import json
import os
import subprocess
from pathlib import Path
from zipfile import ZipFile

import mne
import numpy as np
import pytest
from edfio import Bdf, BdfSignal, Edf, EdfSignal
from eeg_worker.batch import run_batch
from eeg_worker.batch_sources import scan_batch, stage_recording_archive
from eeg_worker.experiment import overview
from eeg_worker.importer import (
    ImportValidationError,
    compute_sha256,
    import_recording,
    inspect_edf_header_summary,
    probe_recording,
    save_partial_recording,
)
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.qeeg import execute as execute_qeeg
from test_sprint11_qeeg import write_sample


def write_eeg32(path, amplitude=1):
    seconds = np.arange(2400) / 200
    wave = amplitude * (
        22 * np.sin(2 * np.pi * 10 * seconds) + 8 * np.sin(2 * np.pi * 3 * seconds)
    )
    container, signal = (Bdf, BdfSignal) if path.suffix == ".bdf" else (Edf, EdfSignal)
    container(
        [
            signal(
                wave * (1 + i / 100),
                200,
                label=f"EEG{i:02d}",
                physical_dimension="uV",
                physical_range=(-120, 120),
            )
            for i in range(32)
        ]
    ).write(path)
    return wave


def overwrite_field(original, offset, width, value):
    encoded = str(value).encode("ascii").ljust(width)
    assert len(encoded) == width
    return original[:offset] + encoded + original[offset + width :]


@pytest.mark.parametrize("extension", ["edf", "bdf"])
def test_reviewable_shortfall_is_never_canonical(tmp_path, extension):
    source = tmp_path / f"source.{extension}"
    write_sample(source)
    original = source.read_bytes()
    source.write_bytes(original[:236] + b"11      " + original[244:] + b"\x00")
    probe = probe_recording(source)
    assert not probe["supported"]
    assert probe["source_integrity"]["status"] == "RECOVERABLE_PARTIAL"
    assert probe["source_integrity"]["trailing_bytes"] == 1
    assert probe["source_integrity"]["validated_duration_s"] == 10
    assert probe["source_integrity"]["missing_interval_s"] == [10, 11]
    with pytest.raises(ImportValidationError):
        import_recording(source, tmp_path / "workspace", "Fixture")
    with pytest.raises(ImportValidationError, match="changed"):
        save_partial_recording(
            source, tmp_path / "workspace", "0" * 64, "Fixture reviewer"
        )
    assert not (tmp_path / "workspace").exists()
    digest = compute_sha256(source)
    saved = save_partial_recording(
        source, tmp_path / "workspace", digest, "Fixture reviewer"
    )
    assert saved["incomplete"] and not saved["canonical"]
    assert saved["source_sha256"] == compute_sha256(source) == digest
    assert saved["artifact_sha256"] == compute_sha256(Path(saved["fif_path"]))
    assert (
        probe_recording(Path(saved["fif_path"]))["error_code"] == "PARTIAL_REVIEW_ONLY"
    )
    with pytest.raises(ImportValidationError, match="incomplete-source"):
        preprocess_recording(Path(saved["fif_path"]), tmp_path / "processing", "fixture")
    assert not (tmp_path / "processing").exists()
    recovered = mne.io.read_raw_fif(saved["fif_path"], verbose=False)
    loader = mne.io.read_raw_bdf if extension == "bdf" else mne.io.read_raw_edf
    with pytest.warns(RuntimeWarning, match="Number of records"):
        original_decoded = loader(source, preload=True, verbose=False)
    np.testing.assert_allclose(
        recovered.get_data(), original_decoded.get_data(), rtol=1e-12, atol=1e-15
    )
    assert not (tmp_path / "workspace" / "raw").exists()


@pytest.mark.parametrize("extension", ["edf", "bdf"])
def test_eeg32_canonical_encoding_calibration_unknown_and_truncated(
    tmp_path, extension
):
    source = tmp_path / f"study.{extension}"
    wave = write_eeg32(source)
    payload = source.read_bytes()
    normal = probe_recording(source)
    assert normal["source_integrity"]["status"] == "VALID"
    assert normal["source_integrity"]["record_bytes"] == 32 * 200 * (
        3 if extension == "bdf" else 2
    )
    unknown = tmp_path / f"unknown.{extension}"
    unknown.write_bytes(overwrite_field(payload, 236, 8, -1))
    probe = probe_recording(unknown)
    assert (
        probe["supported"] and probe["source_integrity"]["declared_duration_s"] is None
    )
    loader = mne.io.read_raw_bdf if extension == "bdf" else mne.io.read_raw_edf
    with pytest.warns(RuntimeWarning, match="Number of records"):
        assert loader(unknown, verbose=False).n_times == 2400
    canonical = import_recording(source, tmp_path / "output", "Fixture")
    assert (
        canonical["sha256"]
        == compute_sha256(source)
        == compute_sha256(Path(canonical["raw_copy_path"]))
    )
    raw = mne.io.read_raw_fif(canonical["canonical_raw_path"], verbose=False)
    assert raw.n_times == 2400 and len(raw.ch_names) == 32 and raw.info["sfreq"] == 200
    np.testing.assert_allclose(raw.get_data(picks=[0], units="uV")[0], wave, atol=0.004)
    truncated = tmp_path / f"truncated.{extension}"
    truncated.write_bytes(payload[:-1])
    integrity = probe_recording(truncated)["source_integrity"]
    assert integrity["status"] == "RECOVERABLE_PARTIAL"
    assert integrity["missing_interval_s"] == [11, 12]
    assert integrity["trailing_bytes"] == integrity["record_bytes"] - 1
    truncated.write_bytes(payload + b"\x80")
    assert (
        probe_recording(truncated)["source_integrity"]["status"]
        == "CORRUPT_UNSUPPORTED"
    )
    mislabeled = tmp_path / ("wrong.edf" if extension == "bdf" else "wrong.bdf")
    mislabeled.write_bytes(payload)
    assert probe_recording(mislabeled)["error_code"] == "FORMAT_MISMATCH"
    assert probe_recording(mislabeled)["format"] == extension


def test_malformed_header_calibration_and_payload_fail_closed(tmp_path):
    source = tmp_path / "source.edf"
    write_eeg32(source)
    payload = source.read_bytes()
    for corrupted in (
        b"",
        b"NOT_IEEE" + payload[8:],
        overwrite_field(payload, 184, 8, 256),
        overwrite_field(payload, 256 + 216 * 32, 8, 0),
        overwrite_field(payload, 256 + 104 * 32, 8, "120"),
        overwrite_field(payload, 256 + 120 * 32, 8, -65536),
        overwrite_field(payload, 256, 16, ""),
        overwrite_field(payload, 192, 44, "EDF+D"),
    ):
        source.write_bytes(corrupted)
        probe = probe_recording(source)
        assert (
            not probe["supported"]
            and probe["source_integrity"]["status"] == "CORRUPT_UNSUPPORTED"
        )
    header_size = int(payload[184:192])
    zero = payload[:header_size] + bytes(len(payload) - header_size)
    zero = overwrite_field(
        overwrite_field(zero, 256 + 120 * 32, 8, -100), 256 + 128 * 32, 8, 100
    )
    source.write_bytes(zero)
    assert probe_recording(source)["supported"]
    altered = (
        zero[:header_size]
        + (200).to_bytes(2, "little", signed=True)
        + zero[header_size + 2 :]
    )
    source.write_bytes(altered)
    rejected = probe_recording(source)
    assert (
        not rejected["supported"]
        and "outside its declared digital" in rejected["message"]
    )


@pytest.mark.parametrize("container", ["folder", "zip", "rar"])
def test_batch_and_single_share_integrity_and_stage_exact_bytes(tmp_path, container):
    source = tmp_path / "members"
    (source / "A").mkdir(parents=True)
    (source / "B").mkdir()
    files = [
        source / "A/record.edf",
        source / "A/record.bdf",
        source / "B/incomplete.bdf",
    ]
    for file, amplitude in zip(files, [1, 1, 0.8], strict=True):
        write_eeg32(file, amplitude)
    files[-1].write_bytes(overwrite_field(files[-1].read_bytes(), 236, 8, 13) + b"\x00")
    selected_source = source
    if container == "zip":
        selected_source = tmp_path / "study.zip"
        with ZipFile(selected_source, "w") as archive:
            for file in files:
                archive.write(file, file.relative_to(source).as_posix())
    elif container == "rar":
        rar = (
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "WinRAR/Rar.exe"
        )
        if not rar.is_file():
            pytest.skip("The test RAR creation CLI is unavailable.")
        selected_source = tmp_path / "study.rar"
        subprocess.run(
            [str(rar), "a", "-idq", "-m0", str(selected_source), "A", "B"],
            cwd=source,
            check=True,
        )
    if container != "folder":
        staged = stage_recording_archive(selected_source, tmp_path / "staged")
        assert staged["archive_sha256"] == compute_sha256(selected_source)
        for entry in staged["extracted_files"]:
            assert entry["sha256"] == compute_sha256(source / entry["relative_entry"])
    scan = scan_batch([selected_source])
    assert len(scan["groups"]) == 2 and len(scan["groups"][0]["alternatives"]) == 2
    selections = [
        {
            "id": group["id"],
            "participant": group["participant"],
            "selected": next(
                a["ref"] for a in group["alternatives"] if a["path"].endswith(".bdf")
            ),
        }
        for group in scan["groups"]
    ]
    result = run_batch(
        {
            "sources": scan["sources"],
            "signature": scan["signature"],
            "output": str(tmp_path / "batch"),
            "selections": selections,
        }
    )
    assert (result["succeeded"], result["failed"]) == (1, 1)
    assert (
        result["records"][1]["source_integrity"]
        == probe_recording(files[-1])["source_integrity"]
    )
    manifest_path = next(
        Path(result["path"]).glob("participants/*/*/recording_manifest.json")
    )
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest["source_hash"] == compute_sha256(files[1])
    assert manifest["source_integrity"]["status"] == "VALID"


def test_approved_partial_import_preprocesses_and_gates_qeeg_to_verified_tail(tmp_path):
    source = tmp_path / "partial_study.bdf"
    write_sample(source)
    raw_bytes = source.read_bytes()
    source.write_bytes(overwrite_field(raw_bytes, 236, 8, 11) + b"\x00")
    digest = compute_sha256(source)

    assert inspect_edf_header_summary(source)["integrity_status"] == "RECOVERABLE_PARTIAL"
    with pytest.raises(ImportValidationError):
        import_recording(source, tmp_path / "ws0", "Sub01")
    with pytest.raises(ImportValidationError, match="reviewer"):
        import_recording(source, tmp_path / "ws0", "Sub01", allow_partial=True, partial_reviewer="  ")
    with pytest.raises(ImportValidationError, match="changed since probing"):
        import_recording(
            source,
            tmp_path / "ws0",
            "Sub01",
            allow_partial=True,
            partial_reviewer="Dr. QA",
            expected_sha256="0" * 64,
        )

    ws = tmp_path / "ws"
    imported = import_recording(
        source,
        ws,
        "Sub01",
        recording_id="rec-partial-1",
        allow_partial=True,
        partial_reviewer="Dr. QA",
        expected_sha256=digest,
    )
    assert imported["sha256"] == compute_sha256(source) == digest
    assert imported["sha256"] == compute_sha256(Path(imported["raw_copy_path"]))
    assert imported["duration_s"] == pytest.approx(10.0)
    assert imported["source_integrity"]["incomplete"] is True
    assert imported["source_integrity"]["approved_partial"] is True
    assert imported["source_integrity"]["reviewer"] == "Dr. QA"
    assert imported["source_integrity"]["missing_interval_s"] == [10.0, 11.0]

    review_path = Path(imported["canonical_raw_path"]).parent / "partial_import_review.json"
    assert review_path.is_file()
    review_json = json.loads(review_path.read_text(encoding="utf-8"))
    assert review_json["incomplete"] is True and review_json["approved_partial"] is True
    assert review_json["reviewer"] == "Dr. QA"

    run_dir = ws / "processed" / "rec-partial-1" / "run-1"
    prep = preprocess_recording(
        Path(imported["canonical_raw_path"]),
        run_dir,
        "rec-partial-1",
        config={"reref": "recorded", "bandpass_enabled": False, "notch_enabled": False},
        save_cleaned=True,
    )
    assert prep["qc_summary"]["qc_passed"] is True

    sample_channels = ["Fp1", "Fp2", "F7", "F8", "C3", "Cz", "C4", "T7", "T8", "O1", "O2"]
    montage = {
        "standard": "standard_1020",
        "allow_subset": True,
        "reviewer": "Dr. QA",
    }
    single_payload = {
        "recording_id": "rec-partial-1",
        "session_id": "ses-01",
        "participant_id": "Sub01",
        "source_hash": digest,
        "processing_run_id": "run-1",
        "raw_source": str(imported["raw_copy_path"]),
        "epochs_path": prep["epochs_fif_path"],
    }
    qeeg_ok = execute_qeeg(
        {
            "source": "single",
            "single": single_payload,
            "action": "run",
            "output": str(tmp_path / "qeeg-ok"),
            "settings": {"montage": montage},
            "selections": [{"recording_id": "rec-partial-1", "selection": {"time_range_s": [0, 8], "channels": sample_channels}}],
        },
        lambda _: None,
    )
    assert qeeg_ok["items"][0]["status"] == "MAPPED"
    fig_manifest = json.loads((tmp_path / "qeeg-ok" / "item-0" / "figure_manifest.json").read_text(encoding="utf-8"))
    assert fig_manifest["incomplete_source"] is True
    assert fig_manifest["inputs"][0]["source_integrity"]["approved_partial"] is True

    qeeg_tail = execute_qeeg(
        {
            "source": "single",
            "single": single_payload,
            "action": "run",
            "output": str(tmp_path / "qeeg-tail"),
            "settings": {"montage": montage},
            "selections": [{"recording_id": "rec-partial-1", "selection": {"time_range_s": [8, 11], "channels": sample_channels}}],
        },
        lambda _: None,
    )
    assert qeeg_tail["items"][0]["status"] == "FAILED"
    assert "inside the cleaned recording" in qeeg_tail["items"][0]["issue"]


def test_corrupt_unsupported_header_only_and_bad_cal_rejected_even_when_allow_partial(tmp_path):
    valid = tmp_path / "valid.edf"
    write_eeg32(valid)
    raw_bytes = valid.read_bytes()

    header_only = tmp_path / "header_only.edf"
    header_only.write_bytes(raw_bytes[:256])
    assert inspect_edf_header_summary(header_only)["integrity_status"] == "CORRUPT_UNSUPPORTED"
    with pytest.raises(ImportValidationError):
        import_recording(header_only, tmp_path / "ws", "SubBad", allow_partial=True, partial_reviewer="Dr. QA")

    bad_sig = tmp_path / "bad_sig.bdf"
    bad_sig.write_bytes(b"NOT_BDF!" + raw_bytes[8:])
    assert inspect_edf_header_summary(bad_sig)["integrity_status"] == "CORRUPT_UNSUPPORTED"
    with pytest.raises(ImportValidationError):
        import_recording(bad_sig, tmp_path / "ws2", "SubBad", allow_partial=True, partial_reviewer="Dr. QA")


@pytest.mark.parametrize("container", ["folder", "zip", "rar"])
def test_approved_partial_batch_publishes_incomplete_and_isolates_corrupt(tmp_path, container):
    src_dir = tmp_path / "study_src"
    for folder in ("A", "B", "C"):
        (src_dir / folder).mkdir(parents=True)
    valid_bdf = src_dir / "A" / "subA.bdf"
    partial_bdf = src_dir / "B" / "subB.bdf"
    corrupt_edf = src_dir / "C" / "subC.edf"
    write_eeg32(valid_bdf, 1.0)
    write_eeg32(partial_bdf, 0.9)
    partial_bdf.write_bytes(overwrite_field(partial_bdf.read_bytes(), 236, 8, 15) + b"\x00")
    write_eeg32(corrupt_edf, 1.0)
    corrupt_edf.write_bytes(corrupt_edf.read_bytes()[:256])

    target_src: Path = src_dir
    if container == "zip":
        target_src = tmp_path / "study.zip"
        with ZipFile(target_src, "w") as zf:
            for item in (valid_bdf, partial_bdf, corrupt_edf):
                zf.write(item, item.relative_to(src_dir).as_posix())
    elif container == "rar":
        rar = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "WinRAR/Rar.exe"
        if not rar.is_file():
            pytest.skip("The test RAR creation CLI is unavailable.")
        target_src = tmp_path / "study.rar"
        subprocess.run([str(rar), "a", "-idq", "-m0", str(target_src), "A", "B", "C"], cwd=src_dir, check=True)

    scan = scan_batch([target_src])
    if container == "folder":
        by_folder = {row["folder"]: row for row in scan["groups"]}
        assert by_folder["A"]["alternatives"][0]["integrity_status"] == "VALID"
        assert by_folder["B"]["alternatives"][0]["integrity_status"] == "RECOVERABLE_PARTIAL"
        assert by_folder["C"]["alternatives"][0]["integrity_status"] == "CORRUPT_UNSUPPORTED"

    ov = overview([target_src])
    by_id = {rec["recording_id"]: rec for rec in ov["recordings"]}
    group_by_folder = {row["folder"]: row["id"] for row in scan["groups"]}
    assert by_id[group_by_folder["A"]]["verified"] is True
    assert by_id[group_by_folder["B"]]["verified"] is True
    assert by_id[group_by_folder["B"]]["integrity_status"] == "RECOVERABLE_PARTIAL"
    assert by_id[group_by_folder["C"]]["verified"] is False
    assert by_id[group_by_folder["C"]]["integrity_status"] == "CORRUPT_UNSUPPORTED"

    selections = [
        {"id": row["id"], "participant": row["participant"], "selected": row["selected"]}
        for row in scan["groups"]
    ]
    unapproved = run_batch({
        "sources": scan["sources"],
        "signature": scan["signature"],
        "output": str(tmp_path / "out-unapproved"),
        "selections": selections,
    })
    assert (unapproved["succeeded"], unapproved["failed"]) == (1, 2)

    approved = run_batch({
        "sources": scan["sources"],
        "signature": scan["signature"],
        "output": str(tmp_path / "out-approved"),
        "selections": selections,
        "partial_review": {"approved": True, "reviewer": "Dr. QA"},
    })
    assert (approved["succeeded"], approved["failed"]) == (2, 1)
    assert approved["partial_recordings_count"] == 1
    assert approved["partial_review"] == {"approved": True, "reviewer": "Dr. QA"}

    manifest_b = Path(approved["path"]) / "participants" / "sub-0002" / "ses-01" / "recording_manifest.json"
    assert manifest_b.is_file()
    parsed_b = json.loads(manifest_b.read_text(encoding="utf-8"))
    assert parsed_b["incomplete_source"] is True
    assert parsed_b["source_integrity"]["approved_partial"] is True
    assert (manifest_b.parent / "partial_import_review.json").is_file()


def test_whole_record_header_mismatch_admits_directly_with_provenance(tmp_path):
    source = tmp_path / "contec_style.bdf"
    write_sample(source)
    raw_bytes = source.read_bytes()
    # 10 complete 1-s records with 0 trailing bytes while header declares 12 records.
    source.write_bytes(overwrite_field(raw_bytes, 236, 8, 12))
    digest = compute_sha256(source)

    summary = inspect_edf_header_summary(source)
    assert summary["integrity_status"] == "HEADER_COUNT_MISMATCH"
    assert summary["trailing_bytes"] == 0
    assert summary["missing_interval_s"] == [10.0, 12.0]

    probe = probe_recording(source)
    assert probe["supported"] is True
    assert probe["source_integrity"]["status"] == "HEADER_COUNT_MISMATCH"
    assert probe["source_integrity"]["incomplete"] is True
    assert any("0 trailing bytes" in w for w in probe["parser_warnings"])

    ws = tmp_path / "ws_direct"
    imported = import_recording(source, ws, "SubContec", recording_id="rec-contec-1")
    assert imported["sha256"] == compute_sha256(source) == digest
    assert imported["sha256"] == compute_sha256(Path(imported["raw_copy_path"]))
    assert imported["duration_s"] == pytest.approx(10.0)
    assert imported["source_integrity"]["status"] == "HEADER_COUNT_MISMATCH"
    assert imported["source_integrity"]["incomplete"] is True

    review_path = Path(imported["canonical_raw_path"]).parent / "partial_import_review.json"
    assert review_path.is_file()
    review_json = json.loads(review_path.read_text(encoding="utf-8"))
    assert review_json["mode"] == "whole_record_header_mismatch"
    assert review_json["incomplete"] is True

    prep = preprocess_recording(
        Path(imported["canonical_raw_path"]),
        ws / "processed" / "rec-contec-1" / "run-1",
        "rec-contec-1",
        config={"reref": "recorded", "bandpass_enabled": False, "notch_enabled": False},
        save_cleaned=True,
    )
    assert prep["qc_summary"]["qc_passed"] is True

    sample_channels = ["Fp1", "Fp2", "F7", "F8", "C3", "Cz", "C4", "T7", "T8", "O1", "O2"]
    montage = {"standard": "standard_1020", "allow_subset": True, "reviewer": "Dr. QA"}
    single_payload = {
        "recording_id": "rec-contec-1",
        "session_id": "ses-01",
        "participant_id": "SubContec",
        "source_hash": digest,
        "processing_run_id": "run-1",
        "raw_source": str(imported["raw_copy_path"]),
        "epochs_path": prep["epochs_fif_path"],
    }
    qeeg_ok = execute_qeeg(
        {
            "source": "single",
            "single": single_payload,
            "action": "run",
            "output": str(tmp_path / "qeeg-direct-ok"),
            "settings": {"montage": montage},
            "selections": [{"recording_id": "rec-contec-1", "selection": {"time_range_s": [0, 8], "channels": sample_channels}}],
        },
        lambda _: None,
    )
    assert qeeg_ok["items"][0]["status"] == "MAPPED"
    fig_manifest = json.loads((tmp_path / "qeeg-direct-ok" / "item-0" / "figure_manifest.json").read_text(encoding="utf-8"))
    assert fig_manifest["incomplete_source"] is True

    qeeg_tail = execute_qeeg(
        {
            "source": "single",
            "single": single_payload,
            "action": "run",
            "output": str(tmp_path / "qeeg-direct-tail"),
            "settings": {"montage": montage},
            "selections": [{"recording_id": "rec-contec-1", "selection": {"time_range_s": [8, 12], "channels": sample_channels}}],
        },
        lambda _: None,
    )
    assert qeeg_tail["items"][0]["status"] == "FAILED"
    assert "inside the cleaned recording" in qeeg_tail["items"][0]["issue"]

    # Direct batch (NO partial_review) admits HEADER_COUNT_MISMATCH + VALID while isolating CORRUPT_UNSUPPORTED
    b_dir = tmp_path / "batch_contec"
    for name in ("A", "B", "C"):
        (b_dir / name).mkdir(parents=True)
    write_eeg32(b_dir / "A" / "valid.bdf", 1.0)
    write_eeg32(b_dir / "B" / "contec.bdf", 0.9)
    (b_dir / "B" / "contec.bdf").write_bytes(overwrite_field((b_dir / "B" / "contec.bdf").read_bytes(), 236, 8, 15))
    write_eeg32(b_dir / "C" / "corrupt.edf", 1.0)
    (b_dir / "C" / "corrupt.edf").write_bytes((b_dir / "C" / "corrupt.edf").read_bytes()[:256])

    scan = scan_batch([b_dir])
    direct_batch = run_batch(
        {
            "sources": scan["sources"],
            "signature": scan["signature"],
            "output": str(tmp_path / "out_direct_batch"),
            "selections": [{"id": r["id"], "participant": r["participant"], "selected": r["selected"]} for r in scan["groups"]],
        }
    )
    assert (direct_batch["succeeded"], direct_batch["failed"]) == (2, 1)
    assert direct_batch["header_mismatch_count"] == 1
    assert direct_batch["partial_recordings_count"] == 0
    assert direct_batch["incomplete_sources"] == 1

