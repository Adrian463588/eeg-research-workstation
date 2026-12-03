"""Publication figures driven exclusively by persisted channel-level values."""

import matplotlib as mpl
import mne
import numpy as np
import pandas as pd
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from matplotlib.patches import Circle, Polygon
from matplotlib.ticker import FuncFormatter, MaxNLocator

from .qeeg_spectral import SPHERE

INTERPOLATION = {
    "image_interp": "linear",
    "extrapolate": "head",
    "border": "mean",
    "res": 128,
    "sphere": SPHERE,
    "outlines": "head",
}
PANEL_XLIM = (-0.12, 0.12)
PANEL_YLIM = (-0.115, 0.125)
METRICS = {
    "absolute_uv2": ("Absolute power", "µV²"),
    "relative_percent": ("Relative power", "%"),
}
DIFFERENCE_UNITS = {"%": "pp", "dB re 1 µV²": "dB"}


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


def _is_constant_field(values, *, eps_abs: float = 1e-7) -> bool:
    arr = np.asarray(values, dtype=float)
    if arr.size == 0 or not np.isfinite(arr).all():
        return False
    max_abs = float(np.max(np.abs(arr)))
    if max_abs <= eps_abs:
        return True
    return bool(float(np.ptp(arr)) <= 1e-6 * max_abs)


def _build_norm(limits, *, difference: bool = False, scale_norm: str = "linear"):
    low, high = float(limits[0]), float(limits[1])
    if difference:
        extent = max(abs(low), abs(high), 1e-12)
        return mpl.colors.TwoSlopeNorm(vmin=-extent, vcenter=0.0, vmax=extent), "two_slope_zero"
    if scale_norm == "log" and low > 0.0 and high > low:
        return mpl.colors.LogNorm(vmin=low, vmax=high), "log"
    if high <= low:
        high = low + 1e-12
    return mpl.colors.Normalize(vmin=low, vmax=high), "linear"


def _colorbar(figure, image, axis, limits, *, difference: bool = False):
    low, high = float(limits[0]), float(limits[1])
    if difference and low < 0.0 < high:
        ticks = [low, 0.0, high]
        bar = figure.colorbar(
            image,
            cax=axis,
            orientation="horizontal",
            ticks=ticks,
            format=FuncFormatter(lambda value, _: "0" if abs(value) < 1e-12 else f"{value:.3g}"),
        )
    else:
        bar = figure.colorbar(
            image,
            cax=axis,
            orientation="horizontal",
            format=FuncFormatter(lambda value, _: f"{value:.4g}"),
        )
        bar.locator = MaxNLocator(nbins=3)
        bar.update_ticks()
    bar.ax.tick_params(labelsize=7, pad=1.5, length=2.5)
    labels = bar.ax.get_xticklabels()
    if labels:
        labels[0].set_ha("left")
        labels[-1].set_ha("right")


def assess_spatial_mode(names, positions):
    """Determine visualization mode: 'full_scalp', 'regional', or 'sensor_level'."""
    n = len(names)
    if n < 4:
        return "sensor_level"
    try:
        montage = positions.get_montage() if hasattr(positions, "get_montage") else None
        pos_dict = montage.get_positions() if montage is not None else (positions if isinstance(positions, dict) else {})
        ch_pos = pos_dict.get("ch_pos", {}) if isinstance(pos_dict, dict) else {}
        pts = [ch_pos[name][:2] for name in names if name in ch_pos]
    except Exception:
        pts = []
    if len(pts) < 4:
        return "sensor_level"
    pts = np.asarray(pts)
    span_x = float(np.ptp(pts[:, 0]))
    span_y = float(np.ptp(pts[:, 1]))
    if n >= 8 and span_x >= 0.10 and span_y >= 0.12:
        return "full_scalp"
    elif span_x >= 0.04 and span_y >= 0.02:
        return "regional"
    else:
        return "sensor_level"


def _draw_sensor_level_head(axis, values, positions, limits, cmap, names=None, *, norm=None):
    r = SPHERE[3]
    head = Circle(SPHERE[:2], r, edgecolor="#333333", facecolor="#F8F9FA", linewidth=1.2)
    axis.add_patch(head)
    nose = Polygon(
        [(-0.012, r - 0.002), (0, r + 0.014), (0.012, r - 0.002)],
        closed=True,
        edgecolor="#333333",
        facecolor="#F8F9FA",
        linewidth=1.2,
    )
    axis.add_patch(nose)
    left_ear = Circle((-r - 0.003, 0), 0.012, edgecolor="#333333", facecolor="#F8F9FA", linewidth=1.0)
    right_ear = Circle((r + 0.003, 0), 0.012, edgecolor="#333333", facecolor="#F8F9FA", linewidth=1.0)
    axis.add_patch(left_ear)
    axis.add_patch(right_ear)

    eff_norm = norm if norm is not None else mpl.colors.Normalize(vmin=limits[0], vmax=limits[1])
    scalar_map = mpl.cm.ScalarMappable(norm=eff_norm, cmap=cmap)

    try:
        montage = positions.get_montage() if hasattr(positions, "get_montage") else None
        pos_dict = montage.get_positions() if montage is not None else (positions if isinstance(positions, dict) else {})
        ch_pos = pos_dict.get("ch_pos", {}) if isinstance(pos_dict, dict) else {}
    except Exception:
        ch_pos = {}

    ch_names = list(positions.ch_names) if hasattr(positions, "ch_names") else list(names or [])
    for val, name in zip(values, ch_names, strict=False):
        xyz = ch_pos.get(name)
        if xyz is None or not np.isfinite(xyz).all():
            continue
        length = float(np.linalg.norm(xyz))
        if length == 0:
            continue
        azimuth = float(np.arctan2(xyz[1], xyz[0]))
        radius = float(np.arccos(np.clip(xyz[2] / length, -1, 1)) * length / (np.pi / 2))
        x = radius * np.cos(azimuth)
        y = radius * np.sin(azimuth)
        color = scalar_map.to_rgba(val)
        disc = Circle((x, y), 0.013, edgecolor="#16202A", facecolor=color, linewidth=1.0)
        axis.add_patch(disc)
        text_color = "white" if np.mean(color[:3]) < 0.55 else "#111216"
        val_str = f"{val:.1f}" if abs(val) < 100 else f"{int(round(val))}"
        axis.text(x, y, val_str, ha="center", va="center", fontsize=5.5, color=text_color, fontweight="bold")
        if names:
            site_label = name.split("-")[0]
            axis.text(x, y + 0.018, site_label, ha="center", va="center", fontsize=5.5, color="#111216", fontweight="bold")
    return scalar_map


def _scalp_image(
    values,
    positions,
    axis,
    limits,
    cmap,
    contours,
    names=None,
    *,
    show_markers=True,
    image_interp=None,
    spatial_mode=None,
    norm=None,
    constant_field=False,
):
    eff_mode = spatial_mode or assess_spatial_mode(
        list(positions.ch_names) if hasattr(positions, "ch_names") else [],
        positions,
    )
    if eff_mode == "sensor_level" or len(values) < 4:
        return _draw_sensor_level_head(axis, values, positions, limits, cmap, names=names, norm=norm)

    options = {**INTERPOLATION}
    if eff_mode == "regional":
        options["extrapolate"] = "local"
    else:
        options["extrapolate"] = "head"

    if image_interp in {"linear", "cubic", "nearest"}:
        options["image_interp"] = image_interp
    extra = (
        {
            "sensors": True,
            "mask": np.ones(len(values), dtype=bool),
            "mask_params": {
                "markerfacecolor": "white",
                "markeredgecolor": "#16202a",
                "markersize": 3.1,
                "markeredgewidth": 0.65,
            },
        }
        if show_markers
        else {"sensors": False, "mask": None}
    )
    plot_values = (
        np.full(len(values), float(np.mean(values)), dtype=float)
        if constant_field and len(values) > 0
        else values
    )
    image, lines = mne.viz.plot_topomap(
        plot_values,
        positions,
        axes=axis,
        show=False,
        names=names,
        cmap=cmap,
        vlim=limits,
        contours=0 if constant_field else contours,
        **extra,
        **options,
    )
    if norm is not None:
        image.set_norm(norm)
    outline = Circle(SPHERE[:2], SPHERE[3], transform=axis.transData)
    image.set_clip_path(outline)
    if lines is not None:
        lines.set_clip_path(outline)
    if constant_field:
        axis.text(
            0.5,
            0.04,
            "Uniform field (<eps)",
            transform=axis.transAxes,
            ha="center",
            va="bottom",
            fontsize=6.5,
            color="#374151",
            bbox={"boxstyle": "round,pad=0.18", "facecolor": "white", "edgecolor": "#D1D5DB", "alpha": 0.88},
        )
    return image


def projected_electrodes(positions):
    """Return normalized SVG [0..1] scalp positions matching interactive panel PNGs."""
    names = list(positions.ch_names)
    if not names:
        return []
    try:
        montage = positions.get_montage() if hasattr(positions, "get_montage") else None
        pos_dict = montage.get_positions() if montage is not None else (positions if isinstance(positions, dict) else {})
        ch_pos = pos_dict.get("ch_pos", {}) if isinstance(pos_dict, dict) else {}
    except Exception:
        ch_pos = {}

    if len(names) >= 4:
        try:
            fig = Figure(figsize=(2.2, 2.2), facecolor="white")
            FigureCanvasAgg(fig)
            axis = fig.add_axes((0.0, 0.0, 1.0, 1.0))
            mne.viz.plot_topomap(
                np.ones(len(names)),
                positions,
                axes=axis,
                show=False,
                sensors=True,
                **INTERPOLATION,
            )
            axis.set_xlim(*PANEL_XLIM)
            axis.set_ylim(*PANEL_YLIM)
            fig.canvas.draw()
            if axis.collections:
                points = np.asarray(axis.collections[-1].get_offsets(), dtype=float)
                if len(points) == len(names):
                    norm = axis.transAxes.inverted().transform(axis.transData.transform(points))
                    return [
                        {
                            "channel": name,
                            "x_norm": float(np.clip(u, 0.0, 1.0)),
                            "y_norm": float(np.clip(1.0 - v, 0.0, 1.0)),
                        }
                        for name, (u, v) in zip(names, norm, strict=True)
                    ]
        except Exception:
            pass

    out = []
    xlim_range = PANEL_XLIM[1] - PANEL_XLIM[0]
    ylim_range = PANEL_YLIM[1] - PANEL_YLIM[0]
    for name in names:
        xyz = ch_pos.get(name)
        if xyz is not None and np.isfinite(xyz).all():
            length = float(np.linalg.norm(xyz))
            if length > 0:
                azimuth = float(np.arctan2(xyz[1], xyz[0]))
                radius = float(np.arccos(np.clip(xyz[2] / length, -1, 1)) * length / (np.pi / 2))
                x = radius * np.cos(azimuth)
                y = radius * np.sin(azimuth)
                u = (x - PANEL_XLIM[0]) / xlim_range
                v = 1.0 - (y - PANEL_YLIM[0]) / ylim_range
                out.append({
                    "channel": name,
                    "x_norm": float(np.clip(u, 0.0, 1.0)),
                    "y_norm": float(np.clip(v, 0.0, 1.0)),
                })
    return out


def _export_panel_png(
    path,
    values,
    positions,
    limits,
    cmap,
    contours,
    image_interp,
    *,
    spatial_mode=None,
    norm=None,
    constant_field=False,
):
    fig = Figure(figsize=(2.2, 2.2), facecolor="white")
    FigureCanvasAgg(fig)
    axis = fig.add_axes((0.0, 0.0, 1.0, 1.0))
    axis.set_axis_off()
    _scalp_image(
        values,
        positions,
        axis,
        limits,
        cmap,
        contours,
        show_markers=False,
        image_interp=image_interp,
        spatial_mode=spatial_mode,
        norm=norm,
        constant_field=constant_field,
    )
    axis.set_xlim(*PANEL_XLIM)
    axis.set_ylim(*PANEL_YLIM)
    fig.savefig(path, dpi=100)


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
        axis = fig.add_axes((0.11, 0.28, 0.78, 0.62))
        left, right = frame["time_range_s"]
        axis.set_title(f"{band} · {left:g}–{right:g} s", fontsize=9)
        image = _scalp_image(
            frame["values"], positions, axis, tuple(limits), "viridis", 0
        )
        _colorbar(fig, image, fig.add_axes((0.24, 0.17, 0.52, 0.035)), limits)
        fig.text(
            0.5, 0.035, f"{unit} · Head edge extrapolated", ha="center", fontsize=8
        )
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
    height = 2.45 * row_count + 0.95
    figure = Figure(figsize=(15, height), facecolor="white")
    FigureCanvasAgg(figure)
    grid = figure.add_gridspec(
        row_count,
        len(bands) + 1,
        width_ratios=[0.62, *([1] * len(bands))],
        left=0.025,
        right=0.975,
        bottom=0.50 / height,
        top=1.0 - 0.60 / height,
        wspace=0.16,
        hspace=0.20,
    )
    for row, role in enumerate(roles):
        for metric_index, (description, unit) in enumerate(metrics.values()):
            if role == "After − Before":
                unit = DIFFERENCE_UNITS.get(unit, unit)
            ax = figure.add_subplot(grid[row * len(metrics) + metric_index, 0])
            ax.set_axis_off()
            ax.text(
                0.04,
                0.58,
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
    color_scale = settings.get("color_scale", "independent")
    image_interp = settings.get("interpolation", "linear")
    show_markers = settings.get("show_markers", True) is not False
    names = first["positions"].ch_names
    spatial_mode = assess_spatial_mode(names, first["positions"])
    shared_ranges = {}
    if color_scale == "shared":
        for metric in metrics:
            shared_phys = (
                pd.to_numeric(
                    table[(table.role != "After − Before") & (table.channel.isin(names))][
                        metric
                    ]
                )
                .dropna()
                .to_numpy()
            )
            shared_ranges[metric] = (
                (float(shared_phys.min()), float(shared_phys.max()))
                if shared_phys.size
                else (0.0, 0.0)
            )
    panels = []
    for column, (band, bounds) in enumerate(bands.items()):
        for metric_index, (metric, (_, unit)) in enumerate(metrics.items()):
            band_rows = table[(table.band == band) & table.channel.isin(names)]
            if color_scale == "shared":
                lower, limit = shared_ranges[metric]
            else:
                physical = (
                    pd.to_numeric(band_rows[band_rows.role != "After − Before"][metric])
                    .dropna()
                    .to_numpy()
                )
                lower = float(physical.min()) if physical.size else 0.0
                limit = float(physical.max()) if physical.size else 0.0
            for row, role in enumerate(roles):
                grid_row = row * len(metrics) + metric_index
                cell = grid[grid_row, column + 1].get_position(figure)
                ax = figure.add_axes(
                    (
                        cell.x0,
                        cell.y0 + 0.18 * cell.height,
                        cell.width,
                        0.80 * cell.height,
                    )
                )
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
                constant_field = _is_constant_field(values)
                extent = float(np.max(np.abs(values))) or max(0.01 * abs(limit), 1e-12)
                if constant_field and not difference:
                    mean_val = float(np.mean(values)) if len(values) > 0 else 0.0
                    pad = max(abs(mean_val) * 0.1, 1e-6)
                    vlim = display_limits(mean_val - pad, mean_val + pad, metric)
                else:
                    vlim = (
                        (-extent, extent)
                        if difference
                        else display_limits(lower, limit, metric)
                    )
                scale_norm_req = str(settings.get("scale_norm") or "linear").lower()
                norm, norm_label = _build_norm(
                    vlim,
                    difference=difference,
                    scale_norm=scale_norm_req if metric == "absolute_uv2" else "linear",
                )
                cmap = "RdBu_r" if difference else "viridis"
                contours = (
                    0
                    if constant_field
                    else (
                        settings["contours"]
                        if np.ptp(values) > 0.01 * np.max(np.abs(values))
                        else 0
                    )
                )
                image = _scalp_image(
                    values,
                    first["positions"],
                    ax,
                    vlim,
                    cmap,
                    contours,
                    names=names if settings["labels"] else None,
                    show_markers=show_markers,
                    image_interp=image_interp,
                    spatial_mode=spatial_mode,
                    norm=norm,
                    constant_field=constant_field,
                )
                color_axis = figure.add_axes(
                    (
                        cell.x0 + 0.10 * cell.width,
                        cell.y0 + 0.11 * cell.height,
                        0.80 * cell.width,
                        0.043 * cell.height,
                    )
                )
                _colorbar(figure, image, color_axis, vlim, difference=difference)
                panel_file = f"panel-{len(panels):03d}.png"
                _export_panel_png(
                    folder / panel_file,
                    values,
                    first["positions"],
                    vlim,
                    cmap,
                    contours,
                    image_interp,
                    spatial_mode=spatial_mode,
                    norm=norm,
                    constant_field=constant_field,
                )
                panels.append(
                    {
                        "role": role,
                        "band": band,
                        "bounds_hz": [float(bounds[0]), float(bounds[1])],
                        "metric": metric,
                        "unit": DIFFERENCE_UNITS.get(unit, unit)
                        if difference
                        else unit,
                        "limits": list(vlim),
                        "colormap": cmap,
                        "color_scale": color_scale,
                        "normalization": norm_label,
                        "constant_field": constant_field,
                        "contours": contours,
                        "channels": first["positions"].ch_names,
                        "values": values.tolist(),
                        "panel_file": panel_file,
                        "spatial_mode": spatial_mode,
                    }
                )
    if not panels:
        return []
    figure.supxlabel(
        f"{caption}  ·  Welch PSD  ·  Head-edge values extrapolated"
        + ("  ·  pp = percentage points" if comparison else ""),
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
