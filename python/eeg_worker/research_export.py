"""Build a portable, pseudonymized evidence pack from one immutable review snapshot."""

from __future__ import annotations

import hashlib
import html
import json
import sys
from collections import defaultdict
from importlib.metadata import version

import numpy as np
import pandas as pd

from .importer import compute_sha256
from .reports import _write_searchable_pdf
from .research_store import NOT_RECORDED, read_json, write_json


def _alias(values, prefix):
    return {value: f"{prefix}{index:03d}" for index, value in enumerate(sorted(set(values)), 1)}


def _tables(analysis):
    overview = analysis["overview"]
    approved = analysis["metadata"]
    historical_conditions = {row["condition"] for row in approved["payload"]["rows"] if row["condition"]} if approved else set()
    records = [{k: r[k] for k in ("participant_id", "session_id", "recording_id", "review", "qc_passed", "retained_epochs",
                                  "rejected_epochs", "retained_s", "duration_s", "sfreq_hz", "alternate_count")}
               for r in overview["recordings"]]
    aliases = {"participant_id": _alias((r["participant_id"] for r in records), "P"),
               "recording_id": _alias((r["recording_id"] for r in records), "R"),
               "session_id": _alias((r["session_id"] for r in records), "S"),
               "condition": _alias(set(overview["conditions"]) | historical_conditions, "C")}

    def anonymize(frame):
        frame = frame.copy()
        for column, mapping in aliases.items():
            if column in frame:
                frame[column] = frame[column].replace(mapping)
        return frame

    def reviewed_result(row):
        conditions = aliases["condition"]
        def scrub(value):
            if isinstance(value, dict):
                return {conditions.get(k, k): conditions.get(v, "contrast") if k == "group" and isinstance(v, str) else scrub(v)
                        for k, v in value.items() if k not in {"notes", "warnings", "reason", "hypothesis"}}
            if isinstance(value, list):
                return [scrub(v) for v in value]
            if isinstance(value, str) and value in conditions:
                return conditions[value]
            return value
        safe = scrub(row)
        safe["missing_participants"] = [aliases["participant_id"][p] for p in row["missing_participants"]]
        if row["status"] != "ESTIMATED":
            safe["reason"] = ("Required condition coverage or design prerequisites are missing."
                              if row["eligibility"] == "INCOMPLETE_DESIGN" else "Test assumptions or data requirements were not met.")
        return safe

    tidy = {key: anonymize(analysis[key]) for key in ("values", "participants", "descriptives", "correlations")}
    tidy["qc"] = anonymize(pd.DataFrame(records))
    tidy["qc"]["exclusion_category"] = [
        "QC_FAILED" if not r["qc_passed"] else "REVIEW_EXCLUDED" if r["review"] == "exclude" else
        "AWAITING_REVIEW" if r["review"] == "needs_review" else "INCLUDED" for r in records
    ]
    reviews = [entry for entry in analysis["log"] if entry["event"] == "qc"]
    reviewer_aliases = _alias((entry["reviewer"] for entry in reviews), "RV")
    tidy["qc_reviews"] = pd.DataFrame([
        {"review_id": entry["id"], "recording_id": aliases["recording_id"][entry["subject"]],
         "reviewer": reviewer_aliases[entry["reviewer"]], "recorded_at": entry["recorded_at"],
         "decision": entry["payload"]["decision"], "rationale": "Retained in private review journal"}
        for entry in reviews])
    tidy["attrition"] = pd.DataFrame(overview["counts"].items(), columns=["stage", "unique_participants"])
    tidy["inference"] = pd.DataFrame(reviewed_result(r) for r in analysis["inference"])
    design = analysis["plan"]["design"]
    if analysis["inference"]:
        tidy["anova_results" if design.endswith("anova") else "mean_tests"] = tidy["inference"]
    if approved:
        tidy["metadata"] = anonymize(pd.DataFrame(
            {key: row.get(key) for key in ("recording_id", "participant_id", "session_id", "condition", "start_s", "end_s",
                                           "score", "score_unit", "score_scale", "scale_direction")}
            for row in approved["payload"]["rows"])).drop(columns=["score_unit", "score_scale"], errors="ignore")
    timelines = [entry for rec, entry in analysis["timelines"].items() if rec in {r["recording_id"] for r in analysis["included"]}]
    if timelines:
        tidy["condition_intervals"] = anonymize(pd.DataFrame([
            {**{key: row[key] for key in ("participant_id", "session_id", "recording_id", "condition", "source_row", "start_s", "end_s",
                                          "start_sample", "end_sample", "timing_basis", "verification_status")},
             "review_id": entry["id"], "workbook_sha256": entry["payload"]["workbook_sha256"],
             "alignment_signature": entry["payload"]["signature"]}
            for entry in timelines for row in entry["payload"]["intervals"]]))
        tidy["timeline_alignment"] = anonymize(pd.DataFrame([
            {"recording_id": entry["subject"], "review_id": entry["id"], "workbook_sha256": entry["payload"]["workbook_sha256"],
             "date_system": entry["payload"]["date_system"], "recording_sha256": entry["payload"]["recording_sha256"],
             "status": "VERIFIED", "gap_count": entry["payload"]["gap_count"], **entry["payload"]["qc"]}
            for entry in timelines]))
    wave = analysis["waveform"]
    if wave:
        context = {"recording_id": aliases["recording_id"][wave["recording_id"]], "scope": wave["scope"],
                   "method": wave["method"], "n_samples_requested": wave["requested_samples"],
                   "n_samples_excluded": wave["excluded_samples"], "review_id": wave["review_id"]}
        tidy["within_recording_correlation"] = pd.DataFrame([{**context, **pair} for pair in wave["pairs"]])
        tidy["within_recording_eda"] = pd.DataFrame([{**context, **row} for row in wave["descriptives"]])
        tidy["segment_index"] = pd.DataFrame([{**context, **row} for row in wave["segments"]])
    return tidy, aliases


def _cell(value):
    if isinstance(value, (dict, list, tuple)):
        return json.dumps(value, ensure_ascii=False, sort_keys=True)
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def _tabular(tables, stage):
    tables["values"].to_parquet(stage / "retained_features.parquet", index=False)
    if "condition_intervals" in tables:
        intervals = tables["condition_intervals"]
        intervals.to_parquet(stage / "condition_intervals.parquet", index=False)
        intervals.assign(onset=intervals["start_s"], duration=intervals["end_s"] - intervals["start_s"])[
            ["recording_id", "onset", "duration", "condition", "start_sample", "end_sample", "review_id"]
        ].to_csv(stage / "events.tsv", index=False, sep="\t")
    if "segment_index" in tables:
        tables["segment_index"].to_parquet(stage / "segment_index.parquet", index=False)
    with pd.ExcelWriter(stage / "tables.xlsx", engine="openpyxl") as book:
        for name, frame in tables.items():
            if name == "values":
                continue
            safe = frame.map(_cell) if len(frame.columns) else pd.DataFrame(columns=["unavailable"])
            safe.to_csv(stage / f"{name}.csv", index=False)
            safe.to_excel(book, sheet_name=name, index=False)


def _figures(tables, analysis, aliases, stage):
    from matplotlib import colormaps, rc_context
    from matplotlib.figure import Figure
    from scipy.stats import t

    plan = analysis["plan"]
    records = []

    def figure(name, title, caption, source, draw, size=(8, 4.25)):
        if source.empty:
            return
        with rc_context({"svg.hashsalt": "eeg-research-v1", "svg.fonttype": "none", "font.size": 9}):
            fig = Figure(figsize=size, layout="constrained", facecolor="white")
            ax = fig.subplots()
            ax.set_title(title, loc="left", pad=10, fontweight="bold")
            draw(fig, ax)
            fig.savefig(stage / f"{name}.svg", format="svg", metadata={"Date": None})
            fig.savefig(stage / f"{name}.png", dpi=plan["dpi"])
        source.map(_cell).to_csv(stage / f"{name}_source.csv", index=False)
        records.append({"id": name, "title": title, "caption": caption, "source": f"{name}_source.csv",
                        "svg": f"{name}.svg", "png": f"{name}.png", "width_inches": size[0], "height_inches": size[1],
                        "dpi": plan["dpi"], "rows": len(source), "style": "publication-light"})

    def attrition(_, ax):
        frame = tables["attrition"]
        ax.barh(frame["stage"].str.replace("_", " "), frame["unique_participants"], color="#23516e")
        ax.invert_yaxis()
        ax.set_xlabel("Unique participant identifiers")

    figure("cohort_attrition", "Cohort attrition", "Counts use each unique pseudonym once per stage.", tables["attrition"], attrition)

    freq_groups = defaultdict(list)
    for record in analysis["psd"]:
        freq_groups[tuple(record["frequencies"])].append(record)
    for idx, (frequency, observations) in enumerate(sorted(freq_groups.items()), 1):
        by_subject = defaultdict(list)
        for item in observations:
            by_subject[aliases["participant_id"][item["participant_id"]]].append(item["density"])
        power = np.mean([np.mean(values, axis=0) for values in by_subject.values()], axis=0)
        source = pd.DataFrame({"frequency_hz": frequency, "density_uv2_hz": power, "n_participants": len(by_subject)})

        def spectrum(_, ax, source=source):
            ax.plot(source["frequency_hz"], source["density_uv2_hz"], color="#23516e", lw=1.3)
            ax.set(xlabel="Frequency (Hz)", ylabel="Power spectral density (µV²/Hz)")

        figure(f"retained_psd_{idx}", f"Retained-epoch Welch PSD (n = {len(by_subject)})",
               "Means across available selected channels, then recordings and participants, grouped by native frequency grid. Scope is the full retained QC cohort.",
               source, spectrum)

    corr = tables["correlations"]
    metric = "pearson_r" if plan["correlation"] == "pearson" else "spearman_rho"
    available = corr.dropna(subset=[metric])
    if not available.empty:
        channels = sorted(set(corr["channel_a"]) | set(corr["channel_b"]))

        def heatmap(fig, ax):
            matrix = pd.DataFrame(np.nan, index=channels, columns=channels)
            for row in available.to_dict("records"):
                matrix.loc[row["channel_a"], row["channel_b"]] = matrix.loc[row["channel_b"], row["channel_a"]] = row[metric]
            image = ax.imshow(matrix.to_numpy(), vmin=-1, vmax=1, cmap=colormaps["RdBu_r"].with_extremes(bad="#e4e7ea"))
            ax.set_xticks(range(len(channels)), channels, rotation=90, fontsize=7)
            ax.set_yticks(range(len(channels)), channels, fontsize=7)
            fig.colorbar(image, ax=ax, label=metric)

        figure("channel_correlation", f"{plan['correlation'].capitalize()} channel associations",
               "Each point pairs summaries from the same participant. Grey cells lack an estimable coefficient or represent the diagonal.",
               corr, heatmap, (9, 8))

    wave = analysis["waveform"]
    if wave and wave["status"] == "ESTIMATED":
        names = wave["channels"]
        matrix = np.asarray(wave["matrix"], dtype=float)
        frame = pd.DataFrame(matrix, columns=names).assign(channel=names)
        frame.to_csv(stage / "correlation_matrix.csv", index=False)

        def synchronous(fig, ax):
            image = ax.imshow(matrix, vmin=-1, vmax=1, cmap=colormaps["RdBu_r"].with_extremes(bad="#e4e7ea"))
            ax.set_xticks(range(len(names)), names, rotation=90, fontsize=7)
            ax.set_yticks(range(len(names)), names, fontsize=7)
            fig.colorbar(image, ax=ax, label=wave["method"])

        figure("within_recording_heatmap", f"{wave['method'].capitalize()} synchronous channel correlation",
               f"{wave['n_samples']} unique synchronous QC samples. Grey cells are undefined. Coefficients are descriptive.",
               frame, synchronous, (9, 8))

    dots = tables["participants"].dropna(subset=["value"])
    if not dots.empty:
        candidates = [c for c in plan["channels"] if c in set(dots["channel"])]
        channel = candidates[0]
        source = dots[dots["channel"] == channel]
        families = list(source.groupby("condition", sort=True))

        def distributions(_, ax):
            paired = defaultdict(list)
            for idx, (_, group) in enumerate(families):
                values = group["value"].to_numpy()
                spread = np.linspace(-.14, .14, len(values)) if len(values) > 1 else [0]
                ax.scatter(idx + np.asarray(spread), values, s=14, alpha=.8, color="#23516e")
                for subject, xpos, value in zip(group["participant_id"], idx + np.asarray(spread), values, strict=True):
                    paired[subject].append((xpos, value))
                n = len(values)
                if n >= 2:
                    margin = t.ppf(.975, n - 1) * values.std(ddof=1) / np.sqrt(n)
                    ax.errorbar(idx + .22, values.mean(), yerr=margin, fmt="o", capsize=4, color="#a73832")
            if analysis["plan"]["design"] in {"paired_t", "rm_anova"}:
                for points in paired.values():
                    if len(points) == len(families) and len(points) > 1:
                        ax.plot(*zip(*points, strict=True), color="#668195", lw=.65, alpha=.4, zorder=1)
            ax.set_xticks(range(len(families)), [f"{name}\nn = {len(group)}" for name, group in families])
            ax.set_ylabel(f"{plan['feature']} ({plan['unit']})")

        figure("participant_distribution", f"Participant distribution for {channel}",
               "Dots are participant summaries. Red shows the mean and unadjusted 95% t interval when n is at least two.", source, distributions)
    return records


def build_pack(stage, workspace, analysis):
    stage.mkdir()
    tables, aliases = _tables(analysis)
    _tabular(tables, stage)
    figures = _figures(tables, analysis, aliases, stage)
    plan = analysis["plan"]
    counts = analysis["overview"]["counts"]
    inference = analysis["inference"]
    valid = sum(r["status"] == "ESTIMATED" for r in inference)
    runs = []
    for rec in analysis["included"]:
        key = rec["recording_id"]
        record = workspace.records[key]
        processing = read_json(workspace.artifact(key, "preprocessing_manifest.json"))
        runs.append({"recording_id": aliases["recording_id"][key], "source_sha256": record["source_hash"],
                     "processing_run_id": record["processing_run_id"], "artifacts": record["artifacts"],
                     "sampling_rate_hz": record["sfreq_hz"], "reference": processing["reference_applied"],
                     "parameters": processing.get("config"), "passband_hz": processing["effective_passband_hz"]})
    levels = [aliases["condition"][c] for c in plan["conditions"]]
    methods = [
        "Analysis unit: participant. " + plan["aggregation"],
        f"Feature: {plan['feature']} ({plan['unit']}). Design: {plan['design']}. Missing-data rule: {plan['missing']}.",
        f"Declared channel family: {len(plan['channels'])}. Adjustment: {plan['correction']}. Alpha: {plan['alpha']}.",
        "Only reviewer-included, QC-passing retained windows were eligible. Retrospective windows require explicit evidence.",
        f"Study protocol, sampling rationale and ethics/consent documentation: {NOT_RECORDED}",
    ]
    if "condition_intervals" in tables:
        methods.append("Conditions use approved half-open EEG sample intervals. events.tsv contains recording-relative onsets and is BIDS-like, not validated.")
    if plan["timeline_only"]:
        methods.append("Condition features require a verified timeline. The separate waveform correlation uses its declared sample scope.")
    captured = sorted({(run["sampling_rate_hz"], tuple(run["passband_hz"])) for run in runs})
    methods.insert(1, f"Recorded sampling rates (Hz): {sorted({item[0] for item in captured})}. "
                   f"Effective passbands (Hz): {sorted({item[1] for item in captured})}. Referencing and cleaning choices are in the run manifest.")
    results = [
        f"{counts['discovered']} participant identifiers discovered; {counts['validated']} validated; {counts['included']} included after QC review.",
        (f"{len(tables['values']):,} retained feature rows in the requested scope; "
         f"{tables['participants']['value'].notna().sum()} finite participant-channel-condition summaries."),
        f"Inference: {valid} of {len(inference)} declared channel tests estimable." if inference else "Inference was not requested.",
        f"Measured participants, missingness and exact estimates are in the evidence tables. Interpretation: {NOT_RECORDED}",
    ]
    if analysis["waveform"]:
        wave = analysis["waveform"]
        results.append(f"Within-recording {wave['method']} scope {wave['scope']}: {wave['status']}, "
                       f"{wave['n_samples']} synchronous QC samples and {len(wave['invalid_channels']) if 'invalid_channels' in wave else 0} flagged channels.")
    if inference and valid == 0:
        results.append("No inferential effect, confidence interval or p-value was reported for non-estimable tests.")
    for item in inference:
        if item["status"] != "ESTIMATED":
            continue
        effect = item["effect_size"]
        interval = f"[{item['ci_low']:.8g}, {item['ci_high']:.8g}]" if item["ci_low"] is not None and item["ci_high"] is not None else "unavailable"
        test = (f"{item['channel']}: {item['test_name']}, n={item['effective_n']}, statistic={item['statistic']:.8g}, "
                f"df={item['df']}, p={item['p_raw']:.8g}, adjusted p={item['p_adjusted']:.8g}, 95% CI={interval}")
        results.append(test + (f", {effect['name']}={effect['value']:.8g}." if effect and effect["value"] is not None else "."))
    write_json(stage / "narrative.json", {"methods": methods, "results": results})
    portable_plan = {k: v for k, v in plan.items() if k not in {"hypothesis", "waveform"}}
    if analysis["waveform"]:
        wave = analysis["waveform"]
        portable_plan["waveform"] = {"recording_id": aliases["recording_id"][wave["recording_id"]],
                                     "scope": wave["scope"], "method": wave["method"], "timeline_review_id": wave["review_id"]}
    write_json(stage / "analysis_plan.json", {**portable_plan, "conditions": levels,
               "hypothesis_sha256": hashlib.sha256(plan["hypothesis"].encode()).hexdigest() if plan["hypothesis"] else None})
    title = "EEG Research Workbench evidence report"
    intro = [title, "DRAFT at publication. Research use. Human interpretation and sign-off required.", "Methods", *methods, "Results"]
    lines = [*intro, *results]
    _write_searchable_pdf(stage / "report.pdf", [*intro, *results[:8], "See report.html and inference.csv for the complete result family."])
    cards = "".join(f'<figure><img src="{f["png"]}" alt="{html.escape(f["title"])}"><figcaption>{html.escape(f["caption"])}</figcaption></figure>' for f in figures)
    (stage / "report.html").write_text('<!doctype html><html lang="en"><meta charset="utf-8"><title>' + title
        + '</title><style>body{font:16px system-ui;max-width:960px;margin:2rem auto;padding:1rem;color:#15242d}img{max-width:100%}p{line-height:1.6}</style>'
        + "".join(f"<p>{html.escape(line)}</p>" for line in lines) + cards + "</html>", encoding="utf-8")
    (stage / "README.txt").write_text(
        "EEG Research Workbench\n\nStart with report.html. The evidence manifest lists SHA-256 digests for each payload. "
        "Plot source CSV files retain exact numeric values. Empty cells indicate missing or non-estimable results. "
        "The analysis unit is participant. The retained Parquet contains overlapping windows for provenance. "
        "Replay the private replay.json with the matching local workspace: python -m eeg_worker research-command --request replay.json\n",
        encoding="utf-8")
    hashes = {p.name: compute_sha256(p) for p in sorted(stage.iterdir())}
    for item in figures:
        item["source_sha256"] = hashes[item["source"]]
    checkpoint = max((e["id"] for e in analysis["log"]), default=0)
    evidence = {"schema": 1, "workspace_id": workspace.config["id"], "batch_id": workspace.config["batch_id"],
                "source_manifests": workspace.config["source_hashes"], "metadata_sha256": analysis["metadata"]["subject"] if analysis["metadata"] else None,
                "review_log_max_id": checkpoint, "inputs": runs, "figures": figures, "artifacts": hashes, "counts": counts,
                "versions": {"python": sys.version.split()[0], **{lib: version(lib) for lib in
                    ("mne", "numpy", "pandas", "pyarrow", "scipy", "statsmodels", "matplotlib", "openpyxl")}},
                "replay": "Use replay.json from the private run and the matching local workspace with research-command.",
                "privacy": "Pseudonymized research data. Intended for distribution only under the approved data-sharing protocol."}
    write_json(stage / "evidence_manifest.json", evidence)
    return evidence
