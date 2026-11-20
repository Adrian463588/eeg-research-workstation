"""FR-01 & INV-01/02: Multi-format EEG import, CSV/XLSX mapping, and error rejection."""

from __future__ import annotations

from pathlib import Path

import pytest
from eeg_worker.importer import ImportValidationError, import_recording, probe_recording


def test_probe_folder_lists_recordings_without_importing(tmp_path: Path) -> None:
    nested = tmp_path / "Archive root" / "Room A" / "EEG32EDFCase"
    nested.mkdir(parents=True)
    edf = nested / "0000888.EDF"
    edf.touch()
    (tmp_path / "notes.txt").touch()

    result = probe_recording(tmp_path)
    assert result["format"] == "directory"
    assert result["supported"] is False
    assert result["recording_files"] == [
        {"path": str(edf), "relative_entry": "Archive root/Room A/EEG32EDFCase/0000888.EDF", "format": "edf"},
    ]

def test_import_edf_and_fif_extract_canonical_metadata(
    synthetic_edf_file: Path,
    synthetic_fif_file: Path,
    tmp_path: Path,
) -> None:
    ws = tmp_path / "ws"
    edf_probe = probe_recording(synthetic_edf_file)
    assert edf_probe["format"] == "edf"
    assert edf_probe["supported"] is True

    edf_res = import_recording(synthetic_edf_file, workspace_dir=ws, participant_id="sub-001")
    assert edf_res["sfreq_hz"] == pytest.approx(256.0)
    assert edf_res["display_unit"] == "uV"
    assert len(edf_res["channels"]) == 8
    assert Path(edf_res["canonical_raw_path"]).exists()

    fif_res = import_recording(synthetic_fif_file, workspace_dir=ws, participant_id="sub-002")
    assert fif_res["format"] == "fif"
    assert fif_res["sfreq_hz"] == pytest.approx(256.0)
    assert len(fif_res["events"]) >= 2


def test_retry_reuses_immutable_raw_copy(synthetic_edf_file: Path, tmp_path: Path) -> None:
    kwargs = {"workspace_dir": tmp_path / "ws", "participant_id": "sub-01", "recording_id": "rec-demo-test"}
    first = import_recording(synthetic_edf_file, **kwargs)
    copy = Path(first["raw_copy_path"])
    timestamp = copy.stat().st_mtime_ns
    repeated = import_recording(synthetic_edf_file, **kwargs)
    assert repeated["sha256"] == first["sha256"]
    assert copy.stat().st_mtime_ns == timestamp


def test_probe_explains_edf_with_only_fixed_header(synthetic_edf_file: Path, tmp_path: Path) -> None:
    truncated = tmp_path / "header_only.EDF"
    truncated.write_bytes(synthetic_edf_file.read_bytes()[:256])
    probe = probe_recording(truncated)
    assert probe["supported"] is False
    assert probe["error_code"] == "INVALID_EEG_FILE"
    assert "no signal data" in probe["message"]


def test_import_csv_with_explicit_mapping_scales_to_si_volts(
    synthetic_csv_file: Path,
    tmp_path: Path,
) -> None:
    ws = tmp_path / "ws"
    res = import_recording(
        source_path=synthetic_csv_file,
        workspace_dir=ws,
        participant_id="sub-csv-01",
        csv_mapping={
            "time_column": "time_s",
            "channel_columns": ["Fp1", "Fp2", "F3", "F4"],
            "unit": "uV",
            "sfreq_hz": 128.0,
            "header_rows": 1,
        },
    )
    assert res["format"] == "csv"
    assert res["sfreq_hz"] == pytest.approx(128.0)
    assert [c["name"] for c in res["channels"]] == ["Fp1", "Fp2", "F3", "F4"]


def test_import_xlsx_with_explicit_mapping_succeeds(
    synthetic_xlsx_file: Path,
    tmp_path: Path,
) -> None:
    ws = tmp_path / "ws"
    res = import_recording(
        source_path=synthetic_xlsx_file,
        workspace_dir=ws,
        participant_id="sub-xlsx-01",
        csv_mapping={
            "time_column": "time_s",
            "channel_columns": ["Fp1", "Fp2", "F3", "F4"],
            "unit": "uV",
            "sfreq_hz": 64.0,
            "header_rows": 1,
        },
    )
    assert res["format"] == "xlsx"
    assert res["sfreq_hz"] == pytest.approx(64.0)


def test_import_csv_without_sfreq_or_unit_fails_cleanly(
    synthetic_csv_file: Path,
    tmp_path: Path,
) -> None:
    ws = tmp_path / "ws"
    with pytest.raises(ImportValidationError) as exc_info:
        import_recording(
            source_path=synthetic_csv_file,
            workspace_dir=ws,
            participant_id="sub-bad",
            csv_mapping={"channel_columns": ["Fp1", "Fp2"]},
        )
    assert "MISSING_CSV_MAPPING" in exc_info.value.code
    assert not (ws / "raw").exists() or list((ws / "raw").glob("*")) == []


def test_import_unknown_proprietary_binary_rejected_without_writes(tmp_path: Path) -> None:
    bad_file = tmp_path / "vendor_proprietary.dat"
    bad_file.write_bytes(b"\x00\xff\x13\x37UNKNOWN_VENDOR_HDR" * 16)
    ws = tmp_path / "ws"
    probe = probe_recording(bad_file)
    assert probe["supported"] is False

    with pytest.raises(ImportValidationError) as exc_info:
        import_recording(bad_file, workspace_dir=ws, participant_id="sub-unknown")
    assert exc_info.value.code == "UNSUPPORTED_FORMAT"
    assert not (ws / "processed").exists()
