"""CSV/Excel external label reader, schema validator, and mismatch auditor."""

from __future__ import annotations

import hashlib
import math
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd


def _read_tabular_labels(path: Path) -> pd.DataFrame:
    src = Path(path)
    if not src.is_file():
        raise ValueError(f"Label file does not exist: {src}")
    suffix = src.suffix.lower()
    if suffix == ".csv":
        df = pd.read_csv(src)
    elif suffix in {".xlsx", ".xlsm"}:
        df = pd.read_excel(src, engine="openpyxl")
    else:
        raise ValueError("Unsupported label spreadsheet format. Select a .csv or .xlsx file.")
    df.columns = [str(c).strip() for c in df.columns]
    return df


def inspect_label_table(label_path: Path | str, max_rows: int = 8) -> dict[str, Any]:
    """Read columns and sanitized preview rows from a local CSV/XLSX label sheet."""
    src = Path(label_path)
    df = _read_tabular_labels(src)
    preview = []
    for rec in df.head(max_rows).to_dict(orient="records"):
        clean: dict[str, Any] = {}
        for k, v in rec.items():
            if pd.isna(v) or isinstance(v, (np.floating, float)) and not math.isfinite(float(v)):
                clean[str(k)] = None
            else:
                clean[str(k)] = v.item() if hasattr(v, "item") else v
        preview.append(clean)
    return {
        "path": str(src),
        "columns": [str(c) for c in df.columns],
        "total_rows": int(len(df)),
        "preview_rows": preview,
    }


def _norm_key(val: Any) -> str:
    if val is None or (isinstance(val, float) and not math.isfinite(val)) or pd.isna(val):
        return ""
    text = str(val).strip()
    if text.endswith(".0") and text[:-2].isdigit():
        text = text[:-2]
    return text.casefold()


def match_and_audit_labels(
    label_path: Path | str,
    inventory: list[dict[str, Any]],
    participant_col: str,
    target_col: str,
    task_type: str = "binary",
    session_col: str | None = None,
    recording_col: str | None = None,
    condition_col: str | None = None,
    threshold_cutoff: float | None = None,
    output_dir: Path | str | None = None,
) -> dict[str, Any]:
    """Match external CSV/XLSX targets to recordings strictly without fabricating missing labels."""
    src = Path(label_path)
    df = _read_tabular_labels(src)
    for required in (participant_col, target_col):
        if required not in df.columns:
            raise ValueError(f"Column '{required}' not found in {src.name}.")
    if task_type not in {"binary", "multiclass", "regression"}:
        raise ValueError(f"Unsupported task_type '{task_type}'.")

    source_sha = hashlib.sha256(src.read_bytes()).hexdigest()

    # Build lookup index on recording inventory
    inv_by_rec: dict[str, dict[str, Any]] = {}
    inv_by_part_sess: dict[tuple[str, str], list[dict[str, Any]]] = {}
    inv_by_part: dict[str, list[dict[str, Any]]] = {}
    for rec in inventory:
        rid_k = _norm_key(rec.get("recording_id"))
        pid_k = _norm_key(rec.get("participant_id"))
        sid_k = _norm_key(rec.get("session_id"))
        if rid_k:
            inv_by_rec[rid_k] = rec
        if pid_k:
            inv_by_part.setdefault(pid_k, []).append(rec)
            inv_by_part_sess.setdefault((pid_k, sid_k), []).append(rec)

    seen_keys: dict[str, int] = {}
    duplicate_participants: set[str] = set()
    unmatched_labels: list[str] = []
    missing_rows: list[str] = []
    valid_rows: list[tuple[dict[str, Any], dict[str, Any]]] = []
    audit_rows: list[dict[str, Any]] = []

    raw_keys: list[tuple[int, str, dict[str, Any], str]] = []
    for idx, row in df.iterrows():
        pid_raw = str(row.get(participant_col) or "").strip()
        pid_k = _norm_key(pid_raw)
        rid_k = _norm_key(row.get(recording_col)) if recording_col and recording_col in df.columns else ""
        sid_k = _norm_key(row.get(session_col)) if session_col and session_col in df.columns else ""
        key_id = rid_k or (f"{pid_k}::{sid_k}" if sid_k else pid_k)
        if key_id:
            seen_keys[key_id] = seen_keys.get(key_id, 0) + 1
        raw_keys.append((int(idx) + 2, pid_raw, row.to_dict(), key_id))

    dup_keys = {k for k, cnt in seen_keys.items() if cnt > 1}
    matched_rec_ids: set[str] = set()
    referenced_rec_ids: set[str] = set()

    for excel_row, pid_raw, row_dict, key_id in raw_keys:
        if not key_id:
            audit_rows.append({"source_row": excel_row, "participant_id": "", "target_raw": "", "status": "MISSING_KEY"})
            missing_rows.append(f"row:{excel_row}")
            continue
        pid_k = _norm_key(pid_raw)
        rid_k = _norm_key(row_dict.get(recording_col)) if recording_col and recording_col in df.columns else ""
        sid_k = _norm_key(row_dict.get(session_col)) if session_col and session_col in df.columns else ""
        ref_matches: list[dict[str, Any]] = []
        if rid_k and rid_k in inv_by_rec:
            ref_matches = [inv_by_rec[rid_k]]
        elif sid_k and (pid_k, sid_k) in inv_by_part_sess:
            ref_matches = inv_by_part_sess[(pid_k, sid_k)]
        elif pid_k in inv_by_part:
            ref_matches = inv_by_part[pid_k]
        for inv_rec in ref_matches:
            referenced_rec_ids.add(str(inv_rec["recording_id"]))

        if key_id in dup_keys:
            duplicate_participants.add(pid_raw or key_id)
            audit_rows.append({"source_row": excel_row, "participant_id": pid_raw, "target_raw": str(row_dict.get(target_col, "")), "status": "DUPLICATE_KEY"})
            continue

        raw_val = row_dict.get(target_col)
        if raw_val is None or pd.isna(raw_val) or str(raw_val).strip() == "":
            missing_rows.append(pid_raw or key_id)
            audit_rows.append({"source_row": excel_row, "participant_id": pid_raw, "target_raw": "", "status": "MISSING_TARGET"})
            continue

        matched_list = ref_matches

        if not matched_list:
            unmatched_labels.append(pid_raw or key_id)
            audit_rows.append({"source_row": excel_row, "participant_id": pid_raw, "target_raw": str(raw_val), "status": "UNMATCHED_EXTERNAL_ROW"})
            continue

        for inv_rec in matched_list:
            matched_rec_ids.add(str(inv_rec["recording_id"]))
            valid_rows.append((inv_rec, {"excel_row": excel_row, "raw": raw_val, "row": row_dict}))

    # Normalize class mapping on matched finite values
    categorical_map: dict[str, int] = {}
    if task_type in {"binary", "multiclass"} and threshold_cutoff is None:
        raw_labels = sorted({str(meta["raw"]).strip() for _, meta in valid_rows})
        if raw_labels and all(lbl in {"0", "1", "0.0", "1.0"} for lbl in raw_labels) and task_type == "binary":
            categorical_map = {lbl: int(float(lbl)) for lbl in raw_labels}
        else:
            categorical_map = {lbl: idx for idx, lbl in enumerate(raw_labels)}
        if task_type == "binary" and len(set(categorical_map.values())) > 2:
            raise ValueError(
                f"Binary task selected, but matched values in '{target_col}' contain {len(set(categorical_map.values()))} classes ({raw_labels}). Select multiclass or specify threshold cutoff."
            )

    matched_targets: list[dict[str, Any]] = []
    class_balance: dict[str, int] = {}
    numeric_vals: list[float] = []

    for inv_rec, meta in valid_rows:
        raw_val = meta["raw"]
        raw_str = str(raw_val).strip()
        cond_val = None
        if condition_col and condition_col in meta["row"] and pd.notna(meta["row"][condition_col]):
            cond_val = str(meta["row"][condition_col]).strip() or None

        numeric_v: float | None = None
        class_lbl: str | None = None
        rule = ""

        if task_type == "regression":
            try:
                numeric_v = float(raw_val)
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Non-numeric target '{raw_str}' for regression column '{target_col}'.") from exc
            if not math.isfinite(numeric_v):
                missing_rows.append(str(inv_rec["participant_id"]))
                audit_rows.append({"source_row": meta["excel_row"], "participant_id": str(inv_rec["participant_id"]), "target_raw": raw_str, "status": "MISSING_TARGET"})
                continue
            numeric_vals.append(numeric_v)
        elif threshold_cutoff is not None and task_type == "binary":
            try:
                num = float(raw_val)
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Cutoff threshold requires numeric target values in '{target_col}' (found '{raw_str}').") from exc
            cls_idx = 1 if num >= float(threshold_cutoff) else 0
            numeric_v = num
            class_lbl = str(cls_idx)
            rule = f">={threshold_cutoff}"
            class_balance[class_lbl] = class_balance.get(class_lbl, 0) + 1
        else:
            cls_idx = categorical_map[raw_str]
            numeric_v = float(cls_idx)
            class_lbl = raw_str
            class_balance[raw_str] = class_balance.get(raw_str, 0) + 1

        audit_rows.append({
            "source_row": meta["excel_row"],
            "participant_id": str(inv_rec["participant_id"]),
            "recording_id": str(inv_rec["recording_id"]),
            "target_raw": raw_str,
            "assigned_class": class_lbl if class_lbl is not None else "",
            "status": "MATCHED",
        })
        matched_targets.append({
            "recording_id": str(inv_rec["recording_id"]),
            "participant_id": str(inv_rec["participant_id"]),
            "session_id": str(inv_rec.get("session_id") or ""),
            "target_name": target_col,
            "task_type": task_type,
            "raw_value": raw_str,
            "numeric_value": numeric_v,
            "class_label": class_lbl,
            "condition_name": cond_val or (class_lbl if class_lbl else None),
            "label_source": "excel_import" if src.suffix.lower() != ".csv" else "csv_import",
            "threshold_rule": rule,
        })

    unmatched_recordings: list[str] = []
    unlabeled_recordings: list[str] = []
    for rec in inventory:
        rid = str(rec["recording_id"])
        pid = str(rec.get("participant_id") or rid)
        if rid not in matched_rec_ids:
            unlabeled_recordings.append(pid)
        if rid not in referenced_rec_ids:
            unmatched_recordings.append(pid)
            audit_rows.append({
                "source_row": "",
                "participant_id": pid,
                "recording_id": rid,
                "target_raw": "",
                "assigned_class": "",
                "status": "UNMATCHED_RECORDING",
            })

    audit_out_dir = Path(output_dir) if output_dir else src.parent
    audit_out_dir.mkdir(parents=True, exist_ok=True)
    audit_csv_path = audit_out_dir / "label_audit.csv"
    pd.DataFrame(audit_rows).to_csv(audit_csv_path, index=False)

    target_summary: dict[str, Any] = {"class_balance": class_balance}
    if numeric_vals:
        arr = np.asarray(numeric_vals, dtype=float)
        target_summary.update({
            "mean": round(float(np.mean(arr)), 4),
            "sd": round(float(np.std(arr, ddof=1)) if arr.size > 1 else 0.0, 4),
            "min": round(float(np.min(arr)), 4),
            "max": round(float(np.max(arr)), 4),
        })

    return {
        "source_path": str(src),
        "source_sha256": source_sha,
        "target_name": target_col,
        "task_type": task_type,
        "label_map": {str(v): k for k, v in categorical_map.items()} if categorical_map else {},
        "matched_targets": matched_targets,
        "audit_csv_path": str(audit_csv_path),
        "target_summary": target_summary,
        "audit": {
            "matched_count": len(matched_targets),
            "unmatched_recording_count": len(unmatched_recordings),
            "unlabeled_recording_count": len(unlabeled_recordings),
            "unmatched_label_count": len(unmatched_labels),
            "duplicate_count": len(duplicate_participants),
            "missing_value_count": len(missing_rows),
            "unmatched_recordings": sorted(set(unmatched_recordings)),
            "unlabeled_recordings": sorted(set(unlabeled_recordings)),
            "unmatched_labels": unmatched_labels,
            "duplicate_participants": sorted(duplicate_participants),
            "missing_rows": missing_rows,
        },
    }
