"""Explicit Synthetic Study Benchmark Generator (Demo Mode Only — Clearly Badged)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import mne
import numpy as np

from .features import extract_features_to_parquet
from .importer import import_recording
from .preprocess import preprocess_recording


def create_synthetic_study(workspace_dir: Path, n_subjects: int = 6) -> list[dict[str, Any]]:
    """Create N real multi-subject EDF recordings + processed epochs + Parquet features."""
    ws = Path(workspace_dir)
    samples_dir = ws / "samples" / "synthetic_study"
    samples_dir.mkdir(parents=True, exist_ok=True)

    sfreq = 256.0
    duration_s = 18.0
    t = np.arange(int(sfreq * duration_s), dtype=np.float64) / sfreq
    ch_names = ["Fp1", "Fp2", "F3", "F4", "C3", "C4", "O1", "O2"]
    records: list[dict[str, Any]] = []

    for i in range(n_subjects):
        part_id = f"sub-demo-{i + 1:03d}"
        rec_id = f"rec-demo-{i + 1:03d}"
        is_stress = (i % 2) == 1
        label = 1 if is_stress else 0
        pss_score = 22 + i if is_stress else 8 + i
        stage = "Stressor" if is_stress else "Baseline"
        rng = np.random.default_rng(100 + i)

        sigs = []
        for c_idx, ch in enumerate(ch_names):
            alpha_amp = 10e-6 if is_stress else 24e-6
            if ch in ("F4", "Fp2") and is_stress:
                alpha_amp *= 0.72  # asymmetric frontal shift
            beta_amp = 14e-6 if is_stress else 5e-6
            wave = (
                alpha_amp * np.sin(2.0 * np.pi * 10.0 * t + c_idx * 0.2)
                + beta_amp * np.sin(2.0 * np.pi * 20.0 * t + c_idx * 0.4)
                + rng.normal(0.0, 1.5e-6, size=t.size)
            )
            sigs.append(wave)

        raw = mne.io.RawArray(np.vstack(sigs), mne.create_info(ch_names, sfreq, "eeg"), verbose=False)
        raw.set_annotations(mne.Annotations([2.0, 10.0], [6.0, 6.0], ["Baseline" if not is_stress else "Task", stage]))
        edf_path = samples_dir / f"{part_id}.edf"
        if not edf_path.is_file():
            mne.export.export_raw(edf_path, raw, fmt="edf", verbose=False)

        imp = import_recording(
            edf_path,
            ws,
            part_id,
            recording_id=rec_id,
            consent_ref=f"SYNTH-DEMO-{i + 1:03d}",
            protocol_name="Synthetic Benchmark (Demo Mode)",
        )
        proc_dir = ws / "processed" / rec_id
        prep = preprocess_recording(
            Path(imp["canonical_raw_path"]),
            proc_dir,
            rec_id,
            config={"use_ica": False, "epoch_duration_s": 2.0, "epoch_overlap": 0.5},
        )
        pq_path = ws / "features" / f"{rec_id}.parquet"
        feat = extract_features_to_parquet(
            Path(prep["epochs_fif_path"]),
            pq_path,
            rec_id,
            part_id,
            label=label,
            protocol_stage=stage,
        )
        records.append(
            {
                "recording_id": rec_id,
                "participant_id": part_id,
                "consent_ref": f"SYNTH-DEMO-{i + 1:03d}",
                "session_id": f"ses-{part_id}",
                "protocol_name": "Synthetic Benchmark (Demo Mode)",
                "protocol_stage": stage,
                "pss_score": pss_score,
                "label": label,
                "format": "edf",
                "sha256": imp["sha256"],
                "raw_copy_path": imp["raw_copy_path"],
                "canonical_raw_path": imp["canonical_raw_path"],
                "sfreq_hz": imp["sfreq_hz"],
                "duration_s": imp["duration_s"],
                "channels": imp["channels"],
                "events": imp["events"],
                "epochs_fif_path": prep["epochs_fif_path"],
                "epochs_npy_path": prep["epochs_npy_path"],
                "npy_sha256": prep["npy_sha256"],
                "manifest_path": prep["manifest_path"],
                "preprocessing_manifest": prep["manifest"],
                "epochs_shape": prep["epochs_shape"],
                "parquet_path": feat["parquet_path"],
                "parquet_sha256": feat["parquet_sha256"],
                "n_epochs": int(prep["epochs_shape"][0]),
            }
        )
    return records
