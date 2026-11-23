"""Publication figures driven exclusively by persisted channel-level values."""

import matplotlib as mpl
import mne
import numpy as np
import pandas as pd
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from matplotlib.ticker import FuncFormatter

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


def display_limits(lower, upper, metric):
    # Keep near-constant inputs readable without changing channel measurements.
    magnitude = max(abs(lower), abs(upper))
    padding = 0.01 * magnitude if magnitude else 1.0
    if upper - lower < padding:
        lower, upper = lower - padding, upper + padding
    if metric != "log_power_db":
        lower = max(0.0, lower)
    if metric == "relative_percent":
        upper = min(100.0, upper)
    return lower, upper


def _colorbar(figure, image, axis, limits):
    low, high = limits
    ticks = np.linspace(low, high, 3)
    bar = figure.colorbar(
        image,
        cax=axis,
        ticks=ticks,
        format=FuncFormatter(lambda value, _: f"{value:.4g}"),
    )
    bar.ax.tick_params(labelsize=7, pad=1.5, length=2.5)
    return bar


def export_movie(folder, movie, positions):
    metric, band = movie["metric"], movie["band"]
    unit = "dB re 1 µV²" if metric == "log_power_db" else METRICS[metric][1]
    values = [
        value
        for frame in movie["frames"]
        if frame["values"]
        for value in frame["values"]
    ]
    low = min(values) if values else 0.0
    high = max(values) if values else 0.0
    limits = list(display_limits(low, high, metric))
    for index, frame in enumerate(movie["frames"]):
        frame["filename"] = None
        if frame["values"] is None:
            continue
        fig = Figure(figsize=(3.25, 2.6), facecolor="white")
        FigureCanvasAgg(fig)
        axis = fig.add_axes((0.04, 0.08, 0.67, 0.78))
        left, right = frame["time_range_s"]
        axis.set_title(f"{band} · {left:g}–{right:g} s", fontsize=9)
        image, _ = mne.viz.plot_topomap(
            frame["values"],
            positions,
            axes=axis,
            show=False,
            sensors=True,
            cmap="viridis",
            vlim=tuple(limits),
            contours=0,
            **INTERPOLATION,
        )
        bar = _colorbar(fig, image, fig.add_axes((0.74, 0.20, 0.045, 0.58)), limits)
        bar.set_label(unit, fontsize=8)
        filename = f"frame-{index:03d}.png"
        fig.savefig(folder / filename, dpi=85)
        frame["filename"] = filename
    return {**movie, "limits": limits, "unit": unit, "colormap": "viridis"}


def export_figures(folder, analyses, bands, settings):
    comparison = len(analyses) == 2
    first = analyses[0]
    metrics = {**METRICS}
    if settings.get("log_power"):
        metrics["log_power_db"] = ("Log power", "dB re 1 µV²")
    table = pd.DataFrame([row for result in analyses for row in result["rows"]])
    if comparison:
        after = pd.DataFrame(analyses[1]["rows"])
        delta = pd.DataFrame(first["rows"])
        for metric in metrics:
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
    if any(result["raw_rows"] for result in analyses):
        pd.DataFrame(
            [row for result in analyses for row in result["raw_rows"]]
        ).to_parquet(folder / "raw_band_power.parquet", index=False)
    if any(result["positions"] is None for result in analyses):
        return []

    roles = (
        ["Before", "After", "After − Before"]
        if comparison
        else [first["rows"][0]["role"]]
    )
    row_count = len(roles) * len(metrics)
    height = 2.12 * row_count + 0.78
    figure = Figure(figsize=(15, height), facecolor="white")
    FigureCanvasAgg(figure)
    grid = figure.add_gridspec(
        row_count,
        len(bands) * 2 + 1,
        width_ratios=[1.0, *([1.7, 0.12] * len(bands))],
        left=0.015,
        right=0.959,
        bottom=0.36 / height,
        top=1.0 - 0.56 / height,
        wspace=0.37,
        hspace=0.21,
    )
    for row, role in enumerate(roles):
        for metric_index, (description, unit) in enumerate(metrics.values()):
            ax = figure.add_subplot(grid[row * len(metrics) + metric_index, 0])
            ax.set_axis_off()
            ax.text(
                0.04,
                0.5,
                (f"{role}\n" if comparison else "") + f"{description}\n{unit}",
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
    intervals = [a["evidence"]["time_range_s"] for a in analyses]
    if all(intervals):
        caption += " · " + " / ".join(f"{a:g}–{b:g} s" for a, b in intervals)
    figure.suptitle(
        "Descriptive paired band power" if comparison else "QEEG band power",
        fontsize=16,
        y=1.0 - 0.10 / height,
    )
    panels = []
    for column, (band, bounds) in enumerate(bands.items()):
        for metric_index, (metric, (_, unit)) in enumerate(metrics.items()):
            names = first["positions"].ch_names
            band_rows = table[(table.band == band) & table.channel.isin(names)]
            physical = (
                pd.to_numeric(band_rows[band_rows.role != "After − Before"][metric])
                .dropna()
                .to_numpy()
            )
            lower = float(physical.min()) if physical.size else 0.0
            limit = float(physical.max()) if physical.size else 0.0
            for row, role in enumerate(roles):
                grid_row = row * len(metrics) + metric_index
                ax = figure.add_subplot(grid[grid_row, 2 * column + 1])
                ax.set_axis_off()
                if grid_row == 0:
                    ax.set_title(f"{band}  {bounds[0]:g}–{bounds[1]:g} Hz", fontsize=10)
                values = pd.to_numeric(
                    band_rows[band_rows.role == role]
                    .set_index("channel")[metric]
                    .reindex(names)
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
                extent = float(np.max(np.abs(values))) or max(0.01 * abs(limit), 1e-12)
                vlim = (
                    (-extent, extent)
                    if difference
                    else display_limits(lower, limit, metric)
                )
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
                cell = grid[grid_row, 2 * column + 2].get_position(figure)
                color_axis = figure.add_axes(
                    (
                        cell.x0,
                        cell.y0 + 0.17 * cell.height,
                        cell.width,
                        0.66 * cell.height,
                    )
                )
                _colorbar(figure, image, color_axis, vlim)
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
        f"{caption}  ·  Welch PSD  ·  Local sensor interpolation",
        fontsize=9,
        y=0.10 / height,
    )
    with mpl.rc_context(
        {"svg.hashsalt": "qeeg-v1", "svg.fonttype": "none", "pdf.fonttype": 42}
    ):
        figure.savefig(folder / "scalp.png", dpi=300)
        figure.savefig(folder / "scalp.svg", metadata={"Date": None})
        figure.savefig(folder / "scalp.pdf", metadata={"CreationDate": None})
        figure.savefig(folder / "preview.png", dpi=90)
    return panels
