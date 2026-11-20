"""Scientific constants, supported formats, canonical EEG bands, and safety guardrails."""

from __future__ import annotations

PIPELINE_VERSION = "1.1.0"

RESEARCH_DISCLAIMER = "RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS"

NATIVE_MNE_EXTENSIONS = {".edf", ".bdf", ".vhdr", ".set", ".fif"}
TABULAR_EXTENSIONS = {".csv", ".tsv", ".xlsx"}

UNIT_TO_VOLTS: dict[str, float] = {
    "v": 1.0,
    "mv": 1e-3,
    "uv": 1e-6,
    "µv": 1e-6,
    "μv": 1e-6,
}

CANONICAL_BANDS: dict[str, tuple[float, float]] = {
    "delta": (0.5, 4.0),
    "theta": (4.0, 8.0),
    "alpha": (8.0, 13.0),
    "beta": (13.0, 30.0),
    "gamma": (30.0, 45.0),
}

FORBIDDEN_NON_EEG_COLS: tuple[str, ...] = (
    "DSDNN",
    "RMSD",
    "SDNN",
    "RMSSD",
    "dsdnn",
    "rmsd",
    "sdnn",
    "rmssd",
)
