"""Publication figures driven exclusively by persisted channel-level values."""

import matplotlib as mpl
import mne
import numpy as np
import pandas as pd
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure

from .qeeg_spectral import SPHERE

INTERPOLATION = {
    "image_interp": "linear",
    "extrapolate": "local",
    "border": "mean",
    "res": 128,
    "sphere": SPHERE,
    "outlines": "head",
}
METRICS = {
    "absolute_uv2": ("Absolute power", "µV²"),
    "relative_percent": ("Relative power", "%"),
}


def export_figures(folder, analyses, bands, settings):
    comparison = len(analyses) == 2
    first = analyses[0]
    table = pd.DataFrame([row for result in analyses for row in result["rows"]])
    if comparison:
        after = pd.DataFrame(analyses[1]["rows"])
        delta = pd.DataFrame(first["rows"])
        for metric in METRICS:
            delta[metric] = pd.to_numeric(after[metric]) - pd.to_numeric(delta[metric])
        table = pd.concat(
            [
                table,
                delta.assign(
                    role="After − Before",
                    status="descriptive_difference",
                    accepted_windows=None,
                    reference_power_uv2=None,
                ),
            ],
            ignore_index=True,
        )
    table.to_csv(folder / "band_power.csv", index=False)
    table.to_parquet(folder / "band_power.parquet", index=False)
    if any(result["positions"] is None for result in analyses):
        return []

    roles = (
        ["Before", "After", "After − Before"]
        if comparison
        else [first["rows"][0]["role"]]
    )
    figure = Figure(
        figsize=(14, 2.05 * len(roles) * len(METRICS) + 1.2),
        layout="constrained",
        facecolor="white",
    )
    FigureCanvasAgg(figure)
    axes = figure.subplots(
        len(roles) * len(METRICS),
        len(bands) + 1,
        squeeze=False,
        width_ratios=[0.63, *([1] * len(bands))],
    )
    for row, role in enumerate(roles):
        for metric_index, (description, _) in enumerate(METRICS.values()):
            ax = axes[row * len(METRICS) + metric_index, 0]
            ax.set_axis_off()
            ax.text(
                0.04,
                0.5,
                f"{role}\n{description}" if comparison else description,
                transform=ax.transAxes,
                va="center",
                fontsize=9,
            )
    labels = [a["identity"] for a in analyses]
    caption = " · ".join(
        f"{a['participant_id']} / {a['session_id']}"
        + (f" / {a['condition']}" if a["condition"] else "")
        for a in labels
    )
    figure.suptitle(
        "Descriptive paired band power" if comparison else "QEEG band power",
        fontsize=16,
    )
    panels = []
    for column, (band, bounds) in enumerate(bands.items(), start=1):
        axes[0, column].set_title(f"{band}  {bounds[0]:g}–{bounds[1]:g} Hz")
        for metric_index, (metric, (_, unit)) in enumerate(METRICS.items()):
            band_rows = table[table.band == band]
            physical = (
                pd.to_numeric(band_rows[band_rows.role != "After − Before"][metric])
                .dropna()
                .to_numpy()
            )
            limit = float(physical.max()) if physical.size else 0.0
            for row, role in enumerate(roles):
                ax = axes[row * len(METRICS) + metric_index, column]
                ax.set_axis_off()
                values = pd.to_numeric(
                    band_rows[band_rows.role == role][metric]
                ).to_numpy(dtype=float)
                if not np.isfinite(values).all():
                    ax.text(
                        0.5,
                        0.5,
                        "Unavailable",
                        transform=ax.transAxes,
                        ha="center",
                        color="#50545B",
                    )
                    continue
                difference = role == "After − Before"
                extent = float(np.max(np.abs(values))) if difference else limit
                # A constant zero panel needs finite nonzero plotting limits.
                extent = extent or 1.0
                vlim = (-extent if difference else 0.0, extent)
                cmap = "RdBu_r" if difference else "viridis"
                image, _ = mne.viz.plot_topomap(
                    values,
                    first["positions"],
                    axes=ax,
                    show=False,
                    sensors=True,
                    names=first["positions"].ch_names if settings["labels"] else None,
                    contours=settings["contours"],
                    cmap=cmap,
                    vlim=vlim,
                    **INTERPOLATION,
                )
                figure.colorbar(
                    image, ax=ax, label=unit, fraction=0.09, shrink=0.68, pad=0.01
                )
                panels.append(
                    {
                        "role": role,
                        "band": band,
                        "metric": metric,
                        "unit": unit,
                        "limits": list(vlim),
                        "colormap": cmap,
                        "channels": first["positions"].ch_names,
                        "values": values.tolist(),
                    }
                )
    if not panels:
        return []
    figure.supxlabel(
        f"{caption}  ·  Welch PSD  ·  Local sensor interpolation", fontsize=9
    )
    with mpl.rc_context(
        {"svg.hashsalt": "qeeg-v1", "svg.fonttype": "none", "pdf.fonttype": 42}
    ):
        figure.savefig(folder / "scalp.png", dpi=300)
        figure.savefig(folder / "scalp.svg", metadata={"Date": None})
        figure.savefig(folder / "scalp.pdf", metadata={"CreationDate": None})
        figure.savefig(folder / "preview.png", dpi=90)
    return panels
