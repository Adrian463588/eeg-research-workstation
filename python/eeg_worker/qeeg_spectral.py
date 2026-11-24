"""Bounded spectral estimation and reviewed scalp geometry for QEEG."""

from __future__ import annotations

import re

import mne
import numpy as np
from mne.io.constants import FIFF
from scipy.spatial import ConvexHull
from scipy.spatial.distance import pdist

from .spectral import spectrum_interval

BANDS = {
    "Delta": (1.0, 4.0),
    "Theta": (4.0, 8.0),
    "Alpha": (8.0, 13.0),
    "Beta": (13.0, 30.0),
    "Gamma": (30.0, 45.0),
}
LIMITED_GAMMA_BANDS = {
    "Delta": (1.0, 4.0),
    "Theta": (4.0, 8.0),
    "Alpha": (8.0, 13.0),
    "Beta": (13.0, 30.0),
    "Limited Gamma": (30.0, 40.0),
}
EEG32_BANDS = {
    "Delta": (0.8, 3.8),
    "Theta": (4.0, 7.8),
    "Alpha1": (8.0, 9.8),
    "Alpha2": (10.0, 12.8),
    "Beta1": (13.0, 19.8),
    "Beta2": (20.0, 30.0),
}
MONTAGES = {"standard_1020": "colin27_1020", "standard_1005": "colin27_1005"}
SPHERE = (0.0, 0.0, 0.0, 0.095)
AUXILIARY = re.compile(
    r"^(?:(?:[vhe]?eog|e[ck]g|emg|erg|stim|status|marker|trigger|ref|aux|resp|gsr|acc|ppg|pulse)"
    r"(?:[ _-].*|[0-9]*[lr]?)|a[12]|m[12])$",
    re.IGNORECASE,
)


def sensors(inst, manifest):
    explicitly_bad = set(inst.info["bads"]) | set(
        manifest["qc_summary"]["bad_channels"]
    )
    usable, excluded = [], {}
    for name, kind in zip(inst.ch_names, inst.get_channel_types(), strict=True):
        label = re.sub(r"^EEG\s+", "", name, flags=re.IGNORECASE).strip()
        if kind != "eeg" or AUXILIARY.fullmatch(label):
            excluded[name] = "auxiliary_or_reference"
        elif name in explicitly_bad:
            excluded[name] = "preprocessing_bad_channel"
        else:
            usable.append(name)
    return usable, excluded


def sensor_proposal(name):
    label = re.sub(r"^EEG[ -]+", "", name.strip(), flags=re.IGNORECASE)
    match = re.fullmatch(
        r"([A-Za-z]+(?:\d+|z))\s*-\s*(A[12]|M[12]|LE|RE|REF)", label, re.IGNORECASE
    )
    site, reference = match.groups() if match else (label, None)
    aliases = {"t3": "T7", "t4": "T8", "t5": "P7", "t6": "P8"}
    return aliases.get(site.casefold(), site), reference.upper() if reference else None


def reviewed_montage(inst, channels, request):
    """Approve spatial metadata independently of the stored EEG voltage reference."""
    info = mne.pick_info(inst.info, [inst.ch_names.index(name) for name in channels])
    digitized = info.get_montage()
    canonical_layout = mne.channels.make_standard_montage(MONTAGES["standard_1020"])
    known = {name.casefold(): name for name in canonical_layout.ch_names}
    labels = []
    for name in channels:
        site, reference = sensor_proposal(name)
        labels.append(
            {
                "original": name,
                "proposed": known.get(site.casefold()),
                "reference": reference,
            }
        )
    review = {
        "source": "unavailable",
        "mapping": {},
        "positions_m": {},
        "issue": None,
        "code": "MONTAGE_REVIEW_REQUIRED",
        "labels": labels,
        "spatial_exclusions": {},
    }
    issue = "No complete digitized head-frame montage. Review a standard montage against the recording."
    candidates = []
    if digitized is not None and digitized.get_positions()["coord_frame"] == "head":
        candidates.append(
            (info, "recorded_head_coordinates", {name: name for name in channels})
        )

    standard, reviewer = request.get("standard"), request.get("reviewer", "").strip()
    if standard:
        if standard not in MONTAGES or not reviewer or len(reviewer) > 80:
            return None, {
                **review,
                "issue": "Choose a supported montage and identify its reviewer.",
            }
        aliases = request.get("aliases", {})
        if not isinstance(aliases, dict) or any(
            not isinstance(v, str) for v in aliases.values()
        ):
            return None, {**review, "issue": "Invalid electrode alias mapping."}
        standard_layout = (
            canonical_layout
            if standard == "standard_1020"
            else mne.channels.make_standard_montage(MONTAGES[standard])
        )
        canonical = {label.casefold(): label for label in standard_layout.ch_names}
        mapping = {
            name: canonical.get(
                aliases.get(
                    name,
                    sensor_proposal(name)[0]
                    if request.get("use_proposals") is True
                    else name,
                ).casefold()
            )
            for name in channels
        }
        if request.get("allow_subset") is True:
            mapping = {name: site for name, site in mapping.items() if site is not None}
        if (
            mapping
            and all(mapping.values())
            and len(set(mapping.values())) == len(mapping)
        ):
            template = mne.create_info(list(mapping.values()), info["sfreq"], "eeg")
            template.set_montage(standard_layout)
            mne.rename_channels(
                template,
                {label: name for name, label in mapping.items() if name != label},
            )
            candidates.append((template, standard, mapping))
        else:
            missing = [name for name, label in mapping.items() if label is None]
            issue = (
                ("Unmapped EEG electrodes: " + ", ".join(missing))
                if missing
                else "Duplicate electrode mapping."
            )

    for candidate, source, mapping in candidates:
        positions = candidate.get_montage().get_positions()
        selected = candidate.ch_names
        if len(selected) < 1:
            issue = (
                "At least one mapped EEG electrode is required."
            )
            continue
        xyz = np.array(
            [positions["ch_pos"].get(name, [np.nan] * 3) for name in selected]
        )
        length = np.linalg.norm(xyz, axis=1)
        fiducials = [positions[key] for key in ("nasion", "lpa", "rpa")]
        if (
            any(point is None or not np.isfinite(point).all() for point in fiducials)
            or fiducials[0][1] <= 0.03
            or fiducials[1][0] >= -0.03
            or fiducials[2][0] <= 0.03
        ):
            issue = "Head orientation could not be verified from the nasion and ear fiducials."
        elif (
            not np.isfinite(xyz).all()
            or np.any((length < 0.025) | (length > 0.18))
            or any(
                ch["coord_frame"] != FIFF.FIFFV_COORD_HEAD for ch in candidate["chs"]
            )
        ):
            issue = "EEG coordinates are missing or incompatible with the head coordinate frame in meters."
        else:
            # MNE's azimuthal scalp projection around the declared sphere origin.
            azimuth = np.arctan2(xyz[:, 1], xyz[:, 0])
            radius = (
                np.arccos(np.clip(xyz[:, 2] / length, -1, 1)) * length / (np.pi / 2)
            )
            xy = radius[:, None] * np.column_stack((np.cos(azimuth), np.sin(azimuth)))
            if len(selected) >= 2 and np.min(pdist(xy)) < 0.0005:
                issue = "Duplicate or degenerate projected electrode positions."
                continue
            rank_is_2 = len(selected) >= 3 and np.linalg.matrix_rank(xy - xy.mean(0), tol=0.001) == 2
            coverage = 0.0
            if rank_is_2:
                try:
                    coverage = float(ConvexHull(xy).volume / (np.pi * SPHERE[3] ** 2))
                except Exception:
                    coverage = 0.05
            else:
                coverage = float(len(selected) / 19.0)

            is_full = (
                len(selected) >= 8
                and coverage >= 0.10
                and not np.any(xy.min(0) >= -0.005)
                and not np.any(xy.max(0) <= 0.005)
            )
            coverage_mode = "full_scalp" if is_full else ("regional" if len(selected) >= 4 else "sensor_level")
            spatial_exclusions = {
                name: "unverified_position" for name in channels if name not in mapping
            }
            return candidate, {
                **review,
                "source": source,
                "issue": None,
                "code": None,
                "mapping": mapping,
                "coverage_mode": coverage_mode,
                "coverage_fraction_of_nominal_head": coverage,
                "spatial_exclusions": spatial_exclusions,
                "reviewer": reviewer if source == standard else None,
                "positions_m": dict(zip(selected, xyz.tolist(), strict=True)),
                "fiducials_m": dict(
                    zip(
                        ("nasion", "lpa", "rpa"),
                        [point.tolist() for point in fiducials],
                        strict=True,
                    )
                ),
            }
    return None, {**review, "issue": issue}


def estimate(
    spans,
    read,
    n_channels,
    rate,
    window,
    overlap,
    n_fft,
    flat_uv,
    clip_uv,
    *,
    paired=False,
):
    """Average accepted complete windows per channel, without crossing disjoint spans."""
    hop = window - overlap
    bins = np.fft.rfftfreq(n_fft, 1 / rate)
    accumulated = np.zeros((n_channels, len(bins)))
    counts = np.zeros(n_channels, dtype=int)
    block = max(1, min(32, 1_000_000 // (window * n_channels)))
    for start, end in spans:
        for left in range(start, end - window + 1, block * hop):
            number = min(block, (end - left - window) // hop + 1)
            samples = read(left, left + (number - 1) * hop + window)
            windows = np.lib.stride_tricks.sliding_window_view(
                samples, window, axis=-1
            )[:, ::hop]
            accepted = (
                np.isfinite(windows).all(axis=-1)
                & (np.ptp(windows, axis=-1) > flat_uv)
                & (np.max(np.abs(windows), axis=-1) <= clip_uv)
            )
            if paired:
                both = accepted[: n_channels // 2] & accepted[n_channels // 2 :]
                accepted = np.concatenate((both, both))
            if accepted.any():
                psd, _ = mne.time_frequency.psd_array_welch(
                    windows[accepted],
                    rate,
                    n_fft=n_fft,
                    n_per_seg=window,
                    n_overlap=0,
                    window="hann",
                    n_jobs=1,
                    remove_dc=True,
                    verbose=False,
                )
                np.add.at(accumulated, np.where(accepted)[0], psd)
                counts += accepted.sum(axis=1)
    np.divide(accumulated, counts[:, None], out=accumulated, where=counts[:, None] > 0)
    return accumulated, bins, counts


def assess_band_eligibility(band, left, right, limits, rate=None, counts=None):
    """Diagnose frequency band validity against recording Nyquist and filter passband."""
    nyquist = rate / 2.0 if rate is not None else None
    usable_windows = int(np.max(counts)) if counts is not None and len(counts) else 0

    if nyquist is not None and right > nyquist:
        return {
            "band": band,
            "code": "NYQUIST_LIMIT",
            "requested_range_hz": [left, right],
            "validated_range_hz": [left, min(right, nyquist)],
            "passband_hz": [float(limits[0]), float(limits[1])],
            "usable_windows": usable_windows,
            "reason": f"Upper boundary ({right:.1f} Hz) exceeds Nyquist frequency ({nyquist:.1f} Hz).",
            "suggested_actions": [],
        }

    if limits[0] <= left < right <= limits[1]:
        if usable_windows == 0:
            return {
                "band": band,
                "code": "INSUFFICIENT_VALID_WINDOWS",
                "requested_range_hz": [left, right],
                "validated_range_hz": [left, right],
                "passband_hz": [float(limits[0]), float(limits[1])],
                "usable_windows": 0,
                "reason": "No artifact-free Welch windows remain in this recording or selected interval.",
                "suggested_actions": ["select_longer_interval"],
            }
        return {
            "band": band,
            "code": "AVAILABLE",
            "requested_range_hz": [left, right],
            "validated_range_hz": [left, right],
            "passband_hz": [float(limits[0]), float(limits[1])],
            "usable_windows": usable_windows,
            "reason": None,
            "suggested_actions": [],
        }

    if limits[0] <= left < limits[1] < right:
        actions = ["use_limited_gamma", "inspect_spectrum"]
        if nyquist is not None and nyquist >= right:
            actions.insert(1, "reprocess_gamma")
        return {
            "band": band,
            "code": "LIMITED_BANDWIDTH",
            "requested_range_hz": [left, right],
            "validated_range_hz": [left, float(limits[1])],
            "passband_hz": [float(limits[0]), float(limits[1])],
            "usable_windows": usable_windows,
            "reason": f"Upper boundary ({right:.1f} Hz) exceeds cleaned passband ceiling ({limits[1]:.1f} Hz). Frequencies {left:.1f}–{limits[1]:.1f} Hz are validated.",
            "suggested_actions": actions,
        }

    actions = []
    if nyquist is not None and nyquist >= right:
        actions.append("reprocess_gamma")
    return {
        "band": band,
        "code": "OUTSIDE_EFFECTIVE_PASSBAND",
        "requested_range_hz": [left, right],
        "validated_range_hz": None,
        "passband_hz": [float(limits[0]), float(limits[1])],
        "usable_windows": usable_windows,
        "reason": f"Band ({left:.1f}–{right:.1f} Hz) is outside the cleaned passband ({limits[0]:.1f}–{limits[1]:.1f} Hz).",
        "suggested_actions": actions,
    }


def band_table(channels, density, frequency, limits, reference, counts, bands=BANDS, rate=None):
    def integrate(bounds):
        freqs, values = spectrum_interval(frequency, density, *bounds)
        return np.trapezoid(values, x=freqs, axis=-1)

    denominator = integrate(reference)
    rows = []
    effective_rate = (
        rate
        if rate is not None
        else float(frequency[-1] * 2)
        if len(frequency)
        else None
    )
    for band, (left, right) in bands.items():
        eligibility = assess_band_eligibility(
            band, float(left), float(right), limits, rate=effective_rate, counts=counts
        )
        available = eligibility["code"] == "AVAILABLE"
        powers = integrate((left, right)) if available else np.zeros(len(channels))
        for index, channel in enumerate(channels):
            measured = bool(available and counts[index] and np.isfinite(powers[index]))
            valid_ref = (
                reference[0] <= left < right <= reference[1]
                and np.isfinite(denominator[index])
                and denominator[index] > 0
            )
            status = (
                "outside_passband"
                if not available
                else "no_usable_windows"
                if not measured
                else "ok"
                if valid_ref
                else "relative_power_unavailable"
            )
            rows.append(
                {
                    "band": band,
                    "low_hz": left,
                    "high_hz": right,
                    "channel": channel,
                    "absolute_uv2": float(powers[index]) if measured else None,
                    "relative_percent": float(powers[index] / denominator[index] * 100)
                    if measured and valid_ref
                    else None,
                    "reference_power_uv2": float(denominator[index])
                    if counts[index]
                    else None,
                    "accepted_windows": int(counts[index]),
                    "status": status,
                    "eligibility": eligibility,
                }
            )
    return rows
