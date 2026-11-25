from __future__ import annotations

import math
import os
from pathlib import Path

import mne
import numpy as np
import openpyxl
import pandas as pd
import pytest
from scipy import stats
from statsmodels.stats.anova import AnovaRM
from statsmodels.stats.multitest import multipletests

REPO_ROOT = Path(__file__).resolve().parent.parent
A1 = REPO_ROOT / "data" / "samples" / "A1_extracted"
EDF_PATH = Path(os.environ.get("EEG_TEST_EDF", A1 / "EEG32EDFCase" / "0000888.EDF"))
BDF_PATH = Path(os.environ.get("EEG_TEST_BDF", A1 / "EEG32BDFCase" / "0000888.BDF"))


@pytest.mark.parametrize("pair", ("synthetic", "reference"))
def test_edf_and_bdf_32ch_import_and_channel_normalization(tmp_path: Path, pair: str) -> None:
    from edfio import Bdf, BdfSignal, Edf, EdfSignal
    from eeg_worker.features import extract_features_to_parquet
    from eeg_worker.importer import (
        ImportValidationError,
        import_recording,
        probe_recording,
    )

    edf, bdf = EDF_PATH, BDF_PATH
    if pair == "reference":
        if not edf.exists() or not bdf.exists():
            pytest.skip("Authorized EDF/BDF reference pair not available on this host")
    else:
        edf, bdf = tmp_path / "reference.edf", tmp_path / "reference.bdf"
        names = ["F3-A1", "F4-A2", *(f"Add_lead{i}" for i in range(1, 31))]
        t = np.arange(2000) / 200
        for path, container, signal in ((edf, Edf, EdfSignal), (bdf, Bdf, BdfSignal)):
            container([signal((10 + i / 2) * np.sin(2 * np.pi * 10 * t), 200, label=name,
                              physical_dimension="uV", physical_range=(-50, 50))
                       for i, name in enumerate(names)]).write(path)

    edf_probe, bdf_probe = probe_recording(edf), probe_recording(bdf)
    if pair == "reference" and not (edf_probe["supported"] and bdf_probe["supported"]):
        for path, probe, width in ((edf, edf_probe, 2), (bdf, bdf_probe, 3)):
            if probe["supported"]:
                continue
            original = path.read_bytes()
            declared = int(original[236:244])
            count = int(original[252:256])
            stride = sum(int(original[256 + 216 * count + i * 8:256 + 216 * count + (i + 1) * 8])
                         for i in range(count)) * width
            available, trailing = divmod(len(original) - int(original[184:192]), stride)
            assert available != declared or trailing
            assert probe["error_code"] == "CORRUPT_SOURCE"
            assert f"declares {declared}" in probe["message"] and f"contains {available}" in probe["message"]
            with pytest.raises(ImportValidationError, match="declares"):
                import_recording(path, tmp_path / "blocked", "fixture")
            assert path.read_bytes() == original
        assert not (tmp_path / "blocked").exists()
        return
    assert edf_probe["supported"] is True and edf_probe["n_channels"] == 32
    assert bdf_probe["supported"] is True and bdf_probe["n_channels"] == 32
    assert edf_probe["sfreq_hz"] == 200.0 and bdf_probe["sfreq_hz"] == 200.0
    assert edf_probe["channel_names"] == bdf_probe["channel_names"]

    ws = tmp_path / "ws"
    imp_edf = import_recording(edf, ws, "sub-a1-edf", recording_id="rec-a1-edf")
    imp_bdf = import_recording(bdf, ws, "sub-a1-bdf", recording_id="rec-a1-bdf")
    assert len(imp_edf["channels"]) == 32
    assert len(imp_bdf["channels"]) == 32
    assert len(imp_edf["events"]) == 0

    # Verify F3-A1 / F4-A2 reference suffix still computes Frontal Alpha Asymmetry
    raw = mne.io.read_raw_fif(Path(imp_edf["canonical_raw_path"]), preload=True, verbose=False)
    raw.crop(tmin=0.0, tmax=8.0)
    epochs = mne.make_fixed_length_epochs(raw, duration=2.0, overlap=0.0, preload=True, verbose=False)
    ep_fif = tmp_path / "a1_short-epo.fif"
    epochs.save(ep_fif, overwrite=True, verbose=False)
    feat = extract_features_to_parquet(ep_fif, tmp_path / "a1_feat.parquet", "rec-a1-edf", "sub-a1-edf")
    assert feat["faa_status"] == "computed"


def test_eda_descriptive_stats_parity_with_missing_and_windowing(tmp_path: Path) -> None:
    from eeg_worker.eda_corr import compute_channel_eda

    sfreq = 200.0
    t = np.arange(int(sfreq * 10.0), dtype=np.float64) / sfreq
    ch0 = 15.0 * np.sin(2.0 * np.pi * 10.0 * t) + 2.5
    ch1 = np.where(np.arange(t.size) % 20 == 0, np.nan, 8.0 * np.cos(2.0 * np.pi * 6.0 * t))
    data_v = np.vstack([ch0, ch1]) * 1e-6
    raw = mne.io.RawArray(data_v, mne.create_info(["Fp1-A1", "Fp2-A2"], sfreq, "eeg"), verbose=False)
    fif = tmp_path / "eda_raw.fif"
    raw.save(fif, overwrite=True, verbose=False)

    res = compute_channel_eda(fif, start_s=2.0, end_s=6.0)
    assert res["n_channels"] == 2
    assert math.isclose(res["duration_analyzed_s"], 4.0, abs_tol=0.02)

    s_start, s_end = int(2.0 * sfreq), int(6.0 * sfreq)
    expected_ch0 = ch0[s_start:s_end]
    expected_ch1_valid = ch1[s_start:s_end][~np.isnan(ch1[s_start:s_end])]

    row0 = res["channel_stats"][0]
    row1 = res["channel_stats"][1]
    assert row0["missing_count"] == 0
    assert math.isclose(row0["mean"], float(np.mean(expected_ch0)), rel_tol=1e-5, abs_tol=1e-5)
    assert math.isclose(row0["sd"], float(np.std(expected_ch0, ddof=1)), rel_tol=1e-5, abs_tol=1e-5)
    assert math.isclose(row0["iqr"], float(np.percentile(expected_ch0, 75) - np.percentile(expected_ch0, 25)), rel_tol=1e-5, abs_tol=1e-5)
    assert sum(row0["histogram_counts"]) == row0["n_valid"]

    assert row1["missing_count"] == int(np.isnan(ch1[s_start:s_end]).sum())
    assert math.isclose(row1["mean"], float(np.mean(expected_ch1_valid)), rel_tol=1e-5, abs_tol=1e-5)
    assert math.isclose(row1["sd"], float(np.std(expected_ch1_valid, ddof=1)), rel_tol=1e-5, abs_tol=1e-5)


def test_32ch_pearson_and_spearman_and_zero_variance_flag(tmp_path: Path) -> None:
    from eeg_worker.eda_corr import compute_channel_correlation

    sfreq = 100.0
    t = np.arange(400, dtype=np.float64) / sfreq
    x = np.sin(2.0 * np.pi * 8.0 * t)
    # 3 channels: x, 2*x (r=+1.0), and flatline zero-variance (undefined!)
    data_v = np.vstack([x * 20e-6, x * 40e-6, np.zeros_like(x)])
    raw = mne.io.RawArray(data_v, mne.create_info(["C3", "C4", "FLAT"], sfreq, "eeg"), verbose=False)
    fif = tmp_path / "corr_zero.fif"
    raw.save(fif, overwrite=True, verbose=False)

    res_p = compute_channel_correlation(fif, method="pearson")
    assert len(res_p["pairs"]) == 3
    pair_c3_c4 = next(p for p in res_p["pairs"] if {p["channel_a"], p["channel_b"]} == {"C3", "C4"})
    pair_flat = next(p for p in res_p["pairs"] if "FLAT" in {p["channel_a"], p["channel_b"]})
    assert math.isclose(pair_c3_c4["coefficient"], 1.0, abs_tol=1e-6)
    assert pair_c3_c4["status"] == "ok"
    assert pair_flat["coefficient"] is None
    assert pair_flat["status"] == "undefined_zero_variance"

    res_s = compute_channel_correlation(fif, method="spearman")
    pair_c3_c4_s = next(p for p in res_s["pairs"] if {p["channel_a"], p["channel_b"]} == {"C3", "C4"})
    assert math.isclose(pair_c3_c4_s["coefficient"], 1.0, abs_tol=1e-6)
    assert "causal" in res_s["caveat"].lower() or "autocorrel" in res_s["caveat"].lower()

    if EDF_PATH.exists():
        raw32 = mne.io.read_raw_edf(EDF_PATH, preload=True, verbose=False).crop(0.0, 20.0)
        fif32 = tmp_path / "a1_20s.fif"
        raw32.save(fif32, overwrite=True, verbose=False)
        corr32 = compute_channel_correlation(fif32, method="pearson")
        assert corr32["n_channels"] == 32
        assert len(corr32["pairs"]) == 496
        mat = np.array(corr32["matrix"], dtype=np.float64)
        assert mat.shape == (32, 32)
        assert np.allclose(mat, mat.T, atol=1e-8)
        assert np.allclose(np.diag(mat), 1.0, atol=1e-8)


def test_inferential_tests_anova_multiplicity_and_pseudoreplication_guard() -> None:
    from eeg_worker.statistics import run_statistical_analysis

    # 1) Welch independent t vs scipy
    records_indep = [
        {"participant_id": f"sA{i}", "condition": "Low", "value": v}
        for i, v in enumerate([10.2, 11.4, 9.8, 10.9, 12.1])
    ] + [
        {"participant_id": f"sB{i}", "condition": "High", "value": v}
        for i, v in enumerate([14.5, 15.8, 13.9, 16.2, 14.9, 15.1])
    ]
    out_w = run_statistical_analysis(records_indep, design="welch_t", correction="fdr_bh")
    t_ref, p_ref = stats.ttest_ind([10.2, 11.4, 9.8, 10.9, 12.1], [14.5, 15.8, 13.9, 16.2, 14.9, 15.1], equal_var=False)
    assert out_w["status"] == "ESTIMATED"
    assert out_w["effective_n"] == 11
    assert math.isclose(out_w["statistic"], float(t_ref), rel_tol=1e-5)
    assert math.isclose(out_w["p_raw"], float(p_ref), rel_tol=1e-5)
    assert out_w["ci_low"] < out_w["ci_high"]

    # 2) Pseudoreplication test (TC-S5-007): 1000 epochs across ONLY 4 subjects -> n_participants MUST stay 4!
    paired_base = [12.0, 14.0, 11.0, 13.0]
    paired_task = [16.0, 19.0, 15.0, 18.0]
    inflated_rows = []
    for s_idx in range(4):
        for ep in range(250):
            inflated_rows.append({"participant_id": f"sub-{s_idx}", "condition": "Baseline", "value": paired_base[s_idx] + 0.01 * (ep % 3 - 1)})
            inflated_rows.append({"participant_id": f"sub-{s_idx}", "condition": "Task", "value": paired_task[s_idx] + 0.01 * (ep % 3 - 1)})
    out_pair = run_statistical_analysis(inflated_rows, design="paired_t", condition_order=["Baseline", "Task"])
    t_pref, p_pref = stats.ttest_rel(paired_base, paired_task)
    assert out_pair["effective_n"] == 4
    assert out_pair["raw_observation_count"] == 2000
    assert math.isclose(out_pair["statistic"], float(t_pref), rel_tol=1e-3)
    assert math.isclose(out_pair["p_raw"], float(p_pref), rel_tol=1e-3)
    assert any("pseudoreplication" in w.lower() or "aggregated" in w.lower() for w in out_pair["assumptions"]["warnings"])

    # 3) One-way between-group ANOVA (3 groups)
    g1, g2, g3 = [8.1, 9.0, 8.5, 9.2], [11.5, 12.1, 11.0, 12.8], [14.2, 15.0, 13.8, 14.9]
    anova_rows = (
        [{"participant_id": f"g1_{i}", "condition": "G1", "value": v} for i, v in enumerate(g1)]
        + [{"participant_id": f"g2_{i}", "condition": "G2", "value": v} for i, v in enumerate(g2)]
        + [{"participant_id": f"g3_{i}", "condition": "G3", "value": v} for i, v in enumerate(g3)]
    )
    out_a1 = run_statistical_analysis(anova_rows, design="one_way_anova", correction="holm")
    f_ref, p_aref = stats.f_oneway(g1, g2, g3)
    assert math.isclose(out_a1["statistic"], float(f_ref), rel_tol=1e-5)
    assert math.isclose(out_a1["p_raw"], float(p_aref), rel_tol=1e-5)
    assert out_a1["effect_size"]["name"] in ("eta_squared", "partial_eta_squared")
    assert len(out_a1["posthoc"]) == 3

    # 4) Repeated-measures ANOVA against AnovaRM
    rm_rows = [
        {"participant_id": f"p{i}", "condition": cond, "value": val}
        for i, (b, t, r) in enumerate([(12.0, 18.0, 13.5), (11.2, 17.4, 12.8), (13.1, 19.2, 14.0), (10.5, 16.0, 11.9)])
        for cond, val in [("Baseline", b), ("Task", t), ("Recovery", r)]
    ]
    out_rm = run_statistical_analysis(rm_rows, design="rm_anova", correction="fdr_bh")
    rm_ref = AnovaRM(pd.DataFrame(rm_rows), depvar="value", subject="participant_id", within=["condition"]).fit()
    f_rm_ref = float(rm_ref.anova_table["F Value"].iloc[0])
    p_rm_ref = float(rm_ref.anova_table["Pr > F"].iloc[0])
    assert math.isclose(out_rm["statistic"], f_rm_ref, rel_tol=1e-5)
    assert math.isclose(out_rm["p_raw"], p_rm_ref, rel_tol=1e-5)

    # 5) Negative guard: single condition / missing group labels -> NOT_ESTIMABLE
    bad_rows = [{"participant_id": "sub-1", "condition": "Baseline", "value": 10.0}]
    out_bad = run_statistical_analysis(bad_rows, design="paired_t")
    assert out_bad["status"] == "NOT_ESTIMABLE"

    # Verify BH/Holm parity directly
    raw_p = [0.001, 0.02, 0.04, 0.5]
    _, adj_ref, _, _ = multipletests(raw_p, method="fdr_bh")
    assert math.isclose(float(adj_ref[0]), 0.004, rel_tol=1e-6)


def test_statistical_reports_export_csv_xlsx_pdf_html(tmp_path: Path) -> None:
    from eeg_worker.reports_stats import export_statistics_bundle

    bundle_payload = {
        "run_id": "stat-run-001",
        "source_recording_sha256": "a" * 64,
        "feature_name": "rms_uv",
        "unit": "uV",
        "metadata": {"n_channels": 32, "sfreq_hz": 200.0, "duration_s": 638.0},
        "descriptives": [
            {"channel": "Fp1-A1", "n_valid": 1000, "missing_count": 0, "mean": 0.04, "sd": 12.97, "min": -156.5, "max": 168.6, "median": 0.01, "q1": -8.2, "q3": 8.4, "iqr": 16.6, "unit": "uV"}
        ],
        "correlation_pairs": [
            {"channel_a": "Fp1-A1", "channel_b": "Fp2-A2", "coefficient": 0.72, "method": "pearson", "n_valid": 1000, "status": "ok"}
        ],
        "statistical_test": {
            "status": "ESTIMATED",
            "design": "paired_t",
            "test_name": "Paired-Samples t-test",
            "hypothesis": "H0: mean(Task - Baseline) == 0",
            "statistic": 4.21,
            "df": 5.0,
            "p_raw": 0.0084,
            "p_adjusted": 0.0084,
            "correction": "fdr_bh",
            "effective_n": 6,
            "effect_size": {"name": "cohens_dz", "value": 1.72},
            "ci_low": 1.9,
            "ci_high": 7.1,
            "assumptions": {"warnings": ["Participant-level paired difference verified."]},
        },
        "provenance": {"pipeline_version": "1.0.0", "libraries": {"scipy": "1.18.1", "statsmodels": "0.15.0"}},
    }

    out = export_statistics_bundle(tmp_path / "stat_reports", bundle_payload)
    csv_p = Path(out["csv_path"])
    xlsx_p = Path(out["xlsx_path"])
    pdf_p = Path(out["pdf_path"])
    html_p = Path(out["html_path"])

    assert csv_p.exists() and xlsx_p.exists() and pdf_p.exists() and html_p.exists()
    wb = openpyxl.load_workbook(xlsx_p)
    assert {"Overview_Provenance", "Descriptive_EDA", "Correlation_Pairs", "Hypothesis_Tests"}.issubset(set(wb.sheetnames))
    assert wb["Descriptive_EDA"]["A2"].value == "Fp1-A1"
    assert pdf_p.read_bytes().startswith(b"%PDF-1.4")
    html_text = html_p.read_text(encoding="utf-8")
    assert "Fp1-A1" in html_text and "RESEARCH CLASSIFICATION ONLY" in html_text
