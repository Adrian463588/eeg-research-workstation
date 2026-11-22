"""Resolve cleaned artifacts, run QEEG, and publish hashed local evidence."""

from __future__ import annotations

import base64
from bisect import bisect_right
from functools import lru_cache
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory

import mne
import numpy as np
from scipy.spatial import QhullError

from .batch import _exclusive
from .batch_sources import local_path, signature_of
from .importer import compute_sha256
from .qeeg_figures import INTERPOLATION, export_figures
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
    }
    return (
        [r for r in records if reviews.get(r["recording_id"]) != "exclude"],
        paths,
        timelines,
        unavailable,
    )


def input_files(record, paths, header_only=False):
    rec = record["recording_id"]
    if paths:
        base = resolve_below(paths["batch"], record["folder"])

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
        epochs_path = Path(record["epochs_path"])
        base = epochs_path.parent.resolve(strict=True)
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
        {"fif": hashes, "processing_manifest_sha256": compute_sha256(manifest_file)},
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
    bands = {
        name: list(map(float, settings.get("bands", BANDS).get(name, bounds)))
        for name, bounds in BANDS.items()
    }
    end = 0
    for left, right in bands.values():
        if not end <= left < right <= 250 or right - left < 2 / window:
            raise ValueError(
                "Band ranges must be ordered, disjoint and at least two native frequency bins wide."
            )
        end = right
    contours = settings.get("contours", 6)
    if type(contours) is not int or not 0 <= contours <= 8:
        raise ValueError("Choose 0–8 contour levels.")
    return {
        "window_s": window,
        "overlap": overlap,
        "fft_multiplier": int(fft),
        "reference_hz": [low, high],
        "bands": bands,
        "labels": bool(settings.get("labels", False)),
        "contours": contours,
        "montage": settings.get("montage", {}),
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


def analyze(record, opened, timeline, selection, settings, role):
    inst, manifest, mode, hashes = opened
    channels, excluded = sensors(inst, manifest)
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
    requested, review = verified_condition(record, timeline, selection, rate, size)
    spans = selected_spans(retained, requested, rejected)
    cfg = manifest["config"]
    flat_uv, clip_uv = float(cfg["flatline_uv"]), float(cfg["clip_uv"])
    density, frequency, counts = estimate(
        spans, read, len(channels), rate, window, overlap, n_fft, flat_uv, clip_uv
    )
    rows = band_table(
        channels, density, frequency, limits, reference, counts, settings["bands"]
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
    rows = [row for row in rows if row["channel"] in mapped] if mapped else rows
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
        "evidence": {
            "identity": identity,
            "input_type": mode,
            "source_sha256": record["source_hash"],
            "processing_run_id": record["processing_run_id"],
            "input_hashes": hashes,
            "batch_config_sha256": record.get("batch_config_sha256"),
            "qc_review": record.get("qc_review"),
            "timeline_review": review,
            "montage": evidence,
            "spectral": spectral,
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


def checkpoint(folder, digest):
    path = resolve_below(folder, "figure_manifest.json")
    manifest = read_json(path)
    if manifest["fingerprint"] != digest:
        raise ValueError("Analysis inputs changed. Start a new QEEG job.")
    for name, expected in manifest["artifacts"].items():
        if compute_sha256(resolve_below(folder, name)) != expected:
            raise ValueError("QEEG export checksum changed. Start a new job.")
    return manifest


def publish(folder, results, settings, digest, pair_review):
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
        evidence = {
            "schema": 1,
            "fingerprint": digest,
            "pair_review": pair_review,
            "settings": settings,
            "interpolation": INTERPOLATION,
            "inputs": [r["evidence"] for r in results],
            "software_versions": SOFTWARE,
            "normative": NORMATIVE,
            "panels": panels,
            "status": "MAPPED" if panels else "NUMERIC_ONLY",
            "issue": issue
            or (None if panels else "No bands have usable scalp values."),
            "methods": "Band power is integrated Welch density. Each channel is weighted equally in the figure. "
            "Maps depict interpolated scalp-sensor measurements. Paired differences are descriptive.",
        }
        write_json(
            stage / "methods.json", {k: v for k, v in evidence.items() if k != "panels"}
        )
        evidence["artifacts"] = {
            file.name: compute_sha256(file) for file in sorted(stage.iterdir())
        }
        write_json(stage / "figure_manifest.json", evidence)
        stage.rename(folder)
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


def execute(request, progress):
    if request["action"] == "run":
        output = Path(request["output"])
        output.mkdir(exist_ok=True)
        with _exclusive(output / ".lock"):
            return _execute(request, progress)
    return _execute(request, progress)


def _execute(request, progress):
    action = request["action"]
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
        return {
            "png": preview,
            "rows": rows,
            "folder": str(folder),
            "status": manifest["status"],
            "issue": manifest["issue"],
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
    if action == "inspect":
        record = next(
            (r for r in records if r["recording_id"] == request["recording_id"]), None
        )
        if record is None:
            raise ValueError("Choose an eligible cleaned recording.")
        inst, manifest, mode, _ = input_files(record, paths, header_only=True)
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
            + (f" / {s['condition']}" if s else "")
            for r, s in group
        ]
        item = {"item": index, "label": " → ".join(labels)}
        folder = output / f"item-{index}"
        emit(0, "verifying", f"Verifying cleaned artifact {index + 1} of {len(groups)}")
        try:
            opened = [input_files(record, paths) for record, _ in group]
            digest = signature_of(
                [
                    1,
                    stored,
                    index,
                    SOFTWARE,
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
                results = [
                    analyze(
                        dict(
                            record,
                            batch_config_sha256=paths.get("config_sha256"),
                            qc_review=paths.get("reviews", {}).get(
                                record["recording_id"]
                            ),
                        ),
                        opened_record,
                        timelines.get(record["recording_id"]),
                        selection,
                        settings,
                        role,
                    )
                    for (record, selection), opened_record, role in zip(
                        group, opened, roles, strict=True
                    )
                ]
                emit(
                    2,
                    "export",
                    f"Saving scientific outputs for {index + 1} of {len(groups)}",
                )
                evidence = publish(folder, results, settings, digest, pair)
            item.update(status=evidence["status"], issue=evidence["issue"])
        except (OSError, ValueError, RuntimeError, KeyError, TypeError) as error:
            item.update(status="FAILED", issue=str(error))
        items.append(item)
        emit(3, "checkpoint", f"Processed {index + 1} of {len(groups)}")
    result = {"items": items, "normative": NORMATIVE}
    temp = output / "outcome.tmp"
    write_json(temp, result)
    temp.replace(output / "outcome.json")
    return result
