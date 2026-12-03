"""Resolve cleaned artifacts, run QEEG, and publish hashed local evidence."""

from __future__ import annotations

import base64
import re
import shutil
from bisect import bisect_right
from contextlib import ExitStack, contextmanager
from functools import lru_cache
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory

import mne
import numpy as np
from scipy.spatial import QhullError

from .batch import _exclusive
from .batch_sources import BatchSources, local_path, signature_of
from .importer import RecordCountMismatch, compute_sha256, edf_layout, probe_recording
from .qeeg_explorer import (
    channel_spectra_preview,
    compared_original,
    describe_channels,
    spectrum_artifact,
    spectrum_preview,
    waveform_request,
)
from .qeeg_figures import INTERPOLATION, export_figures, projected_electrodes
from .qeeg_spectral import BANDS, band_table, estimate, reviewed_montage, sensors
from .research_store import (
    KEYS,
    ResearchWorkspace,
    _load_batch,
    read_json,
    resolve_below,
    write_json,
)
from .timeline import active_timelines

NORMATIVE = "BLOCKED — VALIDATED REFERENCE REQUIRED"
SOFTWARE = {
    name: version(name)
    for name in ("mne", "numpy", "scipy", "matplotlib", "pandas", "pyarrow")
}


def catalog(request):
    source = request["source"]
    if source == "single":
        record = request["single"]
        return [record], {}, {}, []
    root = local_path(Path(request["path"])).resolve(strict=True)
    workspace = ResearchWorkspace(root) if source == "workspace" else None
    if source not in {"batch", "workspace"}:
        raise ValueError(
            "Choose a cleaned recording, completed batch or Research Workspace."
        )
    batch, dataset, _ = (
        _load_batch(root)
        if workspace is None
        else (workspace.batch, workspace.dataset, None)
    )
    log = workspace.log() if workspace else []
    reviews = {
        entry["subject"]: entry["payload"]["decision"]
        for entry in log
        if entry["event"] == "qc"
    }
    timelines = active_timelines(log)
    records = dataset["recordings"]
    unavailable = [
        dict(row, reason=row["status"])
        for row in batch["records"]
        if row["status"] != "SUCCEEDED"
    ]
    unavailable += [
        dict(record, reason="Excluded in Research Workspace")
        for record in records
        if reviews.get(record["recording_id"]) == "exclude"
    ]
    paths = {
        "batch": workspace.batch_dir if workspace else root,
        "reviews": reviews,
        "config_sha256": batch["config_sha256"],
        "sources": batch.get("request", {}).get("sources", []),
    }
    return (
        [r for r in records if reviews.get(r["recording_id"]) != "exclude"],
        paths,
        timelines,
        unavailable,
    )


def _approved_partial_metadata(record, approval=None):
    source_integrity = record.get("source_integrity") or {}
    if source_integrity.get("approved_partial"):
        return source_integrity
    if (
        isinstance(approval, dict)
        and approval.get("approved_partial")
        and approval.get("source_sha256") == record.get("source_hash")
    ):
        return approval
    return None


def verify_original(record, file, *, approval=None):
    if compute_sha256(file) != record["source_hash"]:
        raise ValueError(
            "CORRUPT_SOURCE: Original EEG SHA-256 does not match the registered recording."
        )
    if file.suffix.lower() in {".edf", ".bdf"}:
        try:
            return edf_layout(file)
        except RecordCountMismatch as exc:
            checked = probe_recording(file)
            si = checked.get("source_integrity") or {}
            if si.get("status") == "HEADER_COUNT_MISMATCH":
                return {**si, "incomplete": True, "header_count_mismatch": True}
            meta = _approved_partial_metadata(record, approval)
            if meta is not None and si.get("status") == "RECOVERABLE_PARTIAL":
                return {
                    **si,
                    "incomplete": True,
                    "approved_partial": True,
                    "reviewer": meta.get("reviewer"),
                }
            raise ValueError(f"CORRUPT_SOURCE: {exc}") from exc
        except ValueError as exc:
            raise ValueError(f"CORRUPT_SOURCE: {exc}") from exc
    return {}


@contextmanager
def original_file(record, paths):
    if record.get("raw_source"):
        yield Path(record["raw_source"])
        return
    sources = paths.get("sources", [])
    if not sources or not all(Path(source).exists() for source in sources):
        yield None
        return
    with ExitStack() as stack:
        inventory = BatchSources([Path(source) for source in sources], stack)
        destination = Path(
            stack.enter_context(TemporaryDirectory(prefix="qeeg-original-"))
        )
        yield inventory.materialize(record["source"], destination)


def input_files(record, paths, header_only=False):
    rec = record["recording_id"]
    integrity = record.get("source_integrity")
    approval = None
    if paths:
        base = resolve_below(paths["batch"], record["folder"])
        if "partial_import_review.json" in (record.get("artifacts") or {}):
            approval = read_json(
                ResearchWorkspace.verified(paths["batch"], record, "partial_import_review.json")
            )
    else:
        epochs_path = Path(record["epochs_path"])
        base = epochs_path.parent.resolve(strict=True)
        for cand in (base / "partial_import_review.json", base.parent / "partial_import_review.json"):
            if cand.is_file():
                approval = read_json(cand)
                break
    legacy_batch = (
        paths
        and integrity is None
        and str(record.get("source", "")).lower().endswith((".edf", ".bdf"))
    )
    if record.get("raw_source") or (legacy_batch and not header_only):
        with original_file(record, paths) as original:
            integrity = verify_original(record, original, approval=approval) if original else None
    if integrity is None and isinstance(approval, dict) and (approval.get("approved_partial") or approval.get("header_count_mismatch")):
        integrity = {**approval, "incomplete": True}
    if paths:
        def verified(name):
            if not header_only:
                return ResearchWorkspace.verified(paths["batch"], record, name)
            if name not in record["artifacts"]:
                raise ValueError(f"No published {name} for {rec}.")
            return resolve_below(base, name)

        fif = verified("cleaned_raw.fif")
        manifest_file = ResearchWorkspace.verified(
            paths["batch"], record, "preprocessing_manifest.json"
        )
        mode = "cleaned_continuous_fif"
    else:
        manifest_file = resolve_below(base, "preprocessing_manifest.json")
        mode = (
            "cleaned_continuous_fif"
            if (base / "cleaned_raw.fif").is_file()
            else "retained_epochs_fif"
        )
        fif = resolve_below(
            base,
            "cleaned_raw.fif" if mode == "cleaned_continuous_fif" else epochs_path.name,
        )
    manifest = read_json(manifest_file)
    if (
        manifest.get("source_recording_id") != rec
        or not manifest["qc_summary"]["qc_passed"]
    ):
        raise ValueError(
            "Preprocessing lineage or QC does not authorize this recording."
        )
    inst = (
        mne.io.read_raw_fif(fif, preload=False, verbose=False)
        if mode == "cleaned_continuous_fif"
        else mne.read_epochs(fif, preload=False, verbose=False)
    )
    # Check split FIF constituents, including older lazy-loaded epoch files.
    members = (
        inst.filenames
        if mode == "cleaned_continuous_fif"
        else [part.fid.name for part in inst._raw]
    )
    hashes = {}
    for member in members:
        name = Path(member).name
        if resolve_below(base, name) != Path(member).resolve(strict=True):
            raise ValueError("A split FIF path leaves the processing folder.")
        if not header_only:
            if paths and name == fif.name:
                hashes[name] = record["artifacts"][name]
            else:
                checked = (
                    ResearchWorkspace.verified(paths["batch"], record, name)
                    if paths
                    else base / name
                )
                hashes[name] = (
                    record["artifacts"][name] if paths else compute_sha256(checked)
                )
    if (
        not header_only
        and "cleaned_sha256" in manifest
        and hashes.get(fif.name) != manifest["cleaned_sha256"]
    ):
        raise ValueError("The cleaned FIF changed since preprocessing completed.")
    if not np.isclose(
        float(inst.info["sfreq"]), float(manifest["sfreq_hz"]), rtol=0, atol=1e-6
    ):
        raise ValueError("Sampling rate differs from preprocessing provenance.")
    return (
        inst,
        manifest,
        mode,
        {
            "fif": hashes,
            "processing_manifest_sha256": compute_sha256(manifest_file),
            "source_integrity": integrity,
        },
    )


def settings_for(request):
    settings = request.get("settings", {})
    window, overlap, fft = (
        float(settings.get(k, default))
        for k, default in (("window_s", 2), ("overlap", 0.5), ("fft_multiplier", 1))
    )
    low, high = map(float, settings.get("reference_hz", [1, 45]))
    if not (
        1 <= window <= 16
        and 0 <= overlap <= 0.75
        and fft in {1, 2, 4}
        and 0 <= low < high <= 250
    ):
        raise ValueError(
            "Use 1–16 s Welch windows, 0–75% overlap, FFT multiplier 1/2/4, and an ordered reference range."
        )
    raw_bands = settings.get("bands", BANDS)
    if not isinstance(raw_bands, dict) or not 1 <= len(raw_bands) <= 8:
        raise ValueError("Choose 1–8 ordered frequency bands.")
    parsed = []
    for name, bounds in raw_bands.items():
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 _-]{0,23}", name):
            raise ValueError("Band labels must be 1–24 letters, digits, spaces, _ or -.")
        if not isinstance(bounds, (list, tuple)) or len(bounds) != 2:
            raise ValueError(f"Band {name} requires two numeric boundary frequencies.")
        left, right = float(bounds[0]), float(bounds[1])
        if not (np.isfinite(left) and np.isfinite(right) and 0 <= left < right <= 250):
            raise ValueError(
                "Band ranges must be ordered, disjoint and at least two native frequency bins wide."
            )
        parsed.append((left, right, name))
    parsed.sort(key=lambda item: (item[0], item[1]))
    bands = {}
    end = 0.0
    for left, right, name in parsed:
        if not end <= left < right <= 250 or right - left < 2 / window:
            raise ValueError(
                "Band ranges must be ordered, disjoint and at least two native frequency bins wide."
            )
        bands[name] = [left, right]
        end = right
    contours = settings.get("contours", 0)
    if type(contours) is not int or not 0 <= contours <= 8:
        raise ValueError("Choose 0–8 contour levels.")
    color_scale = settings.get("color_scale", "independent")
    if color_scale not in {"independent", "shared"}:
        raise ValueError("Choose 'independent' or 'shared' color scaling.")
    interpolation = settings.get("interpolation", "linear")
    if interpolation not in {"linear", "cubic", "nearest"}:
        raise ValueError("Choose 'linear', 'cubic', or 'nearest' topomap interpolation.")
    return {
        "window_s": window,
        "overlap": overlap,
        "fft_multiplier": int(fft),
        "reference_hz": [low, high],
        "bands": bands,
        "labels": bool(settings.get("labels", False)),
        "contours": contours,
        "color_scale": color_scale,
        "interpolation": interpolation,
        "show_markers": settings.get("show_markers", True) is not False,
        "montage": settings.get("montage", {}),
        "log_power": settings.get("log_power") is True,
    }


def union(spans):
    out = []
    for a, b in sorted(spans):
        if b <= a:
            continue
        if out and a <= out[-1][1]:
            out[-1] = out[-1][0], max(out[-1][1], b)
        else:
            out.append((a, b))
    return out


def selected_spans(retained, requested, rejected):
    events = {}
    for column, inputs in enumerate((retained, requested, rejected)):
        for start, end in union(inputs):
            events.setdefault(start, [0, 0, 0])[column] += 1
            events.setdefault(end, [0, 0, 0])[column] -= 1
    current, start, result = [0, 0, 0], None, []
    for tick, changes in sorted(events.items()):
        current = [
            before + change for before, change in zip(current, changes, strict=True)
        ]
        if current == [1, 1, 0] and start is None:
            start = tick
        elif current != [1, 1, 0] and start is not None:
            result.append((start, tick))
            start = None
    return result


def verified_condition(record, timeline, selection, rate, size):
    if not selection:
        return [(0, size)], None
    if (
        not timeline
        or timeline["id"] != selection.get("review_id")
        or timeline["payload"]["recording_sha256"] != record["source_hash"]
    ):
        raise ValueError(
            "REVIEW_REQUIRED: select a condition from the current verified timeline."
        )
    rows = [
        row
        for row in timeline["payload"]["intervals"]
        if row["condition"] == selection["condition"]
    ]
    if not rows or any(
        row["verification_status"] != "VERIFIED"
        or any(row[k] != record[k] for k in KEYS)
        or not 0 <= row["start_sample"] < row["end_sample"] <= size
        or not np.isclose(row["start_s"] * rate, row["start_sample"], atol=1e-6, rtol=0)
        or not np.isclose(row["end_s"] * rate, row["end_sample"], atol=1e-6, rtol=0)
        for row in rows
    ):
        raise ValueError(
            "Verified condition does not match the cleaned EEG sample grid."
        )
    return [(row["start_sample"], row["end_sample"]) for row in rows], {
        "review_id": timeline["id"],
        "reviewer": timeline["reviewer"],
        "workbook_sha256": timeline["payload"]["workbook_sha256"],
        "source_rows": [row["source_row"] for row in rows],
    }


def time_samples(interval, rate, size, minimum=1):
    if not isinstance(interval, (list, tuple)) or len(interval) != 2:
        raise ValueError("Enter a start and end time in seconds.")
    start, end = map(float, interval)
    if not 0 <= start < end <= size / rate + 1e-8:
        raise ValueError("Select an ordered time range inside the cleaned recording.")
    left, right = round(start * rate), min(size, round(end * rate))
    if right - left < minimum:
        raise ValueError(f"Select at least {minimum / rate:g} s for this analysis.")
    return left, right


def analyze(record, opened, timeline, selection, settings, role, *, raw=None):
    inst, manifest, mode, hashes = opened
    channels, excluded = sensors(inst, manifest)
    selection = selection or {}
    selected = selection.get("channels")
    if selected is not None:
        if (
            not isinstance(selected, list)
            or not selected
            or any(name not in inst.ch_names for name in selected)
        ):
            raise ValueError("Choose one or more known recording channels.")
        excluded.update(
            {
                name: "outside_channel_selection"
                for name in channels
                if name not in selected
            }
        )
        channels = [name for name in channels if name in selected]
    if not 1 <= len(channels) <= 256:
        raise ValueError("QEEG supports 1–256 eligible EEG channels.")
    rate = float(inst.info["sfreq"])
    window = round(settings["window_s"] * rate)
    overlap = round(settings["overlap"] * window)
    n_fft = window * settings["fft_multiplier"]
    if not 4 <= window or n_fft * len(channels) > 2_000_000:
        raise ValueError("Sampling and FFT settings exceed the QEEG memory budget.")
    floor, ceiling = manifest["effective_passband_hz"]
    limits = max(floor, 0.0), min(ceiling, rate / 2, (n_fft // 2) * rate / n_fft)
    reference = (
        max(limits[0], settings["reference_hz"][0]),
        min(limits[1], settings["reference_hz"][1]),
    )
    if reference[1] - reference[0] < rate / window:
        raise ValueError("Relative-power reference has insufficient passband coverage.")
    retained = [
        (round(a * rate), round(b * rate)) for a, b in manifest["time_intervals_s"]
    ]
    if not retained:
        raise ValueError("No retained EEG intervals are available.")
    rejected = [
        (round(row["window_start_s"] * rate), round(row["window_end_s"] * rate))
        for row in manifest.get("epoch_decisions", [])
        if row["qc_status"] == "rejected"
    ]
    if mode == "cleaned_continuous_fif":
        size = int(inst.n_times)

        def read(left, right):
            return inst.get_data(
                picks=channels,
                start=left,
                stop=right,
                reject_by_annotation="NaN",
                units="uV",
            )
    else:
        size = retained[-1][1]
        if (
            len(retained) != len(inst)
            or sorted(retained) != retained
            or any(end - start != len(inst.times) for start, end in retained)
            or len(inst.times) * len(channels) > 2_000_000
        ):
            raise ValueError(
                "Retained epoch timestamps or size do not match the saved FIF."
            )
        starts = [a for a, _ in retained]

        @lru_cache(maxsize=1)
        def epoch(index):
            return inst.get_data(
                picks=channels, item=[index], units="uV", verbose=False
            )[0]

        def read(left, right):
            parts = []
            while left < right:
                index = bisect_right(starts, left) - 1
                a, b = retained[index]
                end = min(right, b)
                if end <= left:
                    raise ValueError("Retained epochs contain an unverified gap.")
                parts.append(epoch(index)[:, left - a : end - a])
                left = end
            return np.concatenate(parts, axis=1)

    if any(not 0 <= a < b <= size for a, b in retained):
        raise ValueError("Retained intervals leave the cleaned recording.")
    requested, review = verified_condition(
        record, timeline, selection if "condition" in selection else None, rate, size
    )
    interval = selection.get("time_range_s")
    exact = time_samples(interval, rate, size, window) if interval is not None else None
    if exact:
        requested = selected_spans(requested, [exact], [])
    spans = selected_spans(retained, requested, rejected)
    cfg = manifest["config"]
    flat_uv, clip_uv = float(cfg["flatline_uv"]), float(cfg["clip_uv"])
    raw_spectrum = None
    if raw is not None:
        original = read

        def read(left, right):
            return np.concatenate(
                (
                    original(left, right),
                    raw.get_data(
                        picks=channels,
                        start=left,
                        stop=right,
                        reject_by_annotation="NaN",
                        units="uV",
                    ),
                )
            )

    density, frequency, counts = estimate(
        spans,
        read,
        len(channels) * (2 if raw is not None else 1),
        rate,
        window,
        overlap,
        n_fft,
        flat_uv,
        clip_uv,
        paired=raw is not None,
    )
    if raw is not None:
        raw_spectrum = density[len(channels) :]
        density, counts = density[: len(channels)], counts[: len(channels)]
    if exact and not np.any(counts):
        raise ValueError(
            "This interval has no complete artifact-free Welch windows. Select a longer retained interval."
        )
    rows = band_table(
        channels,
        density,
        frequency,
        limits,
        reference,
        counts,
        settings["bands"],
        rate=rate,
    )
    if settings["log_power"]:
        for row in rows:
            power = row["absolute_uv2"]
            row["log_power_db"] = (
                float(10 * np.log10(power)) if power is not None and power > 0 else None
            )
    raw_rows = (
        band_table(
            channels,
            raw_spectrum,
            frequency,
            limits,
            reference,
            counts,
            settings["bands"],
            rate=rate,
        )
        if raw is not None
        else []
    )
    mapped = [ch for ch, count in zip(channels, counts, strict=True) if count]
    excluded.update(
        {
            ch: "no_usable_welch_windows"
            for ch, count in zip(channels, counts, strict=True)
            if not count
        }
    )
    montage, evidence = (
        reviewed_montage(inst, mapped, settings["montage"])
        if mapped
        else (
            None,
            {
                "source": "unavailable",
                "issue": "No artifact-free Welch windows are available.",
            },
        )
    )
    rows = (
        [row for row in rows if row["channel"] in mapped]
        if mapped and not exact
        else rows
    )
    identity = {
        **{key: record[key] for key in KEYS},
        "condition": selection.get("condition") if selection else None,
    }
    reference_channels = (
        sorted(
            inst.ch_names[pick]
            for pick in mne.pick_types(inst.info, eeg=True, exclude="bads")
        )
        if manifest["reference_applied"] == "average"
        else []
    )
    spectral = {
        "method": "MNE Welch",
        "window": "Hann (periodic)",
        "detrend": "segment mean",
        "rate_hz": rate,
        "window_samples": window,
        "overlap_samples": overlap,
        "n_fft": n_fft,
        "bin_spacing_hz": rate / n_fft,
        "native_resolution_hz": rate / window,
        "band_integration": "trapezoidal with linear interpolation at exact edges",
        "units": {"density": "µV²/Hz", "absolute": "µV²", "relative": "%"},
        "measured_range_hz": limits,
        "effective_reference_hz": reference,
        "log_power_reference_uv2": 1 if settings["log_power"] else None,
        "applied_reference": manifest["reference_applied"],
        "average_reference_channels": reference_channels,
        "auxiliary_reference_contributors": [
            ch
            for ch in reference_channels
            if excluded.get(ch) == "auxiliary_or_reference"
        ],
    }
    return {
        "identity": identity,
        "positions": montage,
        "rows": [dict(row, **identity, role=role) for row in rows],
        "raw_rows": [
            dict(row, **identity, role="Raw (matched windows)") for row in raw_rows
        ],
        "density": {
            "frequency_hz": frequency,
            "channels": channels,
            "cleaned": density,
            "raw": raw_spectrum,
            "accepted_windows": counts,
        },
        "evidence": {
            "identity": identity,
            "input_type": mode,
            "source_sha256": record["source_hash"],
            "source_integrity": hashes.get("source_integrity"),
            "processing_run_id": record["processing_run_id"],
            "input_hashes": hashes,
            "batch_config_sha256": record.get("batch_config_sha256"),
            "qc_review": record.get("qc_review"),
            "timeline_review": review,
            "time_range_samples": exact,
            "time_range_s": [sample / rate for sample in exact] if exact else None,
            "requested_channels": selected,
            "montage": evidence,
            "spectral": spectral,
            "band_eligibility": {
                row["band"]: row["eligibility"]
                for row in rows
                if "eligibility" in row
            },
            "processing": manifest,
            "excluded_channels": excluded,
            "accepted_window_counts": dict(zip(channels, counts.tolist(), strict=True)),
            "requested_samples": sum(b - a for a, b in union(requested)),
            "eligible_samples": sum(b - a for a, b in spans),
            "eligible_sample_spans": spans,
            "qc_policy": "Union retained spans; remove rejected-span intersections where recorded; "
            "exclude BAD annotations, nonfinite, flat or over-limit windows per channel.",
        },
    }


def check_pair(before, after):
    left, right = (row["evidence"] for row in (before, after))
    fields = ("spectral", "input_type")
    if any(left[field] != right[field] for field in fields) or any(
        left["processing"][key] != right["processing"][key]
        for key in (
            "config",
            "reference_applied",
            "interp_applied",
            "ica_applied",
            "notch_applied_hz",
        )
    ):
        raise ValueError(
            "Pre/post sampling, reference, preprocessing or QC settings differ."
        )
    keys = ("source", "positions_m", "mapping")
    if (
        left["montage"].get("issue")
        or right["montage"].get("issue")
        or any(left["montage"].get(key) != right["montage"].get(key) for key in keys)
        or [row["channel"] for row in before["rows"]]
        != [row["channel"] for row in after["rows"]]
    ):
        raise ValueError(
            "Pre/post maps require the same verified montage and usable channel schema."
        )


def movie_for(record, opened, timeline, selection, settings, analysis, config):
    start_end = analysis["evidence"]["time_range_samples"]
    positions = analysis["positions"]
    if not start_end or positions is None:
        raise ValueError(
            "A brain movie needs a selected time range and a verified scalp montage."
        )
    band, metric = config.get("band"), config.get("metric")
    if band not in settings["bands"] or metric not in {
        "absolute_uv2",
        "relative_percent",
        "log_power_db",
    }:
        raise ValueError("Choose a supported movie band and power metric.")
    if metric == "log_power_db" and not settings["log_power"]:
        raise ValueError("Enable log power before generating a log-power movie.")
    rate = analysis["evidence"]["spectral"]["rate_hz"]
    duration, interval = float(config["window_s"]), float(config["step_s"])
    if not settings["window_s"] <= duration <= 30 or not 0.25 <= interval <= 30:
        raise ValueError(
            "Use a movie window at least as long as Welch and a step from .25 to 30 s."
        )
    window, step = round(duration * rate), max(1, round(interval * rate))
    start, end = start_end
    offsets = range(start, end - window + 1, step)
    if not 1 <= len(offsets) <= 24:
        raise ValueError(
            "Select a range, window and step that produce 1–24 movie frames."
        )
    frames = []
    for left in offsets:
        bounds = [left / rate, (left + window) / rate]
        frame = {
            "time_range_s": bounds,
            "values": None,
            "reason": "Insufficient verified power in this frame.",
        }
        try:
            measured = analyze(
                record,
                opened,
                timeline,
                {**selection, "time_range_s": bounds},
                settings,
                "Recording",
            )
        except ValueError as error:
            frame["reason"] = str(error)
        else:
            values = {
                row["channel"]: row.get(metric)
                for row in measured["rows"]
                if row["band"] == band
            }
            ordered = [values.get(name) for name in positions.ch_names]
            if all(value is not None and np.isfinite(value) for value in ordered):
                frame.update(values=ordered, reason=None)
        frames.append(frame)
    return {
        "band": band,
        "metric": metric,
        "frames": frames,
        "channels": positions.ch_names,
        "window_samples": window,
        "step_samples": step,
        "rate_hz": rate,
    }


def checkpoint(folder, digest):
    path = resolve_below(folder, "figure_manifest.json")
    manifest = read_json(path)
    if manifest["fingerprint"] != digest:
        raise ValueError("Analysis inputs changed. Start a new QEEG job.")
    for table in (manifest["artifacts"], manifest.get("panel_artifacts") or {}):
        for name, expected in table.items():
            if compute_sha256(resolve_below(folder, name)) != expected:
                raise ValueError("QEEG export checksum changed. Start a new job.")
    return manifest


def publish(folder, results, settings, digest, pair_review, movie=None):
    if len(results) == 2:
        check_pair(*results)
    with TemporaryDirectory(prefix=".qeeg-", dir=folder.parent) as temp:
        stage = Path(temp) / "publish"
        stage.mkdir()
        issue = next(
            (
                r["evidence"]["montage"]["issue"]
                for r in results
                if r["evidence"]["montage"]["issue"]
            ),
            None,
        )
        try:
            panels = export_figures(stage, results, settings["bands"], settings)
        except QhullError:
            panels, issue = (
                [],
                "Electrode geometry could not be interpolated. Channel power is available.",
            )
        spectrum_artifact(stage, results)
        frames = None
        if movie:
            from .qeeg_figures import export_movie

            frames = export_movie(stage, movie, results[0]["positions"])
        electrodes = (
            projected_electrodes(results[0]["positions"])
            if panels and results[0]["positions"] is not None
            else []
        )
        evidence = {
            "schema": 2,
            "fingerprint": digest,
            "pair_review": pair_review,
            "settings": settings,
            "interpolation": {**INTERPOLATION, "image_interp": settings["interpolation"]},
            "inputs": [r["evidence"] for r in results],
            "incomplete_source": any(
                bool(
                    (
                        r["evidence"].get("source_integrity")
                        or (r["evidence"].get("input_hashes") or {}).get("source_integrity")
                        or {}
                    ).get("incomplete")
                )
                for r in results
            ),
            "software_versions": SOFTWARE,
            "normative": NORMATIVE,
            "electrodes": electrodes,
            "panels": panels,
            "movie": frames,
            "band_eligibility": results[0]["evidence"].get("band_eligibility")
            if results
            else None,
            "code": next(
                (
                    r["evidence"]["montage"].get("code")
                    for r in results
                    if r["evidence"]["montage"].get("code")
                ),
                None,
            ),
            "status": "MAPPED" if panels else "NUMERIC_ONLY",
            "issue": issue
            or (None if panels else "No bands have usable scalp values."),
            "methods": "Band power is integrated Welch density. Each channel is weighted equally in the figure. "
            "Maps depict interpolated scalp-sensor measurements. Paired differences are descriptive.",
        }
        write_json(
            stage / "methods.json", {k: v for k, v in evidence.items() if k != "panels"}
        )
        all_hashes = {
            file.name: compute_sha256(file) for file in sorted(stage.iterdir())
        }
        evidence["artifacts"] = {
            name: digest_hex
            for name, digest_hex in all_hashes.items()
            if not name.startswith("panel-")
        }
        panel_hashes = {
            name: digest_hex
            for name, digest_hex in all_hashes.items()
            if name.startswith("panel-")
        }
        if panel_hashes:
            evidence["panel_artifacts"] = panel_hashes
        write_json(stage / "figure_manifest.json", evidence)
        stage.rename(folder)
    try:
        from .analysis_artifacts import write_qeeg_analysis

        all_rows = [row for r in results for row in r["rows"]]
        analysis_id = f"{folder.parent.name}-{folder.name}"
        write_qeeg_analysis(
            folder,
            analysis_id=analysis_id,
            evidence_manifest=evidence,
            rows=all_rows,
            source_folder=folder,
        )
        if folder.parent.parent.name == "qeeg" and folder.parent.parent.parent.name == "data":
            write_qeeg_analysis(
                folder.parent.parent.parent.parent,
                analysis_id=analysis_id,
                evidence_manifest=evidence,
                rows=all_rows,
                source_folder=folder,
            )
    except Exception:
        pass
    return evidence


def planned(request, records):
    by_id = {record["recording_id"]: record for record in records}
    selected = request.get("selections")
    if not isinstance(selected, list) or not 1 <= len(selected) <= 128:
        raise ValueError("Select 1–128 eligible recording or condition entries.")
    pairs = [(by_id[row["recording_id"]], row.get("selection")) for row in selected]
    if len({signature_of(row) for row in selected}) != len(selected):
        raise ValueError("Each selected recording and condition must be distinct.")
    review = str(request.get("pair_reviewer") or "").strip()
    if review:
        if (
            len(review) > 80
            or len(pairs) != 2
            or pairs[0][0]["participant_id"] != pairs[1][0]["participant_id"]
        ):
            raise ValueError(
                "A reviewed pair needs exactly two selections for the same participant."
            )
        if (
            pairs[0][0]["recording_id"] != pairs[1][0]["recording_id"]
            and pairs[0][0]["session_id"] == pairs[1][0]["session_id"]
        ):
            raise ValueError(
                "A pre/post recording pair must have distinct session IDs."
            )
        return [pairs], review
    return [[pair] for pair in pairs], None


def generate_batch_report_pdf(pdf_path, study_name, req_stored, summary_df, output_dir, exported_items):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.image as mpimg
    import matplotlib.pyplot as plt
    from matplotlib.backends.backend_pdf import PdfPages

    with PdfPages(pdf_path) as pdf:
        # Page 1: Cover & Summary
        fig = plt.figure(figsize=(8.5, 11))
        fig.patch.set_facecolor("#111216")
        ax = fig.add_subplot(111)
        ax.axis("off")
        ax.text(0.5, 0.90, "QEEG Brain Mapping Batch Report", color="#F5F5F6", fontsize=20, weight="bold", ha="center")
        ax.text(0.5, 0.85, f"Study: {study_name} · Run: {output_dir.name}", color="#E5484D", fontsize=12, ha="center")
        ax.text(0.5, 0.81, "Offline Research Workstation · Windows x64", color="#A5A8B1", fontsize=10, ha="center")

        # Summary text
        y = 0.73
        ax.text(0.1, y, f"Total Processed Recordings: {len(summary_df)}", color="#F5F5F6", fontsize=11, weight="bold")
        y -= 0.04
        succ = (summary_df["status"] == "MAPPED").sum() if not summary_df.empty and "status" in summary_df.columns else 0
        ax.text(0.1, y, f"Successfully Mapped: {succ} · Other/Review: {len(summary_df) - succ}", color="#45B692", fontsize=10)
        y -= 0.05

        # Table of participants (first 25 rows)
        if not summary_df.empty:
            cols = ["participant_id", "session_id", "recording_id", "status", "spatial_mode"]
            display_cols = [c for c in cols if c in summary_df.columns]
            table_data = summary_df[display_cols].head(25).values.tolist()
            table = ax.table(
                cellText=table_data,
                colLabels=[c.replace("_", " ").title() for c in display_cols],
                loc="center",
                bbox=[0.08, 0.15, 0.84, 0.50],
            )
            table.auto_set_font_size(False)
            table.set_fontsize(8)
            for key, cell in table.get_celld().items():
                cell.set_text_props(color="#F5F5F6")
                cell.set_facecolor("#17191E" if key[0] > 0 else "#202229")
                cell.set_edgecolor("#30333C")

        ax.text(0.5, 0.05, "NON-DIAGNOSTIC RESEARCH DATA · EEG RESEARCH WORKSTATION", color="#717684", fontsize=8, ha="center")
        pdf.savefig(fig)
        plt.close(fig)

        # Subsequent pages for participants with scalp.png
        for idx in exported_items:
            item_dir = output_dir / f"item-{idx}"
            png_file = item_dir / "scalp.png"
            if not png_file.exists():
                continue
            try:
                img = mpimg.imread(png_file)
                p_fig = plt.figure(figsize=(11, 8.5))
                p_fig.patch.set_facecolor("#111216")
                p_ax = p_fig.add_subplot(111)
                p_ax.imshow(img)
                p_ax.axis("off")
                sub_label = f"Item {idx}"
                man_file = item_dir / "figure_manifest.json"
                if man_file.exists():
                    try:
                        m_data = read_json(man_file)
                        ident = (m_data.get("inputs") or [{}])[0].get("identity") or {}
                        sub_label = f"{ident.get('participant_id', '')} / {ident.get('session_id', '')} · {ident.get('recording_id', '')}"
                    except Exception:
                        pass
                p_fig.suptitle(sub_label, color="#F5F5F6", fontsize=14, y=0.96, weight="bold")
                pdf.savefig(p_fig)
                plt.close(p_fig)
            except Exception:
                if "p_fig" in locals():
                    plt.close(p_fig)


def bulk_export(request, progress=None):
    import pandas as pd

    output_dir = Path(request["output"])
    outcome_file = output_dir / "outcome.json"
    if not outcome_file.exists():
        raise ValueError("QEEG outcome.json not found in output folder.")
    outcome = read_json(outcome_file)
    req_file = output_dir / "request.json"
    req_stored = read_json(req_file) if req_file.exists() else {}

    export_dest = Path(request.get("export_dir") or (output_dir / "bulk_export"))
    export_dest.mkdir(parents=True, exist_ok=True)

    items_to_export = request.get("items")
    requested_formats = set(request.get("formats") or ["png", "svg", "pdf", "csv", "parquet", "json"])
    study_name = request.get("study_name") or "QEEG_Study"

    participants_dir = export_dest / "participants"
    participants_dir.mkdir(parents=True, exist_ok=True)

    summary_rows = []
    cohort_frames = []
    exported_items = []
    manifest_artifacts = {}

    for item_meta in outcome.get("items", []):
        idx = item_meta["item"]
        if items_to_export is not None and idx not in items_to_export:
            continue
        if item_meta.get("status") == "FAILED":
            continue

        item_dir = output_dir / f"item-{idx}"
        manifest_path = item_dir / "figure_manifest.json"
        if not manifest_path.exists():
            continue
        manifest = read_json(manifest_path)
        first_input = (manifest.get("inputs") or [{}])[0]
        ident = first_input.get("identity") or {}
        sub_id = ident.get("participant_id") or f"sub-{idx:03d}"
        ses_id = ident.get("session_id") or "ses-01"
        rec_id = ident.get("recording_id") or f"rec-{idx:03d}"

        dest_sub_dir = participants_dir / sub_id / ses_id / rec_id
        dest_sub_dir.mkdir(parents=True, exist_ok=True)

        for art_name in manifest.get("artifacts", {}):
            ext = art_name.split(".")[-1].lower()
            if ext in requested_formats or art_name in {"figure_manifest.json", "methods.json"}:
                src_art = item_dir / art_name
                if src_art.exists():
                    dst_art = dest_sub_dir / art_name
                    shutil.copy2(src_art, dst_art)
                    rel_path = str(dst_art.relative_to(export_dest)).replace("\\", "/")
                    manifest_artifacts[rel_path] = compute_sha256(dst_art)

        for p_name in manifest.get("panel_artifacts", {}):
            src_p = item_dir / p_name
            if src_p.exists():
                dst_p = dest_sub_dir / p_name
                dst_p.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_p, dst_p)
                rel_p = str(dst_p.relative_to(export_dest)).replace("\\", "/")
                manifest_artifacts[rel_p] = compute_sha256(dst_p)

        p_csv = item_dir / "band_power.csv"
        p_parquet = item_dir / "band_power.parquet"
        item_df = None
        if p_parquet.exists():
            try:
                item_df = pd.read_parquet(p_parquet)
            except Exception:
                item_df = None
        if item_df is None and p_csv.exists():
            try:
                item_df = pd.read_csv(p_csv)
            except Exception:
                item_df = None

        summary_row = {
            "participant_id": sub_id,
            "session_id": ses_id,
            "recording_id": rec_id,
            "status": manifest.get("status", "MAPPED"),
            "spatial_mode": manifest.get("spatial_mode", "full_scalp"),
            "mapped_channels": len((first_input.get("montage") or {}).get("mapping") or {}),
            "passband_hz": "-".join(str(x) for x in (first_input.get("processing") or {}).get("effective_passband_hz") or []),
        }

        if item_df is not None and not item_df.empty:
            item_df_copy = item_df.copy()
            item_df_copy["participant_id"] = sub_id
            cohort_frames.append(item_df_copy)
            for band in ["Delta", "Theta", "Alpha", "Beta", "Gamma"]:
                band_sub = item_df[item_df["band"] == band]
                if not band_sub.empty and "absolute_uv2" in band_sub.columns:
                    val = band_sub["absolute_uv2"].dropna()
                    if not val.empty:
                        summary_row[f"{band.lower()}_mean_uv2"] = float(val.mean())

        summary_rows.append(summary_row)
        exported_items.append(idx)

    summary_df = pd.DataFrame(summary_rows)
    summary_csv = export_dest / "batch_summary.csv"
    summary_df.to_csv(summary_csv, index=False)
    manifest_artifacts["batch_summary.csv"] = compute_sha256(summary_csv)

    cohort_dir = export_dest / "cohort"
    cohort_dir.mkdir(parents=True, exist_ok=True)
    if len(cohort_frames) >= 2:
        all_cohort_df = pd.concat(cohort_frames, ignore_index=True)
        cohort_csv = cohort_dir / "cohort_band_power.csv"
        all_cohort_df.to_csv(cohort_csv, index=False)
        manifest_artifacts["cohort/cohort_band_power.csv"] = compute_sha256(cohort_csv)

        try:
            cohort_parquet = cohort_dir / "cohort_band_power.parquet"
            all_cohort_df.to_parquet(cohort_parquet)
            manifest_artifacts["cohort/cohort_band_power.parquet"] = compute_sha256(cohort_parquet)
        except Exception:
            pass

        if "absolute_uv2" in all_cohort_df.columns:
            stats = all_cohort_df.groupby(["band", "channel"])["absolute_uv2"].agg(
                ["count", "mean", "std", "median", "min", "max"]
            ).reset_index()
            stats_csv = cohort_dir / "descriptive_statistics.csv"
            stats.to_csv(stats_csv, index=False)
            manifest_artifacts["cohort/descriptive_statistics.csv"] = compute_sha256(stats_csv)

    pdf_path = export_dest / "batch_report.pdf"
    generate_batch_report_pdf(pdf_path, study_name, req_stored, summary_df, output_dir, exported_items)
    if pdf_path.exists():
        manifest_artifacts["batch_report.pdf"] = compute_sha256(pdf_path)

    batch_manifest = {
        "schema_version": "1.0.0",
        "run_id": output_dir.name,
        "study_name": study_name,
        "exported_at": str(np.datetime64("now")),
        "total_items": len(outcome.get("items", [])),
        "exported_items": len(exported_items),
        "artifacts": manifest_artifacts,
        "software_versions": SOFTWARE,
    }
    manifest_json = export_dest / "batch_qeeg_manifest.json"
    write_json(manifest_json, batch_manifest)

    zip_path = None
    if request.get("as_zip"):
        zip_base = export_dest.parent / export_dest.name
        shutil.make_archive(str(zip_base), "zip", export_dest)
        candidate_zip = export_dest.parent / f"{export_dest.name}.zip"
        if candidate_zip.exists():
            zip_path = candidate_zip

    return {
        "status": "COMPLETED",
        "export_dir": str(export_dest),
        "zip_path": str(zip_path) if zip_path and zip_path.exists() else None,
        "exported_items_count": len(exported_items),
        "files_count": len(manifest_artifacts),
    }


def execute(request, progress):
    if request["action"] == "run":
        output = Path(request["output"])
        output.mkdir(exist_ok=True)
        with _exclusive(output / ".lock"):
            return _execute(request, progress)
    return _execute(request, progress)


def _execute(request, progress):
    action = request["action"]
    if action == "bulk_export":
        return bulk_export(request, progress)
    if action == "preview":
        folder = Path(request["output"]) / ("item-" + str(int(request["item"])))
        manifest_path = resolve_below(folder, "figure_manifest.json")
        manifest = read_json(manifest_path)
        preview = None
        if "preview.png" in manifest["artifacts"]:
            path = resolve_below(folder, "preview.png")
            if (
                path.stat().st_size > 4_000_000
                or compute_sha256(path) != manifest["artifacts"]["preview.png"]
            ):
                raise ValueError(
                    "The QEEG preview is too large or its checksum changed."
                )
            preview = base64.b64encode(path.read_bytes()).decode("ascii")
        import pandas as pd

        numeric = resolve_below(folder, "band_power.parquet")
        if compute_sha256(numeric) != manifest["artifacts"]["band_power.parquet"]:
            raise ValueError("The channel table checksum changed.")
        rows = (
            pd.read_parquet(numeric).replace({np.nan: None}).to_dict(orient="records")
        )

        def verified_preview_file(name):
            file = resolve_below(folder, name)
            expected = manifest["artifacts"].get(name) or (
                manifest.get("panel_artifacts") or {}
            ).get(name)
            if not expected or compute_sha256(file) != expected:
                raise ValueError(f"The saved {name} artifact checksum changed.")
            return file

        spectra = (
            spectrum_preview(verified_preview_file("psd.parquet"))
            if "psd.parquet" in manifest["artifacts"]
            else []
        )
        channel_spectra = (
            channel_spectra_preview(verified_preview_file("psd.parquet"))
            if "psd.parquet" in manifest["artifacts"]
            else None
        )
        raw_rows = []
        if "raw_band_power.parquet" in manifest["artifacts"]:
            raw_rows = (
                pd.read_parquet(verified_preview_file("raw_band_power.parquet"))
                .replace({np.nan: None})
                .to_dict(orient="records")
            )
        panel_artifacts = manifest.get("panel_artifacts") or {}
        panel_previews = []
        panel_bytes = 0
        for panel in manifest.get("panels") or []:
            entry = {k: v for k, v in panel.items() if k != "values"}
            panel_file = panel.get("panel_file")
            if panel_file and (
                panel_file in panel_artifacts or panel_file in manifest["artifacts"]
            ):
                data = verified_preview_file(panel_file).read_bytes()
                panel_bytes += len(data)
                if panel_bytes > 3_500_000:
                    raise ValueError("Saved topomap panels exceed the IPC budget.")
                entry["png"] = base64.b64encode(data).decode("ascii")
            panel_previews.append(entry)
        first_input = manifest["inputs"][0]
        montage_ev = first_input.get("montage") or {}
        labels_info = {
            row["original"]: row
            for row in montage_ev.get("labels", [])
            if isinstance(row, dict)
        }
        mapping = montage_ev.get("mapping") or {}
        spatial_exclusions = montage_ev.get("spatial_exclusions") or {}
        electrodes = [
            {
                **pt,
                "site": mapping.get(pt["channel"])
                or labels_info.get(pt["channel"], {}).get("proposed"),
                "reference": labels_info.get(pt["channel"], {}).get("reference"),
            }
            for pt in (manifest.get("electrodes") or [])
        ]
        montage_summary = {
            "source": montage_ev.get("source", "unavailable"),
            "reviewer": montage_ev.get("reviewer"),
            "mapped_count": len(mapping),
            "unmapped_count": len(spatial_exclusions),
            "excluded_count": len(first_input.get("excluded_channels") or {}),
            "recognized_count": sum(
                1 for row in montage_ev.get("labels", []) if row.get("proposed")
            ),
            "mapping": mapping,
            "spatial_exclusions": spatial_exclusions,
            "passband_hz": (first_input.get("processing") or {}).get(
                "effective_passband_hz"
            ),
            "reference": (first_input.get("processing") or {}).get("reference_applied"),
            "incomplete_source": bool(manifest.get("incomplete_source")),
            "identity": first_input.get("identity"),
        }
        export_files = [
            name
            for name in (
                "scalp.png",
                "scalp.svg",
                "scalp.pdf",
                "band_power.csv",
                "band_power.parquet",
                "psd.parquet",
                "methods.json",
                "figure_manifest.json",
            )
            if name in manifest["artifacts"]
        ]
        movie = manifest.get("movie")
        if movie:
            total_bytes = 0
            for frame in movie["frames"]:
                if frame["filename"]:
                    data = verified_preview_file(frame["filename"]).read_bytes()
                    total_bytes += len(data)
                    if total_bytes > 3_500_000:
                        raise ValueError("Saved movie previews exceed the IPC budget.")
                    frame["png"] = base64.b64encode(data).decode("ascii")
        return {
            "png": preview,
            "rows": rows,
            "folder": str(folder),
            "status": manifest["status"],
            "code": manifest.get("code"),
            "issue": manifest["issue"],
            "time_range_s": manifest["inputs"][0].get("time_range_s"),
            "bands": (manifest.get("settings") or {}).get("bands"),
            "color_scale": (manifest.get("settings") or {}).get(
                "color_scale", "independent"
            ),
            "interpolation": (manifest.get("settings") or {}).get(
                "interpolation", "linear"
            ),
            "export_files": export_files,
            "montage_summary": montage_summary,
            "electrodes": electrodes,
            "panels": panel_previews,
            "spectra": spectra,
            "channel_spectra": channel_spectra,
            "raw_rows": raw_rows,
            "movie": movie,
            "band_eligibility": manifest.get("band_eligibility")
            or (
                manifest["inputs"][0].get("band_eligibility")
                if manifest.get("inputs")
                else None
            ),
            "excluded": [row["excluded_channels"] for row in manifest["inputs"]],
            "manifest_sha256": compute_sha256(manifest_path),
        }
    records, paths, timelines, unavailable = catalog(request)
    if action == "catalog":
        items = []
        for record in records:
            timeline = timelines.get(record["recording_id"])
            conditions = (
                sorted({row["condition"] for row in timeline["payload"]["intervals"]})
                if timeline
                else []
            )
            items.append(
                {
                    **{key: record[key] for key in KEYS},
                    "review_id": timeline["id"] if timeline else None,
                    "conditions": conditions,
                    "review": paths.get("reviews", {}).get(record["recording_id"]),
                }
            )
        return {
            "records": items,
            "unavailable": [
                {**{key: r[key] for key in KEYS}, "reason": r["reason"]}
                for r in unavailable
            ],
            "normative": NORMATIVE,
        }
    if action in {"inspect", "waveform"}:
        record = next(
            (r for r in records if r["recording_id"] == request["recording_id"]), None
        )
        if record is None:
            raise ValueError("Choose an eligible cleaned recording.")
        opened = input_files(record, paths, header_only=action == "inspect")
        if action == "waveform":
            return waveform_request(request, record, paths, opened)
        inst, manifest, mode, _ = opened
        channels, excluded = sensors(inst, manifest)
        _, montage = (
            reviewed_montage(inst, channels, request.get("montage", {}))
            if channels
            else (None, {"source": "unavailable", "issue": "No usable EEG channels."})
        )
        return {
            "channels": channels,
            "excluded": excluded,
            "montage": montage,
            "input_type": mode,
            "passband_hz": manifest["effective_passband_hz"],
            "reference": manifest["reference_applied"],
            "duration_s": float(inst.n_times / inst.info["sfreq"])
            if mode == "cleaned_continuous_fif"
            else None,
            "channel_details": describe_channels(inst, manifest, montage),
        }
    if action != "run":
        raise ValueError("Unknown QEEG action.")
    settings = settings_for(request)
    groups, pair = planned(request, records)
    output = Path(request["output"])
    output.mkdir(exist_ok=True)
    # A completed item is an immutable checkpoint.
    request_path = output / "request.json"
    stored = {k: v for k, v in request.items() if k != "output"}
    if request_path.exists():
        if read_json(request_path) != stored:
            raise ValueError("The QEEG request changed. Start a new job.")
    else:
        temp = output / "request.tmp"
        write_json(temp, stored)
        temp.replace(request_path)
    items, total = [], 3 * len(groups)
    for index, group in enumerate(groups):

        def emit(offset, stage, message, index=index):
            progress(
                {
                    "stage": stage,
                    "completed": 3 * index + offset,
                    "total": total,
                    "message": message,
                }
            )

        labels = [
            f"{r['participant_id']} / {r['session_id']}"
            + (f" / {s['condition']}" if s and "condition" in s else "")
            for r, s in group
        ]
        item = {"item": index, "label": " → ".join(labels)}
        folder = output / f"item-{index}"
        emit(0, "verifying", f"Verifying cleaned artifact {index + 1} of {len(groups)}")
        try:
            opened = [input_files(record, paths) for record, _ in group]
            digest = signature_of(
                [
                    2,
                    stored,
                    index,
                    SOFTWARE,
                    INTERPOLATION,
                    paths.get("config_sha256"),
                    [o[-1] for o in opened],
                    [timelines.get(r["recording_id"]) for r, _ in group],
                    [r["source_hash"] for r, _ in group],
                    paths.get("reviews"),
                ]
            )
            if folder.exists():
                evidence = checkpoint(folder, digest)
            else:
                emit(
                    1,
                    "welch",
                    f"Estimating channel spectra for {index + 1} of {len(groups)}",
                )
                roles = ("Before", "After") if pair else ("Recording",)
                results = []
                for (record, selection), opened_record, role in zip(
                    group, opened, roles, strict=True
                ):
                    record = dict(
                        record,
                        batch_config_sha256=paths.get("config_sha256"),
                        qc_review=paths.get("reviews", {}).get(record["recording_id"]),
                    )
                    timeline = timelines.get(record["recording_id"])
                    if (selection or {}).get("compare_raw") is True:
                        with compared_original(record, paths, opened_record) as (
                            raw,
                            reason,
                        ):
                            if reason:
                                raise ValueError(reason)
                            results.append(
                                analyze(
                                    record,
                                    opened_record,
                                    timeline,
                                    selection,
                                    settings,
                                    role,
                                    raw=raw,
                                )
                            )
                    else:
                        results.append(
                            analyze(
                                record,
                                opened_record,
                                timeline,
                                selection,
                                settings,
                                role,
                            )
                        )
                movie = None
                if request.get("movie"):
                    if pair or len(groups) != 1:
                        raise ValueError(
                            "A brain movie requires exactly one recording selection."
                        )
                    movie = movie_for(
                        record,
                        opened_record,
                        timeline,
                        selection or {},
                        settings,
                        results[0],
                        request["movie"],
                    )
                emit(
                    2,
                    "export",
                    f"Saving scientific outputs for {index + 1} of {len(groups)}",
                )
                evidence = publish(folder, results, settings, digest, pair, movie)
            item.update(status=evidence["status"], issue=evidence["issue"])
        except (OSError, ValueError, RuntimeError, KeyError, TypeError) as error:
            item.update(status="FAILED", issue=str(error))
        items.append(item)
        emit(3, "checkpoint", f"Processed {index + 1} of {len(groups)}")
    result = {"items": items, "normative": NORMATIVE}
    temp = output / "outcome.tmp"
    write_json(temp, result)
    temp.replace(output / "outcome.json")
    if len(items) > 1:
        try:
            from .analysis_artifacts import write_batch_qeeg_cohort_analysis

            cohort_path = write_batch_qeeg_cohort_analysis(
                output,
                analysis_id=f"batch-qeeg-{output.name}",
                run_dir=output,
                outcome_items=items,
            )
            if output.parent.name == "qeeg" and output.parent.parent.name == "data":
                write_batch_qeeg_cohort_analysis(
                    output.parent.parent.parent,
                    analysis_id=f"batch-qeeg-{output.name}",
                    run_dir=output,
                    outcome_items=items,
                )
            result["cohort_analysis_path"] = str(cohort_path)
        except Exception:
            pass
    return result
