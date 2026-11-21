"""Review workbook-derived intervals against a pinned batch recording."""

from __future__ import annotations

import re
import unicodedata
from pathlib import PurePosixPath

import mne
from openpyxl.utils import column_index_from_string

from .batch_sources import signature_of
from .research_store import KEYS, _review_text, read_json
from .timeline_alignment import (
    calibrate,
    converter,
    observe_markers,
    sample_bounds,
    seconds,
)
from .timeline_workbook import cell_text, open_source, present


def active_timelines(log):
    return {entry["subject"]: entry for entry in log if entry["event"] == "timeline"}


def approved_rows(log):
    timings = active_timelines(log)
    metadata = next((entry for entry in reversed(log) if entry["event"] == "metadata"), None)
    original = metadata["payload"]["rows"] if metadata else []
    effective = [row for entry in timings.values() for row in entry["payload"]["intervals"]]
    return [*(row for row in original if row["recording_id"] not in timings), *effective]


def marker_catalog(workspace, recording_id):
    if recording_id not in workspace.records:
        raise ValueError("Choose a verified recording in this workspace.")
    record = workspace.records[recording_id]
    if "recorded_markers.json" in record["artifacts"]:
        measured = read_json(workspace.artifact(recording_id, "recorded_markers.json"))
        lineage = "ORIGINAL_RECORDING"
    else:
        raw = mne.io.read_raw_fif(workspace.artifact(recording_id, "cleaned_raw.fif"), verbose=False)
        measured = observe_markers(raw)
        lineage = "CLEANED_DERIVATIVE_ORIGINAL_STIM_MAY_BE_ABSENT"
    return {**measured, "recording_id": recording_id, "scope": lineage, "source_sha256": record["source_hash"]}


def _normalize(value):
    return unicodedata.normalize("NFC", cell_text(value)).strip().casefold()


def acquisition_tokens(value):
    return set(re.findall(r"(?<!\d)\d{5,12}(?!\d)", _normalize(value)))


def candidates(workspace, value):
    key = _normalize(value)
    if not key:
        return []
    tokens = acquisition_tokens(key)
    found = []
    for record in workspace.records.values():
        name = PurePosixPath(record.get("source_folder_note", "")).name
        stem = _normalize(PurePosixPath(str(record.get("source", "")).partition(":")[2]).stem)
        options = (record["participant_id"], record["recording_id"], name, stem)
        exact = key in {_normalize(option) for option in options if option}
        if exact or stem in tokens:
            found.append({**{field: record[field] for field in KEYS},
                          "match_basis": "EXACT_RECORDING_KEY" if exact else "EXACT_ACQUISITION_TOKEN"})
    return found


def _source_rows(book, payload):
    sheet = payload["sheet"]
    if sheet not in book.names:
        raise ValueError("Worksheet selection does not exist in this workbook.")
    n_rows, n_columns = book.size(sheet)
    header = int(payload.get("header_row", 1))
    last = int(payload.get("last_row") or n_rows)
    if not 1 <= header < last <= n_rows or last - header > 5000:
        raise ValueError("Select a valid source row range of at most 5,000 rows after the header.")
    policy = payload.get("ending", "end")
    if policy not in {"end", "duration", "next_start"}:
        raise ValueError("Select an explicit end time, duration or following source timestamp.")
    requested = payload["columns"]
    required = {"condition", "start"} | ({"end"} if policy == "end" else {"duration"} if policy == "duration" else set())
    if any(not requested.get(key) for key in required):
        raise ValueError("Map the condition, start and required boundary column.")
    fields = {key: column_index_from_string(value) for key, value in requested.items()
              if value and key in {"condition", "start", "end", "duration", "marker", "participant", "session",
                                   "sample_rate", "duration_check"}}
    if any(value > n_columns for value in fields.values()) or len(fields) != len(set(fields.values())):
        raise ValueError("Each source role must use a distinct existing workbook column.")
    if "participant" in fields and not str(payload.get("participant_key", "")).strip():
        raise ValueError("Enter the exact participant key used in the selected source rows.")
    if "session" in fields and not str(payload.get("session_key", "")).strip():
        raise ValueError("Enter the exact session key used in the selected source rows.")
    include_hidden = bool(payload.get("include_hidden"))
    active_sheet = book.excel[sheet] if book.excel else None
    if active_sheet and active_sheet.sheet_state != "visible" and not include_hidden:
        raise ValueError("This worksheet is hidden. Explicitly include hidden data to inspect its mapping.")
    use_cache = bool(payload.get("use_cached"))
    rows = []
    for row in range(header + 1, last + 1):
        cells = {role: book.cell(sheet, row, column, use_cache) for role, column in fields.items()}
        values = {role: cell["value"] for role, cell in cells.items()}
        if not any(cells[key]["original"] for key in ("condition", "start")):
            continue
        if any(_normalize(values[role]) != _normalize(payload[f"{role}_key"])
               for role in ("participant", "session") if role in fields):
            continue
        hidden = bool(active_sheet and active_sheet.row_dimensions[row].hidden)
        if hidden and not include_hidden:
            continue
        rows.append((row, cells, values))
    return policy, rows


def _duration(payload, values, rate):
    unit = payload.get("duration_unit", "seconds")
    if unit != "samples":
        return seconds(values.get("duration"), unit)
    count = values.get("duration")
    if type(count) not in {int, float, str} or not re.fullmatch(r"\d+(?:\.0+)?", str(count).strip()):
        raise ValueError("Sample lengths must be positive integers.")
    if present(values.get("sample_rate")) and seconds(values["sample_rate"], "seconds") != rate:
        raise ValueError("WORKBOOK_RATE_CONFLICT: workbook and recording sampling rates differ.")
    if "sample_rate" in values and not present(values["sample_rate"]):
        raise ValueError("WORKBOOK_RATE_MISSING: the mapped sampling-rate cell is empty.")
    length = float(count) / rate
    if "duration_check" in values and abs(seconds(values["duration_check"], "seconds") - length) > 0.5 / rate:
        raise ValueError("WORKBOOK_DURATION_CONFLICT: duration and sample length disagree.")
    return length


def _map_rows(payload, source_rows, policy, record, observed, qc, convert):
    conditions = payload.get("labels", {})
    if not isinstance(conditions, dict) or any(not k or not isinstance(v, str) or len(v) > 80 for k, v in conditions.items()):
        raise ValueError("Map each chosen original label to a condition of at most 80 characters.")
    results, problems = [], []
    for index, (row, cells, values) in enumerate(source_rows):
        label = cell_text(values["condition"]).strip()
        condition = conditions.get(label, "").strip()
        # A reviewed empty mapping removes an explicitly excluded source row from the condition set.
        if label in conditions and not condition:
            continue
        try:
            if not condition or condition.casefold() in {"unmapped", "unlabeled"}:
                raise ValueError("UNMAPPED: review the original label and assign a condition or explicitly omit this label.")
            left = convert(values["start"])
            if policy == "end":
                right = convert(values["end"])
            elif policy == "duration" or index + 1 == len(source_rows):
                right = left + _duration(payload, values, observed["sfreq"])
            else:
                right = convert(source_rows[index + 1][2]["start"])
            if right <= left:
                raise ValueError("OUT_OF_RANGE: end does not follow the source start.")
            if payload["timing"].get("fit_drift"):
                lower, upper = qc["anchor_source_span_s"]
                if left < lower or right > upper:
                    raise ValueError("Drift correction requires the interval to be bracketed by verified anchors.")
            left, right = (qc["offset_s"] + qc["scale"] * t for t in (left, right))
            start_sample, end_sample = sample_bounds(left, right, observed)
            results.append({**{key: record[key] for key in KEYS}, "condition": condition, "source_row": row,
                            "original_label": label, "marker_code": cell_text(values.get("marker")),
                            "marker_source": "SPREADSHEET_TIMESTAMP" if present(values.get("marker")) else None,
                            "timing_source": "WORKBOOK_CACHED_FORMULA" if any(cells[k]["cached"] for k in ("start", "duration") if k in cells)
                            else "WORKBOOK_CELL",
                            "source_cells": {role: {**cell, "value": cell_text(cell["value"])} for role, cell in cells.items()},
                            "start_s": start_sample / observed["sfreq"], "end_s": end_sample / observed["sfreq"],
                            "start_sample": start_sample, "end_sample": end_sample})
        except (TypeError, ValueError) as error:
            problems.append({"row": row, "reason": str(error)})
    results.sort(key=lambda row: row["start_sample"])
    repetition = {}
    for sequence, row in enumerate(results, 1):
        condition = row["condition"]
        repetition[condition] = repetition.get(condition, 0) + 1
        row.update(sequence=sequence, repetition=repetition[condition])
    gaps = 0
    last = 0
    for row in results:
        if row["start_sample"] < last:
            problems.append({"row": row["source_row"], "reason": "CONFLICT: intervals overlap after sample alignment."})
        elif row["start_sample"] > last:
            gaps += 1
        last = max(last, row["end_sample"])
    gaps += last < observed["samples"]
    return results, problems, gaps


def review_alignment(workspace, request):
    payload = request["mapping"]
    rec = payload["recording_id"]
    observed = marker_catalog(workspace, rec)
    active = active_timelines(workspace.log())
    current = active.get(rec)
    expected = max((entry["id"] for entry in active.values()), default=0)
    with open_source(payload) as (book, digest):
        policy, rows = _source_rows(book, payload)
        raw_labels = sorted({cell_text(values["condition"]).strip() for _, _, values in rows})
        labels = payload.get("labels", {})
        excluded = [{"source_row": number, "original_label": label}
                    for number, _, values in rows if isinstance(labels, dict)
                    and (label := cell_text(values["condition"]).strip()) in labels and labels[label] == ""]
        settings = payload["timing"]
        source_identity = _normalize(payload.get("participant_key") or payload["sheet"])
        try:
            _review_text(payload.get("join_evidence"), "participant-to-recording evidence")
            exact = candidates(workspace, payload.get("participant_key") or payload["sheet"])
            if exact and rec not in {item["recording_id"] for item in exact}:
                raise ValueError("CONFLICT: selected recording disagrees with an exact participant key match.")
            participant = workspace.records[rec]["participant_id"]
            for entry in active.values():
                other = entry["payload"]
                if (other["workbook_sha256"] == digest and other.get("source_identity") == source_identity
                        and workspace.records[entry["subject"]]["participant_id"] != participant):
                    raise ValueError("CONFLICT: this workbook identity is already linked to a different participant.")
            convert = converter(settings, observed)
            qc = calibrate(settings, observed, convert)
            intervals, problems, gaps = _map_rows(payload, rows, policy, workspace.records[rec], observed, qc, convert)
        except (ValueError, TypeError) as error:
            intervals, problems, gaps, qc = [], [{"row": None, "reason": str(error)}], None, None
        if not rows:
            problems.append({"row": None, "reason": "UNMATCHED: no applicable source rows matched the selected recording and keys."})
        if not intervals and not problems:
            problems.append({"row": None, "reason": "No mapped condition intervals remain after exclusions."})
        token = signature_of([workspace.config["source_hashes"], observed["source_sha256"], digest, expected, payload])
        review = {"status": "REVIEW_REQUIRED" if problems else "READY_FOR_REVIEW", "token": token,
                  "sheet": payload["sheet"], "workbook_sha256": digest, "date_system": book.epoch,
                  "source_labels": raw_labels, "source_rows": len(rows), "excluded_rows": excluded,
                  "gap_count": gaps, "qc": qc,
                  "errors": problems[:100], "error_count": len(problems), "interval_count": len(intervals),
                  "intervals": [{k: v for k, v in row.items() if k != "source_cells"} for row in intervals[:500]],
                  "recording_id": rec, "observed_marker_count": len(observed["markers"]),
                  "previous_review": current["id"] if current else None}
    decision = request.get("decision")
    if decision is None:
        return review
    if decision not in {"approve", "reject"} or request.get("token") != token:
        raise ValueError("Preview the current mapping before recording a review decision.")
    actor = request["actor"]
    reason = _review_text(request.get("reason"), "review reason")
    if decision == "reject":
        entry = workspace.append("timeline_rejected", rec, actor,
                                 {"workbook_sha256": digest, "sheet": review["sheet"], "reason": reason, "token": token})
        return {**review, "status": "REJECTED", "review_id": entry["id"]}
    if problems or not intervals:
        raise ValueError("Resolve the blocking alignment issues before approval.")
    for row in intervals:
        row.update(source=reason, score=None, timing_basis=settings["basis"], source_workbook_hash=digest, verification_status="VERIFIED")
    entry = workspace.append("timeline", rec, actor,
                             {"intervals": intervals, "excluded_rows": excluded, "workbook_sha256": digest,
                              "sheet": review["sheet"], "date_system": book.epoch,
                              "mapping": payload, "qc": qc, "gap_count": gaps, "reason": reason, "signature": token,
                              "source_identity": source_identity,
                              "recording_sha256": observed["source_sha256"]}, expected_previous=expected)
    return {**review, "status": "VERIFIED", "review_id": entry["id"]}
