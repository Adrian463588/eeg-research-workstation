"""Deterministic transformations from reviewed external timestamps to EEG samples."""

from __future__ import annotations

import math
import re
from datetime import UTC, date, datetime, time, timedelta, timezone
from itertools import pairwise
from zoneinfo import ZoneInfo

import mne
import numpy as np


def observe_markers(raw):
    rate = float(raw.info["sfreq"])
    markers = []
    for onset, duration, description in zip(raw.annotations.onset, raw.annotations.duration,
                                             raw.annotations.description, strict=True):
        elapsed = float(onset - raw.first_time)
        markers.append({"sample": round(elapsed * rate), "onset_s": elapsed, "duration_s": float(duration),
                        "code": str(description), "source_type": "EMBEDDED_ANNOTATION"})
    stim = [raw.ch_names[i] for i in mne.pick_types(raw.info, stim=True, exclude=[])]
    for channel in stim:
        events = mne.find_events(raw, stim_channel=channel, shortest_event=1, consecutive=True, verbose=False)
        for sample, _, code in events:
            relative = int(sample - raw.first_samp)
            markers.append({"sample": relative, "onset_s": relative / rate, "duration_s": 0.0,
                            "code": str(code), "source_type": "DEVICE_TRIGGER", "channel": channel})
    ordered = sorted(markers, key=lambda row: (row["sample"], row["source_type"], row["code"]))
    return {"sfreq": rate, "samples": int(raw.n_times), "first_sample": int(raw.first_samp),
            "channel_names": raw.ch_names, "stim_channels": stim,
            # EDF/BDF header timestamps have no timezone. Keep the header's wall time
            # and require separate confirmation of its interpretation.
            "header_clock": raw.info["meas_date"].replace(tzinfo=None).isoformat() if raw.info["meas_date"] else None,
            "markers": [{"marker_id": i, **row} for i, row in enumerate(ordered)],
            "breaks": [row for row in ordered if row["source_type"] == "EMBEDDED_ANNOTATION"
                       and (row["code"].lower().startswith(("bad", "edge")) or "discontinu" in row["code"].lower())]}


def seconds(value, unit):
    if isinstance(value, timedelta):
        return value.total_seconds()
    if isinstance(value, time):
        return value.hour * 3600 + value.minute * 60 + value.second + value.microsecond / 1e6
    if isinstance(value, str) and ":" in value:
        chunks = value.strip().split(":")
        if len(chunks) not in {2, 3} or not all(re.fullmatch(r"\d+(?:\.\d+)?", part) for part in chunks):
            raise ValueError("Use mm:ss, hh:mm:ss or a numeric value in the selected unit.")
        parts = [float(x) for x in chunks]
        if parts[-1] >= 60 or len(parts) == 3 and parts[-2] >= 60:
            raise ValueError("Time minutes or seconds are out of range.")
        return sum(part * 60**i for i, part in enumerate(reversed(parts)))
    if isinstance(value, (bool, date)) or value is None:
        raise ValueError("Required numeric or elapsed time is missing or ambiguous.")
    number = float(value)
    if not math.isfinite(number):
        raise ValueError("Time must be finite.")
    return number * (86400 if unit == "excel_days" else 1)


def _zone(text):
    if text == "UTC":
        return UTC
    if re.fullmatch(r"[+-](?:0\d|1[0-4]):[0-5]\d", text):
        return timezone(timedelta(minutes=(int(text[1:3]) * 60 + int(text[4:])) * (-1 if text[0] == "-" else 1)))
    return ZoneInfo(text)


def _zoned(value, tz):
    if value.tzinfo is not None:
        return value
    early, late = value.replace(tzinfo=tz, fold=0), value.replace(tzinfo=tz, fold=1)
    if early.utcoffset() != late.utcoffset():
        raise ValueError("Local time is ambiguous or nonexistent at a clock change. Use an explicit offset.")
    return early


def converter(settings, recording):
    basis = settings.get("basis")
    if basis not in {"elapsed", "samples", "clock", "markers"}:
        raise ValueError("Select an explicit elapsed, sample, clock or marker time basis.")
    unit = settings.get("numeric_unit", "seconds")
    if unit not in {"seconds", "excel_days"}:
        raise ValueError("Unknown numeric time unit.")
    rate = recording["sfreq"]
    if basis == "samples":
        convention = settings.get("sample_basis")
        if convention not in {"relative_zero", "relative_one", "device_index"}:
            raise ValueError("Choose the original sample-index convention.")
        origin = {"relative_zero": 0, "relative_one": 1, "device_index": recording["first_sample"]}[convention]

        def samples(value):
            if isinstance(value, (time, timedelta)) or isinstance(value, str) and ":" in value:
                raise ValueError("Sample indices must be whole numbers.")
            parsed = seconds(value, "seconds")
            if not parsed.is_integer():
                raise ValueError("Sample indices must be whole numbers.")
            return (parsed - origin) / rate

        return samples
    if basis == "clock":
        try:
            tz = _zone(settings["timezone"])
            if len(settings["eeg_origin"].strip()) <= 10:
                raise ValueError("A recording date without a clock time is ambiguous.")
            eeg_origin = _zoned(datetime.fromisoformat(settings["eeg_origin"]), tz)
            workbook_day = date.fromisoformat(settings["workbook_date"])
        except (KeyError, ValueError) as exc:
            raise ValueError("Clock alignment requires a recording origin, workbook date and explicit timezone or offset.") from exc
        rollover = settings.get("rollover", "none")
        if rollover not in {"none", "next_day_if_before_origin"}:
            raise ValueError("Unknown clock rollover policy.")

        def clock(value):
            if isinstance(value, datetime):
                stamp = _zoned(value, tz)
            elif isinstance(value, (date, timedelta)):
                raise TypeError("Clock dates require a time of day.")
            else:
                if isinstance(value, str) and re.search(r"\d{4}-\d\d-\d\d", value):
                    stamp = _zoned(datetime.fromisoformat(value), tz)
                else:
                    numeric = seconds(value, unit)
                    if not 0 <= numeric < 86400:
                        raise ValueError("Clock time must be within one calendar day.")
                    naive = datetime.combine(workbook_day, time()) + timedelta(seconds=numeric)
                    stamp = _zoned(naive, tz)
                    if rollover == "next_day_if_before_origin" and stamp.timestamp() < eeg_origin.timestamp():
                        stamp = _zoned(naive + timedelta(days=1), tz)
            return stamp.timestamp() - eeg_origin.timestamp()

        return clock
    return lambda value: seconds(value, unit)


def calibrate(settings, recording, convert):
    tolerance = float(settings.get("tolerance_s", .02))
    resolution = float(settings.get("resolution_s", 0))
    offset = float(settings.get("offset_s", 0))
    if not all(map(math.isfinite, (tolerance, resolution, offset))) or tolerance <= 0 or resolution <= 0:
        raise ValueError("Enter a positive source timing resolution and residual tolerance.")
    if not str(settings.get("evidence", "")).strip():
        raise ValueError("Document the verified recording origin or the source of synchronization evidence.")
    scale = 1.0
    anchors = settings.get("anchors", [])
    drift = bool(settings.get("fit_drift"))
    if (settings["basis"] == "markers" and not anchors) or (drift and len(anchors) < 3):
        raise ValueError("Marker alignment requires a verified anchor. Drift requires at least three distinct anchors.")
    present = {row["marker_id"]: row for row in recording["markers"]}
    pairs = []
    for anchor in anchors:
        observed = present.get(anchor.get("marker_id"))
        if (not observed or not str(anchor.get("evidence", "")).strip()
                or any(row["sample"] == observed["sample"] and row["code"] == observed["code"] for row in recording["breaks"])):
            raise ValueError("Each anchor requires an observed marker and a documented evidence link.")
        pairs.append((convert(anchor["source_time"]), observed["onset_s"], observed["marker_id"]))
    pairs.sort()
    if any(a[0] >= b[0] or a[1] >= b[1] for a, b in pairwise(pairs)):
        raise ValueError("Anchor times must be distinct and strictly ordered on both clocks.")
    if pairs:
        x, y, _ = np.asarray(pairs).T
        if drift:
            scale, offset = map(float, np.polyfit(x, y, 1))
            if abs(scale - 1) > .02:
                raise ValueError("Fitted drift is outside the supported clock range of ±2%.")
        else:
            offset = float(np.mean(y - x))
        residuals = list(map(float, y - (offset + scale * x)))
    else:
        residuals = []
    maximum = max(map(abs, residuals), default=None)
    if maximum is not None and maximum > tolerance:
        raise ValueError("Anchor residual exceeds the declared synchronization tolerance.")
    return {"offset_s": offset, "scale": scale, "drift_ppm": (scale - 1) * 1e6, "residuals_s": residuals,
            "max_residual_s": maximum, "tolerance_s": tolerance, "resolution_s": resolution,
            "anchor_source_span_s": [pairs[0][0], pairs[-1][0]] if pairs else None,
            "uncertainty_floor_s": max(resolution / 2, .5 / recording["sfreq"], maximum or 0),
            "anchor_count": len(pairs), "confidence": "MARKER_RESIDUAL_CHECKED" if pairs else "DOCUMENTED_ORIGIN_NO_INDEPENDENT_RESIDUAL"}


def sample_bounds(start, end, recording):
    """Smallest real samples at or after each boundary of [start, end)."""
    rate, size = recording["sfreq"], recording["samples"]
    if not math.isfinite(start) or not math.isfinite(end) or start < -1e-10 or end > size / rate + 1e-10 or start >= end:
        raise ValueError("OUT_OF_RANGE: interval must be ordered and within the recording.")
    first, last = (math.ceil(t * rate - 1e-8) for t in (start, end))
    if last <= first:
        raise ValueError("OUT_OF_RANGE: interval contains no EEG samples.")
    for marker in recording["breaks"]:
        cut = marker["sample"]
        stop = cut + math.ceil(marker["duration_s"] * rate)
        if (first < stop and cut < last) or first < cut < last:
            raise ValueError("Interval intersects an annotated bad segment or recording discontinuity.")
    return first, last
