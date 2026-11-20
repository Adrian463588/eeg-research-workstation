"""Inferential hypothesis tests, ANOVA, assumption checks, and multiplicity correction."""

from __future__ import annotations

import itertools
import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats
from statsmodels.formula.api import mixedlm
from statsmodels.stats.anova import AnovaRM
from statsmodels.stats.multicomp import pairwise_tukeyhsd
from statsmodels.stats.multitest import multipletests
from statsmodels.stats.oneway import anova_oneway


def _not_estimable(design: str, reason: str, effective_n: int = 0, raw_n: int = 0) -> dict[str, Any]:
    return {
        "status": "NOT_ESTIMABLE",
        "design": design,
        "test_name": design,
        "reason": reason,
        "effective_n": effective_n,
        "raw_observation_count": raw_n,
        "statistic": None,
        "df": None,
        "p_raw": None,
        "p_adjusted": None,
        "effect_size": None,
        "ci_low": None,
        "ci_high": None,
        "posthoc": [],
        "assumptions": {"warnings": [reason]},
    }


def _shapiro_diag(vals: np.ndarray, label: str) -> dict[str, Any]:
    finite = vals[np.isfinite(vals)]
    if finite.size < 3:
        return {"group": label, "test": "shapiro", "p_value": None, "note": "n < 3"}
    if np.std(finite, ddof=1) < 1e-12:
        return {"group": label, "test": "shapiro", "p_value": None, "note": "zero variance"}
    res = stats.shapiro(finite[:5000])
    return {"group": label, "test": "shapiro", "statistic": round(float(res.statistic), 5), "p_value": round(float(res.pvalue), 6)}


def _adjust_pvalues(pvals: list[float], correction: str) -> list[float]:
    if not pvals or correction == "none":
        return [float(p) for p in pvals]
    method_map = {"fdr_bh": "fdr_bh", "holm": "holm", "bonferroni": "bonferroni"}
    sm_method = method_map.get(correction, "fdr_bh")
    _, adj, _, _ = multipletests(pvals, method=sm_method)
    return [float(v) for v in adj.tolist()]


def _mean_ci_95(arr: np.ndarray) -> tuple[float, float]:
    n = arr.size
    if n < 2:
        val = float(np.mean(arr)) if n == 1 else 0.0
        return val, val
    m = float(np.mean(arr))
    se = float(np.std(arr, ddof=1)) / math.sqrt(n)
    lo, hi = stats.t.interval(0.95, df=n - 1, loc=m, scale=se) if se > 0 else (m, m)
    return round(float(lo), 6), round(float(hi), 6)


def _rank_biserial_paired(diffs: np.ndarray) -> float:
    nz = diffs[np.abs(diffs) > 1e-12]
    if nz.size == 0:
        return 0.0
    ranks = stats.rankdata(np.abs(nz))
    w_pos = float(np.sum(ranks[nz > 0]))
    w_neg = float(np.sum(ranks[nz < 0]))
    total = w_pos + w_neg
    return round((w_pos - w_neg) / total, 5) if total > 0 else 0.0


def run_statistical_analysis(
    records: list[dict[str, Any]],
    design: str = "welch_t",
    feature_name: str = "value",
    unit: str = "µV",
    ref_mean: float = 0.0,
    condition_order: list[str] | None = None,
    correction: str = "fdr_bh",
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Run participant-aggregated inferential tests or ANOVA with assumption & multiplicity controls."""
    if not records:
        return _not_estimable(design, "No records provided for statistical testing.")

    df_raw = pd.DataFrame(records)
    required_cols = {"participant_id", "condition", "value"}
    if not required_cols.issubset(set(df_raw.columns)):
        missing = sorted(required_cols - set(df_raw.columns))
        return _not_estimable(design, f"Missing required columns: {missing}", raw_n=len(df_raw))

    df_raw = df_raw.copy()
    df_raw["participant_id"] = df_raw["participant_id"].astype(str).str.strip()
    df_raw["condition"] = df_raw["condition"].astype(str).str.strip()
    df_raw["value"] = pd.to_numeric(df_raw["value"], errors="coerce")
    df_raw = df_raw.dropna(subset=["value"])
    df_raw = df_raw[~df_raw["condition"].isin(["", "nan", "None", "unlabeled", "Unlabeled"])]

    if df_raw.empty:
        return _not_estimable(design, "No labeled numeric participant observations available.")

    raw_obs_count = len(df_raw)
    # Enforce strict subject x condition aggregation to block epoch/sample pseudoreplication
    agg = (
        df_raw.groupby(["participant_id", "condition"], sort=False, as_index=False)["value"]
        .mean()
    )
    warnings_list: list[str] = []
    if raw_obs_count > len(agg):
        warnings_list.append(
            f"Aggregated {raw_obs_count} lower-level observations to {len(agg)} participant-condition means to prevent pseudoreplication."
        )

    levels = list(condition_order) if condition_order else list(dict.fromkeys(agg["condition"].tolist()))
    levels = [lvl for lvl in levels if lvl in set(agg["condition"])]
    unique_participants = int(agg["participant_id"].nunique())
    if unique_participants < 6:
        warnings_list.append(f"Low effective participant count (n={unique_participants}); statistical power is limited.")

    shapiro_checks = [_shapiro_diag(agg[agg["condition"] == lvl]["value"].to_numpy(), lvl) for lvl in levels]

    if design == "one_sample_t":
        vals = agg["value"].to_numpy(dtype=np.float64)
        if vals.size < 2:
            return _not_estimable(design, "One-sample t requires >= 2 participants.", unique_participants, raw_obs_count)
        if np.std(vals, ddof=1) < 1e-12:
            return _not_estimable(design, "All participant values are identical (zero variance).", unique_participants, raw_obs_count)
        t_stat, p_val = stats.ttest_1samp(vals, popmean=float(ref_mean))
        cohen_d = float((np.mean(vals) - float(ref_mean)) / np.std(vals, ddof=1))
        ci_lo, ci_hi = _mean_ci_95(vals)
        return {
            "status": "ESTIMATED",
            "design": design,
            "test_name": "One-Sample Student t-test",
            "hypothesis": f"H0: mean({feature_name} [{unit}]) == {ref_mean}",
            "feature_name": feature_name,
            "unit": unit,
            "effective_n": int(vals.size),
            "raw_observation_count": raw_obs_count,
            "statistic": float(t_stat),
            "df": float(vals.size - 1),
            "p_raw": float(p_val),
            "p_adjusted": float(p_val),
            "correction": correction,
            "alpha": alpha,
            "effect_size": {"name": "cohens_d", "value": round(cohen_d, 5)},
            "ci_low": ci_lo,
            "ci_high": ci_hi,
            "posthoc": [],
            "assumptions": {"normality": shapiro_checks, "warnings": warnings_list},
        }

    if design in {"welch_t", "mann_whitney"}:
        if len(levels) != 2:
            return _not_estimable(design, f"Two-group comparison requires exactly 2 distinct condition/group levels (found {levels}).", unique_participants, raw_obs_count)
        g0_df = agg[agg["condition"] == levels[0]]
        g1_df = agg[agg["condition"] == levels[1]]
        overlap = set(g0_df["participant_id"]) & set(g1_df["participant_id"])
        if overlap:
            return _not_estimable(design, f"Participant(s) {sorted(overlap)[:3]} appear in both groups; use paired_t or wilcoxon for within-subject design.", unique_participants, raw_obs_count)
        x0 = g0_df["value"].to_numpy(dtype=np.float64)
        x1 = g1_df["value"].to_numpy(dtype=np.float64)
        if x0.size < 2 or x1.size < 2:
            return _not_estimable(design, "Independent test requires >= 2 participants per group.", unique_participants, raw_obs_count)

        lev_stat, lev_p = stats.levene(x0, x1)
        if design == "welch_t":
            if np.std(x0, ddof=1) < 1e-12 and np.std(x1, ddof=1) < 1e-12:
                return _not_estimable(design, "Zero within-group variance in both groups.", unique_participants, raw_obs_count)
            res = stats.ttest_ind(x0, x1, equal_var=False)
            n0, n1 = x0.size, x1.size
            s0, s1 = float(np.var(x0, ddof=1)), float(np.var(x1, ddof=1))
            pooled_sd = math.sqrt(((n0 - 1) * s0 + (n1 - 1) * s1) / max(1, n0 + n1 - 2)) or 1.0
            d_val = (float(np.mean(x0)) - float(np.mean(x1))) / pooled_sd
            j_corr = 1.0 - (3.0 / max(1, 4 * (n0 + n1 - 2) - 1))
            hedges_g = d_val * j_corr
            num_df = (s0 / n0 + s1 / n1) ** 2
            den_df = ((s0 / n0) ** 2) / (n0 - 1) + ((s1 / n1) ** 2) / (n1 - 1)
            welch_df = num_df / den_df if den_df > 0 else float(n0 + n1 - 2)
            diff_se = math.sqrt(s0 / n0 + s1 / n1)
            diff_m = float(np.mean(x0) - np.mean(x1))
            ci_lo, ci_hi = (
                stats.t.interval(0.95, df=welch_df, loc=diff_m, scale=diff_se)
                if diff_se > 0
                else (diff_m, diff_m)
            )
            return {
                "status": "ESTIMATED",
                "design": design,
                "test_name": "Welch Independent-Samples t-test",
                "hypothesis": f"H0: mean({levels[0]}) == mean({levels[1]}) on {feature_name} [{unit}]",
                "feature_name": feature_name,
                "unit": unit,
                "effective_n": int(n0 + n1),
                "group_sizes": {levels[0]: int(n0), levels[1]: int(n1)},
                "raw_observation_count": raw_obs_count,
                "statistic": float(res.statistic),
                "df": round(float(welch_df), 4),
                "p_raw": float(res.pvalue),
                "p_adjusted": float(res.pvalue),
                "correction": correction,
                "alpha": alpha,
                "effect_size": {"name": "hedges_g", "value": round(hedges_g, 5)},
                "ci_low": round(float(ci_lo), 6),
                "ci_high": round(float(ci_hi), 6),
                "posthoc": [],
                "assumptions": {
                    "normality": shapiro_checks,
                    "levene": {"statistic": round(float(lev_stat), 5), "p_value": round(float(lev_p), 6)},
                    "warnings": warnings_list,
                },
            }

        u_res = stats.mannwhitneyu(x0, x1, alternative="two-sided")
        r_rb = (2.0 * float(u_res.statistic)) / (x0.size * x1.size) - 1.0
        return {
            "status": "ESTIMATED",
            "design": design,
            "test_name": "Mann-Whitney U Nonparametric Test",
            "hypothesis": f"H0: P({levels[0]} > {levels[1]}) == 0.5 on {feature_name} [{unit}]",
            "feature_name": feature_name,
            "unit": unit,
            "effective_n": int(x0.size + x1.size),
            "group_sizes": {levels[0]: int(x0.size), levels[1]: int(x1.size)},
            "raw_observation_count": raw_obs_count,
            "statistic": float(u_res.statistic),
            "df": None,
            "p_raw": float(u_res.pvalue),
            "p_adjusted": float(u_res.pvalue),
            "correction": correction,
            "alpha": alpha,
            "effect_size": {"name": "rank_biserial_r", "value": round(r_rb, 5)},
            "ci_low": None,
            "ci_high": None,
            "posthoc": [],
            "assumptions": {
                "normality": shapiro_checks,
                "levene": {"statistic": round(float(lev_stat), 5), "p_value": round(float(lev_p), 6)},
                "warnings": warnings_list,
            },
        }

    if design in {"paired_t", "wilcoxon"}:
        if len(levels) != 2:
            return _not_estimable(design, f"Paired design requires exactly 2 conditions per participant (found {levels}).", unique_participants, raw_obs_count)
        wide = agg.pivot(index="participant_id", columns="condition", values="value")
        complete = wide[[levels[0], levels[1]]].dropna()
        n_pairs = len(complete)
        if n_pairs < 2:
            return _not_estimable(design, f"Paired test requires >= 2 participants observed in both '{levels[0]}' and '{levels[1]}'.", n_pairs, raw_obs_count)
        if n_pairs < len(wide):
            warnings_list.append(f"Dropped {len(wide) - n_pairs} unpaired participants lacking complete measurements.")

        a = complete[levels[0]].to_numpy(dtype=np.float64)
        b = complete[levels[1]].to_numpy(dtype=np.float64)
        diffs = a - b
        if np.std(diffs, ddof=1) < 1e-12:
            return _not_estimable(design, "All paired differences are identically zero.", n_pairs, raw_obs_count)

        diff_norm = _shapiro_diag(diffs, f"{levels[0]} - {levels[1]}")
        if design == "paired_t":
            t_res = stats.ttest_rel(a, b)
            dz = float(np.mean(diffs) / np.std(diffs, ddof=1))
            ci_lo, ci_hi = _mean_ci_95(diffs)
            return {
                "status": "ESTIMATED",
                "design": design,
                "test_name": "Paired-Samples t-test",
                "hypothesis": f"H0: mean({levels[0]} - {levels[1]}) == 0 on {feature_name} [{unit}]",
                "feature_name": feature_name,
                "unit": unit,
                "effective_n": n_pairs,
                "raw_observation_count": raw_obs_count,
                "statistic": float(t_res.statistic),
                "df": float(n_pairs - 1),
                "p_raw": float(t_res.pvalue),
                "p_adjusted": float(t_res.pvalue),
                "correction": correction,
                "alpha": alpha,
                "effect_size": {"name": "cohens_dz", "value": round(dz, 5)},
                "ci_low": ci_lo,
                "ci_high": ci_hi,
                "posthoc": [],
                "assumptions": {"paired_difference_normality": diff_norm, "warnings": warnings_list},
            }

        w_res = stats.wilcoxon(a, b)
        return {
            "status": "ESTIMATED",
            "design": design,
            "test_name": "Wilcoxon Signed-Rank Test",
            "hypothesis": f"H0: median({levels[0]} - {levels[1]}) == 0 on {feature_name} [{unit}]",
            "feature_name": feature_name,
            "unit": unit,
            "effective_n": n_pairs,
            "raw_observation_count": raw_obs_count,
            "statistic": float(w_res.statistic),
            "df": None,
            "p_raw": float(w_res.pvalue),
            "p_adjusted": float(w_res.pvalue),
            "correction": correction,
            "alpha": alpha,
            "effect_size": {"name": "rank_biserial_r", "value": _rank_biserial_paired(diffs)},
            "ci_low": None,
            "ci_high": None,
            "posthoc": [],
            "assumptions": {"paired_difference_normality": diff_norm, "warnings": warnings_list},
        }

    if design in {"one_way_anova", "welch_anova"}:
        if len(levels) < 3:
            return _not_estimable(design, f"One-way ANOVA requires >= 3 independent groups (found {levels}).", unique_participants, raw_obs_count)
        groups = [agg[agg["condition"] == lvl]["value"].to_numpy(dtype=np.float64) for lvl in levels]
        if any(g.size < 2 for g in groups):
            return _not_estimable(design, "Each ANOVA group requires >= 2 participants.", unique_participants, raw_obs_count)

        lev_stat, lev_p = stats.levene(*groups)
        grand_mean = float(np.mean(np.concatenate(groups)))
        ss_between = sum(float(g.size) * (float(np.mean(g)) - grand_mean) ** 2 for g in groups)
        ss_within = sum(float(np.sum((g - np.mean(g)) ** 2)) for g in groups)
        ss_total = ss_between + ss_within
        eta_sq = ss_between / ss_total if ss_total > 1e-18 else 0.0

        if design == "one_way_anova":
            f_stat, p_val = stats.f_oneway(*groups)
            df1 = len(levels) - 1
            df2 = sum(g.size for g in groups) - len(levels)
            test_label = "One-Way Between-Subjects ANOVA"
        else:
            w_res = anova_oneway(agg["value"].to_numpy(dtype=np.float64), agg["condition"].to_numpy(), use_var="unequal")
            f_stat = float(w_res.statistic)
            p_val = float(w_res.pvalue)
            df1, df2 = w_res.df_num, w_res.df_denom
            test_label = "Welch One-Way ANOVA (Heteroscedastic)"

        # Post-hoc Tukey HSD + multiplicity-adjusted Welch pairwise summary
        tukey = pairwise_tukeyhsd(agg["value"].to_numpy(dtype=np.float64), agg["condition"].to_numpy(), alpha=alpha)
        posthoc_rows: list[dict[str, Any]] = []
        raw_p_post: list[float] = []
        for idx, row in enumerate(tukey.summary().data[1:]):
            g_a, g_b = str(row[0]), str(row[1])
            xa = agg[agg["condition"] == g_a]["value"].to_numpy(dtype=np.float64)
            xb = agg[agg["condition"] == g_b]["value"].to_numpy(dtype=np.float64)
            _, p_pair = stats.ttest_ind(xa, xb, equal_var=False)
            raw_p_post.append(float(p_pair))
            posthoc_rows.append(
                {
                    "contrast": f"{g_a} vs {g_b}",
                    "mean_diff": round(float(row[2]), 5),
                    "p_tukey": round(float(row[3]), 6),
                    "p_raw_welch": round(float(p_pair), 6),
                }
            )
        adj_post = _adjust_pvalues(raw_p_post, correction)
        for i, row in enumerate(posthoc_rows):
            row["p_adjusted"] = adj_post[i]

        return {
            "status": "ESTIMATED",
            "design": design,
            "test_name": test_label,
            "hypothesis": f"H0: equal {feature_name} [{unit}] across {levels}",
            "feature_name": feature_name,
            "unit": unit,
            "effective_n": int(sum(g.size for g in groups)),
            "group_sizes": {lvl: int(g.size) for lvl, g in zip(levels, groups, strict=True)},
            "raw_observation_count": raw_obs_count,
            "statistic": float(f_stat),
            "df": [round(float(df1), 3), round(float(df2), 3)],
            "p_raw": float(p_val),
            "p_adjusted": float(p_val),
            "correction": correction,
            "alpha": alpha,
            "effect_size": {"name": "eta_squared", "value": round(eta_sq, 5)},
            "ci_low": None,
            "ci_high": None,
            "posthoc": posthoc_rows,
            "assumptions": {
                "normality": shapiro_checks,
                "levene": {"statistic": round(float(lev_stat), 5), "p_value": round(float(lev_p), 6)},
                "warnings": warnings_list,
            },
        }

    if design == "rm_anova":
        if len(levels) < 2:
            return _not_estimable(design, f"Repeated-measures ANOVA requires >= 2 conditions (found {levels}).", unique_participants, raw_obs_count)
        wide = agg.pivot(index="participant_id", columns="condition", values="value")
        complete_wide = wide[levels].dropna()
        n_subj = len(complete_wide)
        if n_subj < 3:
            return _not_estimable(design, f"Repeated-measures ANOVA requires >= 3 complete balanced participants across {levels} (found {n_subj}).", n_subj, raw_obs_count)
        if n_subj < len(wide):
            warnings_list.append(
                f"Excluded {len(wide) - n_subj} incomplete participant(s); AnovaRM requires complete balanced repeated cells (no silent imputation)."
            )
        long_complete = (
            complete_wide.reset_index()
            .melt(id_vars="participant_id", value_vars=levels, var_name="condition", value_name="value")
        )
        rm_res = AnovaRM(long_complete, depvar="value", subject="participant_id", within=["condition"]).fit()
        tbl = rm_res.anova_table
        f_val = float(tbl["F Value"].iloc[0])
        num_df = float(tbl["Num DF"].iloc[0])
        den_df = float(tbl["Den DF"].iloc[0])
        p_val = float(tbl["Pr > F"].iloc[0])
        # Partial eta squared from exact ANOVA F and df: F*df1 / (F*df1 + df2)
        p_eta_sq = (f_val * num_df) / max(1e-12, f_val * num_df + den_df)

        posthoc_rm: list[dict[str, Any]] = []
        raw_p_rm: list[float] = []
        for a_lbl, b_lbl in itertools.combinations(levels, 2):
            xa = complete_wide[a_lbl].to_numpy(dtype=np.float64)
            xb = complete_wide[b_lbl].to_numpy(dtype=np.float64)
            _, p_p = stats.ttest_rel(xa, xb)
            raw_p_rm.append(float(p_p))
            posthoc_rm.append({"contrast": f"{a_lbl} vs {b_lbl}", "mean_diff": round(float(np.mean(xa - xb)), 5), "p_raw": round(float(p_p), 6)})
        adj_rm = _adjust_pvalues(raw_p_rm, correction)
        for i, row in enumerate(posthoc_rm):
            row["p_adjusted"] = adj_rm[i]

        warnings_list.append("Sphericity should be verified when conditions >= 3; use mixed_lm if unbalanced or missing.")
        return {
            "status": "ESTIMATED",
            "design": design,
            "test_name": "Within-Subjects Repeated-Measures ANOVA (AnovaRM)",
            "hypothesis": f"H0: equal subject means across {levels} for {feature_name} [{unit}]",
            "feature_name": feature_name,
            "unit": unit,
            "effective_n": n_subj,
            "raw_observation_count": raw_obs_count,
            "statistic": float(f_val),
            "df": [round(num_df, 3), round(den_df, 3)],
            "p_raw": float(p_val),
            "p_adjusted": float(p_val),
            "correction": correction,
            "alpha": alpha,
            "effect_size": {"name": "partial_eta_squared", "value": round(p_eta_sq, 5)},
            "ci_low": None,
            "ci_high": None,
            "posthoc": posthoc_rm,
            "assumptions": {"normality": shapiro_checks, "warnings": warnings_list},
        }

    if design == "mixed_lm":
        if len(levels) < 2 or unique_participants < 3:
            return _not_estimable(design, "Mixed-effects model requires >= 2 conditions and >= 3 participants.", unique_participants, raw_obs_count)
        sub_df = agg[agg["condition"].isin(levels)].copy()
        sub_df["condition"] = pd.Categorical(sub_df["condition"], categories=levels, ordered=True)
        model = mixedlm("value ~ C(condition)", sub_df, groups=sub_df["participant_id"])
        fit = model.fit(reml=True)
        fe_names = [k for k in fit.fe_params.index if k != "Intercept"]
        if not fe_names:
            return _not_estimable(design, "Mixed-effects model estimated no fixed condition contrast.", unique_participants, raw_obs_count)
        target_term = fe_names[0]
        coef = float(fit.fe_params[target_term])
        z_stat = float(fit.tvalues[target_term])
        p_val = float(fit.pvalues[target_term])
        ci_tbl = fit.conf_int()
        return {
            "status": "ESTIMATED",
            "design": design,
            "test_name": "Linear Mixed-Effects Model (Random Intercept: participant_id)",
            "hypothesis": f"H0: fixed contrast '{target_term}' == 0 on {feature_name} [{unit}]",
            "feature_name": feature_name,
            "unit": unit,
            "effective_n": unique_participants,
            "raw_observation_count": raw_obs_count,
            "statistic": float(z_stat),
            "df": float(len(sub_df) - len(fe_names) - 1),
            "p_raw": float(p_val),
            "p_adjusted": float(p_val),
            "correction": correction,
            "alpha": alpha,
            "effect_size": {"name": "fixed_beta", "value": round(coef, 5)},
            "ci_low": round(float(ci_tbl.loc[target_term, 0]), 6),
            "ci_high": round(float(ci_tbl.loc[target_term, 1]), 6),
            "posthoc": [],
            "assumptions": {
                "converged": bool(getattr(fit, "converged", True)),
                "normality": shapiro_checks,
                "warnings": warnings_list,
            },
        }

    return _not_estimable(design, f"Unknown statistical design '{design}'.")
