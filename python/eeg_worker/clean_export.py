"""Save a local, portable copy of the QC-retained EEG epochs."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from zipfile import ZIP_DEFLATED, ZipFile

import mne
import numpy as np

from .spectral import eeg_picks


def export_clean_eeg(
    epochs_path: Path, output_path: Path, recording_id: str,
    processing_run_id: str, source_sha256: str,
) -> dict[str, Any]:
    if output_path.suffix.lower() != ".zip":
        raise ValueError("Choose a .zip destination for the EEG package.")
    if output_path.exists():
        raise FileExistsError("The ZIP already exists. Choose a new filename.")

    metadata_path = epochs_path.with_name("preprocessing_manifest.json")
    if not metadata_path.is_file():
        raise ValueError("The preprocessing manifest is missing. Run Auto-Cleaning again.")
    processing = json.loads(metadata_path.read_text(encoding="utf-8"))
    if processing.get("source_recording_id") != recording_id:
        raise ValueError("The epoch artifact belongs to another recording.")
    qc = processing.get("qc_summary", {})
    config = processing.get("config", {})
    if qc.get("qc_passed") is not True or config.get("use_qc") is not True:
        raise ValueError("Run QC-enabled Auto-Cleaning successfully before exporting.")

    epochs = mne.read_epochs(epochs_path, preload=True, verbose=False)
    intervals = processing.get("time_intervals_s", [])
    source_shape = [len(epochs), len(epochs.ch_names), len(epochs.times)]
    if (
        not len(epochs)
        or processing.get("channel_names") != epochs.ch_names
        or processing.get("epochs_shape") != source_shape
        or len(intervals) != len(epochs)
    ):
        raise ValueError("Saved epochs and preprocessing manifest disagree. Run Auto-Cleaning again.")
    original_names = list(epochs.ch_names)
    epochs.pick(eeg_picks(epochs.info))
    tensor = (epochs.get_data() * 1e6).astype(np.float32)
    if not np.isfinite(tensor).all():
        raise ValueError("The retained EEG contains non-finite values.")
    epochs.set_annotations(None)
    epochs.info.set_meas_date(None).anonymize(verbose=False)
    epochs.info["subject_info"] = None
    epochs.metadata = None

    with TemporaryDirectory(prefix=".eeg-export-", dir=output_path.parent) as temporary:
        stage = Path(temporary)
        fif = stage / "analysis_ready-epo.fif"
        numpy_file = stage / "epochs_uv.npy"
        epochs.save(fif, fmt="double", verbose=False)
        np.save(numpy_file, tensor, allow_pickle=False)
        files = [*sorted(stage.glob("*.fif")), numpy_file]
        members = {}
        for file in files:
            with file.open("rb") as stream:
                members[file.name] = hashlib.file_digest(stream, "sha256").hexdigest()
        manifest = {
            "schema_version": 1,
            "recording_id": recording_id,
            "source_recording_sha256": source_sha256,
            "processing_run_id": processing_run_id,
            "pipeline_version": processing.get("pipeline_version"),
            "candidate_epochs": processing.get("n_total_epochs"),
            "retained_epochs": len(epochs),
            "channel_names": list(epochs.ch_names),
            "excluded_channels": [name for name in original_names if name not in epochs.ch_names],
            "sampling_rate_hz": float(epochs.info["sfreq"]),
            "tensor": {"shape": list(tensor.shape), "axes": ["epoch", "channel", "sample"], "unit": "µV"},
            "fif_eeg_unit": "V",
            "time_intervals_s": intervals,
            "processing_config": config,
            "effective_passband_hz": [float(epochs.info["highpass"]), float(epochs.info["lowpass"])],
            "reference_applied": processing.get("reference_applied"),
            "ica_applied": processing.get("ica_applied"),
            "ica_status": processing.get("ica_skipped_reason"),
            "notch_attenuation_db": processing.get("notch_attenuation_db"),
            "qc_summary": qc,
            "files_sha256": members,
            "limitations": (
                "QC-retained overlapping epochs. Residual noise and artifacts can remain. "
                "Keep epochs from the same participant together during data splitting."
            ),
        }
        archive_path = stage / "package.zip"
        with ZipFile(archive_path, "w", compression=ZIP_DEFLATED, compresslevel=1) as archive:
            for file in files:
                archive.write(file, file.name)
            archive.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False))
        if os.name == "nt":
            # A same-volume rename on Windows fails if another file now occupies the destination.
            archive_path.rename(output_path)
        else:
            os.link(archive_path, output_path)

    return {"path": str(output_path), "epochs": len(epochs), "channels": len(epochs.ch_names)}
