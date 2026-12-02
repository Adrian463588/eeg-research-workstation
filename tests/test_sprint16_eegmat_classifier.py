"""Sprint 16 TDD tests (R16-06): EEGMAT cognitive rest vs arithmetic classifier, applicability guard, bootstrap CI & ONNX parity."""

from __future__ import annotations

from pathlib import Path

import mne
import numpy as np


def _write_synthetic_eegmat_pair(
    out_dir: Path,
    subj: str,
    *,
    sfreq: float = 200.0,
    n_sec: float = 8.0,
    ch_names: list[str] | None = None,
    seed: int = 0,
) -> None:
    rng = np.random.default_rng(seed)
    chs = ch_names or ["EEG Fp1", "EEG Fp2", "EEG F3", "EEG F4", "EEG C3", "EEG C4", "EEG O1", "EEG O2"]
    t = np.arange(int(sfreq * n_sec)) / sfreq
    for cond_suffix, alpha_amp, beta_amp in (("_1", 28e-6, 5e-6), ("_2", 10e-6, 22e-6)):
        rows = []
        for idx in range(len(chs)):
            sig = alpha_amp * np.sin(2 * np.pi * 10.0 * t + idx * 0.1) + beta_amp * np.sin(2 * np.pi * 20.0 * t) + 2e-6 * rng.standard_normal(t.size)
            rows.append(sig)
        info = mne.create_info(ch_names=chs, sfreq=sfreq, ch_types=["eeg"] * len(chs))
        raw = mne.io.RawArray(np.vstack(rows), info, verbose=False)
        mne.export.export_raw(out_dir / f"{subj}{cond_suffix}.edf", raw, fmt="edf", overwrite=True, verbose=False)


def test_eegmat_classifier_zero_leakage_bootstrap_dummy_comparison_and_onnx(tmp_path: Path) -> None:
    from eeg_worker.eegmat_pilot import evaluate_eegmat_cohort

    ds_dir = tmp_path / "eegmat_syn"
    ds_dir.mkdir()
    for s_idx in range(8):
        _write_synthetic_eegmat_pair(ds_dir, f"Subject{s_idx:02d}", seed=100 + s_idx)

    out_dir = tmp_path / "model_out"
    res = evaluate_eegmat_cohort(dataset_dir=ds_dir, out_dir=out_dir, max_subjects=8, seed=42)

    assert res["compatible"] is True
    assert res["manifest"]["task"] == "cognitive_workload_rest_vs_arithmetic"
    assert res["manifest"]["n_participants"] == 8
    assert res["manifest"]["shared_participants_across_splits"] == 0
    assert res["evaluation"]["balanced_accuracy"] >= 0.70
    assert res["dummy_baseline"]["balanced_accuracy"] <= 0.55
    assert "bootstrap_ci_95" in res["evaluation"]
    assert res["onnx_parity"]["passed"] is True
    assert res["onnx_parity"]["max_abs_diff"] <= 1e-5
    assert Path(res["manifest_path"]).is_file()


def test_eegmat_classifier_disables_incompatible_or_qc_failed_data(tmp_path: Path) -> None:
    from eeg_worker.eegmat_pilot import evaluate_eegmat_cohort

    bad_dir = tmp_path / "eegmat_bad"
    bad_dir.mkdir()
    for i in range(3):
        _write_synthetic_eegmat_pair(bad_dir, f"Subject{i:02d}", sfreq=200.0, ch_names=["EEG Fp1", "EEG Fp2", "EEG F3", "EEG F4"], seed=i + 1)
    # 4th subject carries incompatible sampling rate & non-10-20 channels
    _write_synthetic_eegmat_pair(bad_dir, "Subject03", sfreq=128.0, ch_names=["CH1", "CH2", "CH3", "CH4"], seed=99)

    res = evaluate_eegmat_cohort(dataset_dir=bad_dir, out_dir=tmp_path / "out_bad", max_subjects=4, seed=42)
    assert res["compatible"] is False
    assert res["classifier_enabled"] is False
    assert "incompatible" in res["block_reason"].lower() or "channel" in res["block_reason"].lower()

    small_dir = tmp_path / "eegmat_small"
    small_dir.mkdir()
    _write_synthetic_eegmat_pair(small_dir, "Subject00", sfreq=200.0, seed=1)
    res_small = evaluate_eegmat_cohort(dataset_dir=small_dir, out_dir=tmp_path / "out_small", seed=42)
    assert res_small["compatible"] is False
    assert "requires >= 4" in res_small["block_reason"].lower()
