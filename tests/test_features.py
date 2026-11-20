"""FR-04 & INV-02: Scientifically valid feature extraction and missing-pair checks."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
from conftest import make_synthetic_raw
from eeg_worker.features import FORBIDDEN_NON_EEG_COLS, extract_features_to_parquet
from eeg_worker.preprocess import preprocess_recording


def test_feature_extraction_valid_metrics_and_no_invented_formulas(tmp_path: Path) -> None:
    from eeg_worker.features import inspect_feature_parquet

    raw = make_synthetic_raw(duration_s=10.0, seed=11)
    raw_fif = tmp_path / "feat_raw.fif"
    raw.save(raw_fif, overwrite=True, verbose=False)

    prep = preprocess_recording(
        canonical_raw_path=raw_fif,
        output_dir=tmp_path / "prep",
        recording_id="rec-feat-1",
        config={"epoch_duration_s": 2.0, "epoch_overlap": 0.0},
    )
    pq_path = tmp_path / "features.parquet"
    meta = extract_features_to_parquet(
        epochs_npz_or_fif=Path(prep["epochs_fif_path"]),
        output_parquet_path=pq_path,
        recording_id="rec-feat-1",
        participant_id="sub-001",
    )

    table = pq.read_table(pq_path)
    df = table.to_pandas()
    assert not df.empty
    for col in [
        "mean_uv",
        "sd_uv",
        "var_uv2",
        "rms_uv",
        "ptp_uv",
        "line_length_uv",
        "zcr",
        "hjorth_activity",
        "hjorth_mobility",
        "hjorth_complexity",
        "alpha_abs_uv2",
        "alpha_rel",
        "theta_beta_ratio",
        "faa_f4_f3",
    ]:
        assert col in df.columns
        assert np.isfinite(df[col]).all()

    for forbidden in FORBIDDEN_NON_EEG_COLS:
        assert forbidden not in df.columns
    assert meta["hrv_status"] == "omitted_no_ecg_rr"
    assert meta["schema_metadata"]["units"] == "uV"
    reopened = inspect_feature_parquet(pq_path)
    assert reopened["summary_rows"] == meta["summary_rows"]
    assert reopened["n_rows"] == len(df)
    assert reopened["schema_columns"] == [
        {"name": field.name, "type": str(field.type)} for field in table.schema
    ]


def test_missing_frontal_pairs_emit_unavailable_without_crashing(tmp_path: Path) -> None:
    raw = make_synthetic_raw(duration_s=8.0, ch_names=["Cz", "Pz", "Oz"], seed=12)
    raw_fif = tmp_path / "no_frontal_raw.fif"
    raw.save(raw_fif, overwrite=True, verbose=False)

    prep = preprocess_recording(
        canonical_raw_path=raw_fif,
        output_dir=tmp_path / "prep_nf",
        recording_id="rec-nf",
        config={"epoch_duration_s": 2.0, "epoch_overlap": 0.0},
    )
    pq_path = tmp_path / "features_nf.parquet"
    meta = extract_features_to_parquet(
        epochs_npz_or_fif=Path(prep["epochs_fif_path"]),
        output_parquet_path=pq_path,
        recording_id="rec-nf",
        participant_id="sub-002",
    )
    assert meta["faa_status"] == "unavailable_channel_pair"
    df = pq.read_table(pq_path).to_pandas()
    assert df["faa_f4_f3"].isna().all()
