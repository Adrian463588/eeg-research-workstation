import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path
from zipfile import ZipFile

import mne
import numpy as np
import pytest
from eeg_worker.preprocess import preprocess_recording


@pytest.mark.parametrize("with_annotations", [True, False])
def test_clean_export_round_trips_qc_retained_good_eeg(
    synthetic_fif_file: Path, tmp_path: Path, with_annotations: bool,
):
    from eeg_worker.clean_export import export_clean_eeg

    raw = mne.io.read_raw_fif(synthetic_fif_file, preload=True, verbose=False)
    raw.set_meas_date(datetime(2024, 1, 1, tzinfo=UTC))
    raw.info["subject_info"] = {"his_id": "private-id"}
    if not with_annotations:
        raw.set_annotations(None)
    raw.save(synthetic_fif_file, overwrite=True, verbose=False)
    result = preprocess_recording(
        synthetic_fif_file, tmp_path / "run", "rec-clean", config={"bad_channels": ["Fp1"]},
    )
    source_hash = hashlib.sha256(synthetic_fif_file.read_bytes()).hexdigest()
    path = tmp_path / "saved.zip"
    outcome = export_clean_eeg(Path(result["epochs_fif_path"]), path, "rec-clean", "run-clean", source_hash)
    assert outcome["path"] == str(path)
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        assert set(archive.namelist()) == {"analysis_ready-epo.fif", "epochs_uv.npy", "manifest.json"}
        manifest = json.loads(archive.read("manifest.json"))
        for name, digest in manifest["files_sha256"].items():
            assert hashlib.sha256(archive.read(name)).hexdigest() == digest
        archive.extractall(tmp_path / "readback")

    epochs = mne.read_epochs(tmp_path / "readback" / "analysis_ready-epo.fif", verbose=False)
    original = mne.read_epochs(result["epochs_fif_path"], verbose=False)
    tensor = np.load(tmp_path / "readback" / "epochs_uv.npy", allow_pickle=False)
    assert "Fp1" in manifest["excluded_channels"] and "Fp1" not in epochs.ch_names
    assert manifest["channel_names"] == epochs.ch_names
    assert manifest["source_recording_sha256"] == source_hash
    assert manifest["processing_run_id"] == "run-clean"
    assert manifest["time_intervals_s"] == result["manifest"]["time_intervals_s"]
    assert epochs.info["meas_date"] is None
    assert epochs.info["subject_info"] is None
    np.testing.assert_array_equal(epochs.events, original.events)
    np.testing.assert_allclose(tensor, epochs.get_data() * 1e6, rtol=1e-6, atol=1e-6)
    np.testing.assert_allclose(epochs.get_data(), original.get_data(picks=epochs.ch_names))
    assert hashlib.sha256(synthetic_fif_file.read_bytes()).hexdigest() == source_hash
    with pytest.raises(FileExistsError):
        export_clean_eeg(Path(result["epochs_fif_path"]), path, "rec-clean", "run-clean", source_hash)


def test_clean_export_rejects_a_run_with_qc_off(synthetic_fif_file: Path, tmp_path: Path):
    from eeg_worker.clean_export import export_clean_eeg

    result = preprocess_recording(synthetic_fif_file, tmp_path / "run", "rec-clean", config={"use_qc": False})
    path = tmp_path / "never-created.zip"
    with pytest.raises(ValueError, match="QC-enabled"):
        export_clean_eeg(Path(result["epochs_fif_path"]), path, "rec-clean", "run-clean", "a" * 64)
    assert not path.exists()
