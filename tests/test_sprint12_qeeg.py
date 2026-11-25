from pathlib import Path

import mne
import numpy as np
import pandas as pd
import pytest
from edfio import Edf, EdfAnnotation, EdfSignal
from eeg_worker.importer import ImportValidationError, import_recording, probe_recording
from eeg_worker.preprocess import preprocess_recording
from eeg_worker.qeeg import execute, settings_for
from eeg_worker.qeeg_explorer import alignment_issue
from eeg_worker.qeeg_spectral import EEG32_BANDS, reviewed_montage
from eeg_worker.research_store import read_json
from scipy.signal import spectrogram as scipy_spectrogram
from scipy.signal import welch as scipy_welch
from test_sprint11_qeeg import write_sample


@pytest.mark.parametrize("format", ("edf", "bdf"))
def test_declared_records_mismatch_rejected_before_import(tmp_path, format):
    original = tmp_path / f"source.{format}"
    write_sample(original)
    correct = original.read_bytes()
    assert probe_recording(original)["supported"]
    declared = int(correct[236:244])
    # Clean whole-record mismatch (0 trailing bytes, e.g. Contec EEG32 export) is admitted with warning.
    whole_mismatch = correct[:236] + str(declared + 1).ljust(8).encode() + correct[244:]
    original.write_bytes(whole_mismatch)
    probe_whole = probe_recording(original)
    assert probe_whole["supported"]
    assert probe_whole["source_integrity"]["status"] == "HEADER_COUNT_MISMATCH"
    # Mid-record truncation (trailing_bytes > 0) is rejected as CORRUPT_SOURCE before standard import.
    altered = whole_mismatch + b"\x00"
    original.write_bytes(altered)
    assert probe_recording(original)["error_code"] == "CORRUPT_SOURCE"
    with pytest.raises(ImportValidationError, match="declares"):
        import_recording(original, tmp_path / "output", "Fixture")
    assert original.read_bytes() == altered
    assert not (tmp_path / "output").exists()


def test_ear_referenced_sensors_are_reviewed_without_rereferencing():
    names = [
        f"{site}-A{i % 2 + 1}"
        for i, site in enumerate(
            [
                "Fp1",
                "Fp2",
                "F3",
                "F4",
                "C3",
                "C4",
                "P3",
                "P4",
                "O1",
                "O2",
                "F7",
                "F8",
                "T3",
                "T4",
                "T5",
                "T6",
            ]
        )
    ] + ["Add_lead1", "Add_lead2"]
    values = np.random.default_rng(0).normal(size=(len(names), 400)) * 1e-6
    raw = mne.io.RawArray(
        values.copy(), mne.create_info(names, 200, "eeg"), verbose=False
    )
    assert reviewed_montage(raw, names, {})[1]["code"] == "MONTAGE_REVIEW_REQUIRED"
    standard = {"standard": "standard_1020", "reviewer": "Fixture"}
    info, review = reviewed_montage(
        raw, names, {**standard, "use_proposals": True, "allow_subset": True}
    )
    assert info.ch_names == names[:16]
    assert review["mapping"]["T3-A1"] == "T7"
    assert review["labels"][0]["reference"] == "A1"
    assert set(review["spatial_exclusions"]) == {"Add_lead1", "Add_lead2"}
    assert raw.ch_names == names
    np.testing.assert_array_equal(raw.get_data(), values)


SITES = [
    "Fp1",
    "Fp2",
    "F3",
    "F4",
    "C3",
    "C4",
    "P3",
    "P4",
    "O1",
    "O2",
    "F7",
    "F8",
    "T3",
    "T4",
    "T5",
    "T6",
]
LABELS = [f"{site}-A{i % 2 + 1}" for i, site in enumerate(SITES)] + ["Add_lead1"]
REVIEW = {
    "standard": "standard_1020",
    "reviewer": "Verified synthetic setup",
    "use_proposals": True,
    "allow_subset": True,
}


def write_interactive_fixture(path, amplitude=1.0):
    rate = 200
    seconds = np.arange(12 * rate) / rate
    oscillation = np.where(
        seconds < 6, np.sin(2 * np.pi * 10 * seconds), np.sin(2 * np.pi * 20 * seconds)
    )
    Edf(
        [
            EdfSignal(
                amplitude * (10 + i / 2) * oscillation,
                rate,
                label=name,
                physical_dimension="uV",
                physical_range=(-100, 100),
            )
            for i, name in enumerate(LABELS)
        ],
        annotations=[EdfAnnotation(10.5, 0.5, "BAD fixture")],
    ).write(path)


def test_linked_interval_overlay_and_measured_movie(tmp_path):
    file = tmp_path / "interaction.edf"
    write_interactive_fixture(file)
    imported = import_recording(file, tmp_path, "Synth", recording_id="rec-interactive")
    config = {"reref": "recorded", "bandpass_enabled": False, "notch_enabled": False}
    prep = preprocess_recording(
        Path(imported["canonical_raw_path"]),
        tmp_path / "run",
        "rec-interactive",
        config=config,
        save_cleaned=True,
    )
    source = {
        "source": "single",
        "single": {
            "recording_id": "rec-interactive",
            "session_id": "Synthetic01",
            "participant_id": "Synth",
            "source_hash": imported["sha256"],
            "processing_run_id": "run",
            "raw_source": str(file),
            "epochs_path": prep["epochs_fif_path"],
        },
    }
    item = {"recording_id": "rec-interactive"}
    inspect = execute(dict(source, **item, action="inspect", montage=REVIEW), None)
    assert inspect["duration_s"] == 12
    assert len(inspect["montage"]["mapping"]) == 16
    assert inspect["montage"]["spatial_exclusions"] == {
        "Add_lead1": "unverified_position"
    }
    payload = dict(
        source,
        **item,
        action="waveform",
        mode="both",
        channels=LABELS[:3],
        time_range_s=[0, 12],
        spectrogram_channel=LABELS[0],
        cursor_channel=LABELS[0],
        cursors_s=[0.025, 0.075],
    )
    wave = execute(payload, None)
    assert wave["mode"] == "both" and len(wave["raw"]) == len(wave["cleaned"]) == 3
    assert any(a["start"] == 10.5 and a["end"] == 11 for a in wave["annotations"])
    assert [c["time_s"] for c in wave["cursors"]] == [0.025, 0.075]
    np.testing.assert_allclose(
        [c["uv"] for c in wave["cursors"]], [10, -10], atol=0.004
    )
    tf = wave["spectrogram"]
    values = np.array(tf["density_uv2_hz"])
    assert tf["frequency_hz"][values[:, 1].argmax()] == 10
    assert tf["frequency_hz"][values[:, -2].argmax()] == 20
    isolated = execute({**payload, "mode": "cleaned", "band_filter": "Alpha"}, None)
    assert isolated["cleaned"][0]["ptp_uv"] != wave["cleaned"][0]["ptp_uv"]
    clean = mne.io.read_raw_fif(tmp_path / "run" / "cleaned_raw.fif", verbose=False)
    assert "changed the EEG reference" in alignment_issue(
        clean, clean, {"reference_applied": "average"}
    )

    settings = {"montage": REVIEW, "log_power": True}
    req = dict(source, action="run", settings=settings)

    def generate(name, interval, **extra):
        return execute(
            dict(
                req,
                output=str(tmp_path / name),
                selections=[
                    dict(
                        item,
                        selection={
                            "time_range_s": interval,
                            "channels": LABELS,
                            "compare_raw": True,
                        },
                    )
                ],
                **extra,
            ),
            lambda _: None,
        )

    assert "at least 2 s" in generate("short", [0, 1])["items"][0]["issue"]
    assert generate("alpha", [0, 4])["items"][0]["status"] == "MAPPED"
    assert generate("beta", [6, 10])["items"][0]["status"] == "MAPPED"
    for name, band in (("alpha", "Alpha"), ("beta", "Beta")):
        folder = tmp_path / name / "item-0"
        table = pd.read_parquet(folder / "band_power.parquet").set_index(
            ["band", "channel"]
        )
        row = table.loc[(band, LABELS[0])]
        assert row.absolute_uv2 == pytest.approx(50.0, rel=0.002)
        assert row.relative_percent == pytest.approx(100.0, abs=0.02)
        assert row.log_power_db == pytest.approx(10 * np.log10(50), abs=0.01)
        assert ("Alpha", "Add_lead1") in table.index
        evidence = read_json(folder / "figure_manifest.json")
        assert evidence["interpolation"]["extrapolate"] == "head"
        assert "Head-edge values extrapolated" in (folder / "scalp.svg").read_text(
            encoding="utf-8"
        )
        assert all(
            len(panel["channels"]) == 16 and "Add_lead1" not in panel["channels"]
            for panel in evidence["panels"]
        )
        for panel in evidence["panels"]:
            lower, upper = panel["limits"]
            values = table.loc[panel["band"]].loc[panel["channels"], panel["metric"]]
            assert panel["values"] == pytest.approx(values.to_numpy())
            assert all(
                lower - 1e-12 <= value <= upper + 1e-12 for value in panel["values"]
            )
            if panel["metric"] == "relative_percent":
                assert 0 <= lower < upper <= 100
        assert {r for r in pd.read_parquet(folder / "psd.parquet").signal} == {
            "raw",
            "cleaned",
        }
    movie = {"band": "Alpha", "metric": "absolute_uv2", "window_s": 2, "step_s": 2}
    assert generate("movie", [0, 10], movie=movie)["items"][0]["status"] == "MAPPED"
    preview = execute(
        {"action": "preview", "output": str(tmp_path / "movie"), "item": 0}, None
    )
    frames = preview["movie"]["frames"]
    assert len(frames) == 5
    assert frames[0]["time_range_s"] == [0, 2] and frames[3]["time_range_s"] == [6, 8]
    assert frames[0]["values"][0] > 49 and frames[3]["values"][0] < 0.01
    assert frames[0]["png"] != frames[3]["png"]


def test_scipy_welch_and_stft_numerical_parity(tmp_path):
    rate = 200
    seconds = np.arange(8 * rate) / rate
    composite = (
        8.0 * np.sin(2 * np.pi * 2.5 * seconds)
        + 12.0 * np.sin(2 * np.pi * 10.0 * seconds)
        + 6.0 * np.sin(2 * np.pi * 20.0 * seconds)
    )
    file = tmp_path / "composite.edf"
    Edf(
        [
            EdfSignal(
                composite,
                rate,
                label=name,
                physical_dimension="uV",
                physical_range=(-200, 200),
            )
            for name in LABELS
        ]
    ).write(file)
    imported = import_recording(file, tmp_path, "SynthParity", recording_id="rec-parity")
    prep = preprocess_recording(
        Path(imported["canonical_raw_path"]),
        tmp_path / "run",
        "rec-parity",
        config={"reref": "recorded", "bandpass_enabled": False, "notch_enabled": False},
        save_cleaned=True,
    )
    source = {
        "source": "single",
        "single": {
            "recording_id": "rec-parity",
            "session_id": "Synth01",
            "participant_id": "SynthParity",
            "source_hash": imported["sha256"],
            "processing_run_id": "run",
            "raw_source": str(file),
            "epochs_path": prep["epochs_fif_path"],
        },
    }
    res = execute(
        dict(
            source,
            action="run",
            output=str(tmp_path / "out"),
            settings={"montage": REVIEW, "log_power": True},
            selections=[{"recording_id": "rec-parity", "selection": {"time_range_s": [0, 8], "channels": LABELS[:16]}}],
        ),
        lambda _: None,
    )
    assert res["items"][0]["status"] == "MAPPED"
    table = pd.read_parquet(tmp_path / "out" / "item-0" / "band_power.parquet").set_index(["band", "channel"])

    # Independent SciPy Welch parity against cleaned sample grid
    cleaned_sig = mne.io.read_raw_fif(tmp_path / "run" / "cleaned_raw.fif", verbose=False).get_data(
        picks=[LABELS[0]], units="uV"
    )[0]
    freqs, pxx = scipy_welch(cleaned_sig, fs=rate, window="hann", nperseg=400, noverlap=200, nfft=400, detrend="constant")
    ref_mask = (freqs >= 1.0) & (freqs <= 45.0)
    ref_total = float(np.trapezoid(pxx[ref_mask], x=freqs[ref_mask]))
    for band, (lo, hi), analytic_uv2 in (("Delta", (1.0, 4.0), 32.0), ("Alpha", (8.0, 13.0), 72.0), ("Beta", (13.0, 30.0), 18.0)):
        bmask = (freqs >= lo) & (freqs <= hi)
        scipy_abs = float(np.trapezoid(pxx[bmask], x=freqs[bmask]))
        scipy_rel = scipy_abs / ref_total * 100.0
        row = table.loc[(band, LABELS[0])]
        assert row.absolute_uv2 == pytest.approx(scipy_abs, rel=1e-5)
        assert row.absolute_uv2 == pytest.approx(analytic_uv2, rel=0.01)
        assert row.relative_percent == pytest.approx(scipy_rel, rel=1e-5)
        assert row.log_power_db == pytest.approx(10.0 * np.log10(scipy_abs), abs=1e-5)

    # Independent SciPy STFT spectrogram parity
    wave = execute(
        dict(
            source,
            action="waveform",
            recording_id="rec-parity",
            mode="cleaned",
            channels=[LABELS[0]],
            time_range_s=[0, 8],
            spectrogram_channel=LABELS[0],
        ),
        None,
    )
    tf = wave["spectrogram"]
    sf, st, sxx = scipy_spectrogram(cleaned_sig, rate, window="hann", nperseg=rate, noverlap=rate // 2, scaling="density", mode="psd")
    keep = sf <= 45
    np.testing.assert_allclose(tf["frequency_hz"], sf[keep])
    np.testing.assert_allclose(tf["times_s"], st)
    np.testing.assert_allclose(tf["density_uv2_hz"], sxx[keep], rtol=1e-5)


def test_gamma_unavailable_when_lowpass_excludes_band(tmp_path):
    file = tmp_path / "lowpass35.edf"
    write_interactive_fixture(file)
    imported = import_recording(file, tmp_path, "SynthLP", recording_id="rec-lp")
    prep = preprocess_recording(
        Path(imported["canonical_raw_path"]),
        tmp_path / "run",
        "rec-lp",
        config={"reref": "recorded", "bandpass_enabled": True, "lowcut_hz": 1.0, "highcut_hz": 35.0, "notch_enabled": False},
        save_cleaned=True,
    )
    out = tmp_path / "out_lp"
    execute(
        {
            "source": "single",
            "single": {
                "recording_id": "rec-lp",
                "session_id": "Synth01",
                "participant_id": "SynthLP",
                "source_hash": imported["sha256"],
                "processing_run_id": "run",
                "raw_source": str(file),
                "epochs_path": prep["epochs_fif_path"],
            },
            "action": "run",
            "output": str(out),
            "settings": {"montage": REVIEW},
            "selections": [{"recording_id": "rec-lp", "selection": {"channels": LABELS[:16]}}],
        },
        lambda _: None,
    )
    table = pd.read_parquet(out / "item-0" / "band_power.parquet")
    gamma_rows = table[table.band == "Gamma"]
    assert len(gamma_rows) == 16
    assert (gamma_rows.status == "outside_passband").all()
    assert gamma_rows.absolute_uv2.isna().all()


def test_eeg32_subband_preset_end_to_end(tmp_path):
    rate = 200
    seconds = np.arange(8 * rate) / rate
    sig = np.where(seconds < 4, 10.0 * np.sin(2 * np.pi * 9.0 * seconds), 10.0 * np.sin(2 * np.pi * 11.5 * seconds))
    file = tmp_path / "eeg32_alpha.edf"
    Edf(
        [
            EdfSignal(sig, rate, label=name, physical_dimension="uV", physical_range=(-100, 100))
            for name in LABELS
        ]
    ).write(file)
    imported = import_recording(file, tmp_path, "Synth32", recording_id="rec-32")
    prep = preprocess_recording(
        Path(imported["canonical_raw_path"]),
        tmp_path / "run",
        "rec-32",
        config={"reref": "recorded", "bandpass_enabled": False, "notch_enabled": False},
        save_cleaned=True,
    )
    out = tmp_path / "out_32"
    res = execute(
        {
            "source": "single",
            "single": {
                "recording_id": "rec-32",
                "session_id": "Synth01",
                "participant_id": "Synth32",
                "source_hash": imported["sha256"],
                "processing_run_id": "run",
                "raw_source": str(file),
                "epochs_path": prep["epochs_fif_path"],
            },
            "action": "run",
            "output": str(out),
            "settings": {"montage": REVIEW, "bands": {k: list(v) for k, v in EEG32_BANDS.items()}},
            "selections": [{"recording_id": "rec-32", "selection": {"time_range_s": [0, 4], "channels": LABELS[:16]}}],
        },
        lambda _: None,
    )
    assert res["items"][0]["status"] == "MAPPED"
    table = pd.read_parquet(out / "item-0" / "band_power.parquet").set_index(["band", "channel"])
    assert list(table.index.get_level_values("band").unique()) == list(EEG32_BANDS)
    assert table.loc[("Alpha1", LABELS[0])].absolute_uv2 > 45.0
    assert table.loc[("Alpha2", LABELS[0])].absolute_uv2 < 0.5
    assert (out / "item-0" / "scalp.png").is_file()


def test_settings_for_canonicalizes_alphabetized_json_bands_and_rejects_overlaps():
    alphabetized_default = {
        "Alpha": [8, 13],
        "Beta": [13, 30],
        "Delta": [1, 4],
        "Gamma": [30, 45],
        "Theta": [4, 8],
    }
    res = settings_for({"settings": {"bands": alphabetized_default}})
    assert list(res["bands"]) == ["Delta", "Theta", "Alpha", "Beta", "Gamma"]

    alphabetized_eeg32 = {k: list(EEG32_BANDS[k]) for k in sorted(EEG32_BANDS)}
    res_32 = settings_for({"settings": {"bands": alphabetized_eeg32}})
    assert list(res_32["bands"]) == list(EEG32_BANDS)

    with pytest.raises(ValueError, match="ordered, disjoint"):
        settings_for({"settings": {"bands": {"Delta": [1, 5], "Theta": [4, 8]}}})
    with pytest.raises(ValueError, match="ordered, disjoint"):
        settings_for({"settings": {"bands": {"Alpha": [13, 8]}}})
    with pytest.raises(ValueError, match="ordered, disjoint"):
        settings_for({"settings": {"window_s": 2, "bands": {"Alpha": [8.0, 8.5]}}})

