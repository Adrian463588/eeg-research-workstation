"""INV-01 & INV-02: Raw EEG immutability and provenance checksum integrity tests."""

from __future__ import annotations

import hashlib
from pathlib import Path

from eeg_worker.features import extract_features_to_parquet
from eeg_worker.importer import import_recording
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.viewer import read_waveform_window


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_raw_file_hash_unchanged_across_full_pipeline(
    synthetic_fif_file: Path,
    tmp_path: Path,
) -> None:
    workspace = tmp_path / "ws"
    source_hash_before = _sha256(synthetic_fif_file)

    imported = import_recording(
        source_path=synthetic_fif_file,
        workspace_dir=workspace,
        participant_id="sub-001",
    )
    raw_copy_path = Path(imported["raw_copy_path"])
    raw_copy_hash = _sha256(raw_copy_path)
    assert imported["sha256"] == source_hash_before
    assert raw_copy_hash == source_hash_before

    _window = read_waveform_window(
        fif_path=Path(imported["canonical_raw_path"]),
        start_s=0.0,
        duration_s=6.0,
        max_buckets=400,
    )
    prep = preprocess_recording(
        canonical_raw_path=Path(imported["canonical_raw_path"]),
        output_dir=workspace / "processed" / imported["recording_id"],
        recording_id=imported["recording_id"],
        config={"epoch_duration_s": 2.0, "epoch_overlap": 0.5},
    )
    _feat = extract_features_to_parquet(
        epochs_npz_or_fif=Path(prep["epochs_fif_path"]),
        output_parquet_path=workspace / "features" / f"{imported['recording_id']}.parquet",
        recording_id=imported["recording_id"],
        participant_id="sub-001",
    )

    assert _sha256(synthetic_fif_file) == source_hash_before
    assert _sha256(raw_copy_path) == raw_copy_hash
