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
from eeg_worker.importer import (
    ImportValidationError,
    compute_sha256,
    import_recording,
    probe_recording,
    save_partial_recording,
)
from eeg_worker.preprocess import preprocess_recording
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
    source.write_bytes(original[:236] + b"11      " + original[244:])
    probe = probe_recording(source)
    assert not probe["supported"]
    assert probe["source_integrity"]["status"] == "RECOVERABLE_PARTIAL"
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
    files[-1].write_bytes(overwrite_field(files[-1].read_bytes(), 236, 8, 13))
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
