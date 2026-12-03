"""CLI & JSONL entrypoint invoked by the Tauri/Rust application core (lazy heavy imports)."""

from __future__ import annotations

import argparse
import importlib
import importlib.metadata
import json
import sys
from pathlib import Path
from typing import Any

from .constants import PIPELINE_VERSION, RESEARCH_DISCLAIMER


def collect_runtime_health(fast: bool = False) -> dict[str, Any]:
    mods = [
        "mne",
        "edfio",
        "numpy",
        "scipy",
        "pandas",
        "pyarrow",
        "sklearn",
        "torch",
        "braindecode",
        "onnx",
        "onnxruntime",
        "skl2onnx",
        "eegprep",
    ]
    versions: dict[str, str] = {}
    if fast:
        pkg_aliases = {"sklearn": "scikit-learn"}
        for mod in mods:
            dist_name = pkg_aliases.get(mod, mod)
            try:
                versions[mod] = importlib.metadata.version(dist_name)
            except importlib.metadata.PackageNotFoundError:
                versions[mod] = "missing"
        cuda_avail = False
    else:
        for mod in mods:
            try:
                loaded = importlib.import_module(mod)
                versions[mod] = str(getattr(loaded, "__version__", "installed"))
            except (ImportError, OSError, RuntimeError) as exc:
                versions[mod] = f"missing ({exc})"
        torch_mod = importlib.import_module("torch")
        cuda_avail = bool(torch_mod.cuda.is_available())

    return {
        "status": "ok",
        "fast_mode": fast,
        "pipeline_version": PIPELINE_VERSION,
        "python_version": sys.version.split()[0],
        "cuda_available": cuda_avail,
        "disclaimer": RESEARCH_DISCLAIMER,
        "versions": versions,
    }


def _emit_progress(evt: dict[str, Any]) -> None:
    print(json.dumps(evt, default=str), flush=True)


def _emit_ok(payload: dict[str, Any]) -> int:
    print(json.dumps({"status": "ok", **payload}, default=str), flush=True)
    return 0


def _emit_error(code: str, message: str, remediation: str = "") -> int:
    print(
        json.dumps({"status": "error", "error_code": code, "message": message, "remediation": remediation}),
        flush=True,
    )
    return 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="eeg_worker")
    sub = parser.add_subparsers(dest="command", required=True)
    batch_scan = sub.add_parser("batch-scan")
    batch_scan.add_argument("sources", nargs="*")
    batch_scan.add_argument("--request")
    archive = sub.add_parser("stage-recording-archive")
    archive.add_argument("--archive", required=True, type=Path)
    archive.add_argument("--output", required=True, type=Path)
    batch_run = sub.add_parser("batch-run")
    batch_run.add_argument("--request", required=True)
    research = sub.add_parser("research-command")
    research.add_argument("--request", required=True)
    qeeg = sub.add_parser("qeeg")
    qeeg.add_argument("--request", required=True)

    p_health = sub.add_parser("health")
    p_health.add_argument("--fast", action="store_true")

    p_probe = sub.add_parser("probe")
    p_probe.add_argument("--path", required=True)

    partial = sub.add_parser("save-partial-recording")
    partial.add_argument("--source", required=True)
    partial.add_argument("--workspace", required=True)
    partial.add_argument("--expected-sha256", required=True)
    partial.add_argument("--reviewer", required=True)

    p_imp = sub.add_parser("import-recording")
    p_imp.add_argument("--source", required=True)
    p_imp.add_argument("--workspace", required=True)
    p_imp.add_argument("--participant", required=True)
    p_imp.add_argument("--consent-ref", default="")
    p_imp.add_argument("--protocol-name", default="resting_or_stress")
    p_imp.add_argument("--recording-id", default=None)
    p_imp.add_argument("--mapping-json", default=None)
    p_imp.add_argument("--allow-partial", action="store_true")
    p_imp.add_argument("--partial-reviewer", default="")
    p_imp.add_argument("--expected-sha256", default="")

    p_win = sub.add_parser("window")
    p_win.add_argument("--fif", required=True)
    p_win.add_argument("--start", type=float, default=0.0)
    p_win.add_argument("--duration", type=float, default=10.0)
    p_win.add_argument("--buckets", type=int, default=400)
    p_win.add_argument("--montage", default="10-20 Standard")
    p_win.add_argument("--bads-json", default="[]")

    p_psd = sub.add_parser("psd")
    p_psd.add_argument("--fif", required=True)
    p_psd.add_argument("--fmax", type=float, default=45.0)

    p_prep = sub.add_parser("preprocess")
    p_prep.add_argument("--raw-fif", required=True)
    p_prep.add_argument("--output-dir", required=True)
    p_prep.add_argument("--recording-id", required=True)
    p_prep.add_argument("--config-json", default="{}")
    p_prep.add_argument("--save-cleaned", action="store_true")

    p_feat = sub.add_parser("extract-features")
    p_feat.add_argument("--epochs-fif", required=True)
    p_feat.add_argument("--output-parquet", required=True)
    p_feat.add_argument("--recording-id", required=True)
    p_feat.add_argument("--processing-run-id")
    p_feat.add_argument("--participant", required=True)
    p_feat.add_argument("--label", type=int, default=None)
    p_feat.add_argument("--stage", default="unlabeled")
    p_feat.add_argument("--export-csv", action="store_true")

    p_feat_info = sub.add_parser("inspect-features")
    p_feat_info.add_argument("--parquet", required=True)

    p_clean = sub.add_parser("export-clean-eeg")
    p_clean.add_argument("--epochs-fif", required=True)
    p_clean.add_argument("--output", required=True)
    p_clean.add_argument("--recording-id", required=True)
    p_clean.add_argument("--run-id", required=True)
    p_clean.add_argument("--source-sha256", required=True)

    p_ds = sub.add_parser("build-dataset")
    p_ds.add_argument("--records-json", required=True)
    p_ds.add_argument("--output-dir", required=True)
    p_ds.add_argument("--strategy", default="loso")
    p_ds.add_argument("--task-type", default="binary")
    p_ds.add_argument("--target-name", default="participant_classification")

    p_linsp = sub.add_parser("inspect-label-file")
    p_linsp.add_argument("--path", required=True)

    p_limp = sub.add_parser("import-labels")
    p_limp.add_argument("--payload-json", required=True)

    p_tr = sub.add_parser("train")
    p_tr.add_argument("--manifest", required=True)
    p_tr.add_argument("--output-dir", required=True)
    p_tr.add_argument("--track", default="classical_ml")
    p_tr.add_argument("--algorithm", default="svm_rbf")
    p_tr.add_argument("--seed", type=int, default=42)
    p_tr.add_argument("--epochs", type=int, default=15)
    p_tr.add_argument("--prefer-cuda", action="store_true")

    p_exp = sub.add_parser("export-onnx")
    p_exp.add_argument("--training-dir", required=True)
    p_exp.add_argument("--tolerance", type=float, default=1e-5)

    p_inf = sub.add_parser("infer-verify")
    p_inf.add_argument("--bundle-dir", required=True)
    p_inf.add_argument("--epoch-npy", required=True)
    p_inf.add_argument("--channels-json", required=True)
    p_inf.add_argument("--training-reference", action="store_true")

    p_rep = sub.add_parser("export-report")
    p_rep.add_argument("--payload-json", required=True)

    p_gen = sub.add_parser("generate-sample")
    p_gen.add_argument("--output", required=True)
    p_gen.add_argument("--duration", type=float, default=12.0)

    p_study = sub.add_parser("generate-synthetic-study")
    p_study.add_argument("--workspace", required=True)
    p_study.add_argument("--n-subjects", type=int, default=6)

    p_eda = sub.add_parser("compute-eda")
    p_eda.add_argument("--fif", required=True)
    p_eda.add_argument("--start", type=float, default=None)
    p_eda.add_argument("--end", type=float, default=None)
    p_eda.add_argument("--bins", type=int, default=20)
    p_eda.add_argument("--bads-json", default="[]")
    p_eda.add_argument("--feature-parquet", default=None)

    p_corr = sub.add_parser("compute-correlation")
    p_corr.add_argument("--fif", required=True)
    p_corr.add_argument("--method", default="pearson")
    p_corr.add_argument("--start", type=float, default=None)
    p_corr.add_argument("--end", type=float, default=None)
    p_corr.add_argument("--bads-json", default="[]")

    p_stat = sub.add_parser("run-stat-test")
    p_stat.add_argument("--payload-json", required=True)

    p_srep = sub.add_parser("export-stats-report")
    p_srep.add_argument("--payload-json", required=True)

    sub.add_parser("probe-ollama")
    p_start_ol = sub.add_parser("start-ollama")
    p_start_ol.add_argument("--approved", action="store_true")
    p_inst_ol = sub.add_parser("install-ollama")
    p_inst_ol.add_argument("--approved", action="store_true")
    p_pull_ol = sub.add_parser("pull-ollama")
    p_pull_ol.add_argument("--model", required=True)
    p_pull_ol.add_argument("--approved", action="store_true")
    p_save_key = sub.add_parser("save-ollama-key")
    p_save_key.add_argument("--payload-json", required=True)
    sub.add_parser("delete-ollama-key")
    p_ev = sub.add_parser("build-evidence")
    p_ev.add_argument("--payload-json", required=True)
    p_snap = sub.add_parser("resolve-snapshot")
    p_snap.add_argument("--payload-json", required=True)
    p_kb = sub.add_parser("retrieve-knowledge")
    p_kb.add_argument("--payload-json", required=True)
    p_eegmat = sub.add_parser("run-eegmat-pilot")
    p_eegmat.add_argument("--payload-json", required=True)
    p_chat = sub.add_parser("assistant-chat")
    p_chat.add_argument("--payload-json", required=True)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    from .importer import ImportValidationError
    from .ollama_service import ApprovalRequiredError, OllamaRuntimeError

    try:
        if args.command == "batch-scan":
            from .batch_sources import scan_batch

            sources = json.loads(Path(args.request).read_text(encoding="utf-8")) if args.request else args.sources
            return _emit_ok(scan_batch(sources))
        if args.command == "batch-run":
            from .batch import run_batch

            request = json.loads(Path(args.request).read_text(encoding="utf-8-sig"))
            return _emit_ok(run_batch(request, _emit_progress))
        if args.command == "stage-recording-archive":
            from .batch_sources import stage_recording_archive

            return _emit_ok(stage_recording_archive(args.archive, args.output))
        if args.command == "research-command":
            from .research import execute

            request = json.loads(Path(args.request).read_text(encoding="utf-8-sig"))
            return _emit_ok(execute(request, lambda event: _emit_progress({"event": "progress", **event})))
        if args.command == "qeeg":
            from .qeeg import execute

            try:
                return _emit_ok(execute(json.loads(Path(args.request).read_text(encoding="utf-8")),
                                        lambda event: _emit_progress({"event": "progress", **event})))
            except TypeError as exc:
                return _emit_error("QEEG_INVALID_REQUEST", str(exc))
        if args.command == "health":
            return _emit_ok(collect_runtime_health(fast=bool(args.fast)))
        if args.command == "probe":
            from .importer import probe_recording

            return _emit_ok(probe_recording(Path(args.path)))
        if args.command == "save-partial-recording":
            from .importer import save_partial_recording

            return _emit_ok(save_partial_recording(Path(args.source), Path(args.workspace),
                                                   args.expected_sha256, args.reviewer))
        if args.command == "import-recording":
            from .importer import import_recording

            _emit_progress({"event": "progress", "stage": "import", "completed": 1, "total": 2, "message": "Validating & hashing raw file"})
            mapping = json.loads(args.mapping_json) if args.mapping_json else None
            res = import_recording(
                Path(args.source),
                Path(args.workspace),
                args.participant,
                csv_mapping=mapping,
                recording_id=args.recording_id,
                consent_ref=args.consent_ref,
                protocol_name=args.protocol_name,
                allow_partial=bool(args.allow_partial),
                partial_reviewer=args.partial_reviewer,
                expected_sha256=args.expected_sha256,
            )
            _emit_progress({"event": "progress", "stage": "import", "completed": 2, "total": 2, "message": "Writing immutable canonical FIF"})
            return _emit_ok(res)
        if args.command == "window":
            from .viewer import read_waveform_window

            bads = json.loads(args.bads_json) if args.bads_json else []
            return _emit_ok(
                read_waveform_window(
                    Path(args.fif),
                    start_s=args.start,
                    duration_s=args.duration,
                    max_buckets=args.buckets,
                    bad_channels=bads,
                    montage=args.montage,
                )
            )
        if args.command == "psd":
            from .viewer import compute_welch_psd

            return _emit_ok(compute_welch_psd(Path(args.fif), fmax_hz=args.fmax))
        if args.command == "preprocess":
            from .preprocess import preprocess_recording

            return _emit_ok(
                preprocess_recording(
                    Path(args.raw_fif),
                    Path(args.output_dir),
                    args.recording_id,
                    config=json.loads(args.config_json),
                    progress_cb=_emit_progress,
                    save_cleaned=args.save_cleaned,
                )
            )
        if args.command == "extract-features":
            from .features import extract_features_to_parquet

            _emit_progress({"event": "progress", "stage": "features", "completed": 1, "total": 2, "message": "Computing epoch spectral & Hjorth matrix"})
            res = extract_features_to_parquet(
                Path(args.epochs_fif),
                Path(args.output_parquet),
                args.recording_id,
                args.participant,
                label=args.label,
                protocol_stage=args.stage,
                export_csv=bool(args.export_csv),
                processing_run_id=args.processing_run_id,
            )
            _emit_progress({"event": "progress", "stage": "features", "completed": 2, "total": 2, "message": "Apache Parquet written cleanly"})
            return _emit_ok(res)
        if args.command == "inspect-features":
            from .features import inspect_feature_parquet

            return _emit_ok(inspect_feature_parquet(Path(args.parquet)))

        if args.command == "export-clean-eeg":
            from .clean_export import export_clean_eeg

            return _emit_ok(export_clean_eeg(
                Path(args.epochs_fif), Path(args.output), args.recording_id, args.run_id, args.source_sha256,
            ))

        if args.command == "build-dataset":
            from .dataset import build_dataset_snapshot, verify_subject_disjoint_folds

            _emit_progress({"event": "progress", "stage": "dataset", "completed": 1, "total": 2, "message": "Enforcing participant_id grouping prior to window splits"})
            records = json.loads(Path(args.records_json).read_text(encoding="utf-8"))
            snap = build_dataset_snapshot(
                records,
                Path(args.output_dir),
                split_strategy=args.strategy,
                task_type=args.task_type,
                target_name=args.target_name,
            )
            audit = verify_subject_disjoint_folds(snap["manifest_path"])
            _emit_progress({"event": "progress", "stage": "dataset", "completed": 2, "total": 2, "message": "Zero-leakage fold audit completed"})
            return _emit_ok({**snap, "audit": audit})
        if args.command == "inspect-label-file":
            from .labels_import import inspect_label_table

            return _emit_ok(inspect_label_table(Path(args.path)))
        if args.command == "import-labels":
            from .labels_import import match_and_audit_labels

            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            return _emit_ok(match_and_audit_labels(**payload))
        if args.command == "train":
            from .trainer import train_model

            return _emit_ok(
                train_model(
                    Path(args.manifest),
                    Path(args.output_dir),
                    track=args.track,
                    algorithm=args.algorithm,
                    seed=args.seed,
                    max_epochs=args.epochs,
                    prefer_cuda=bool(args.prefer_cuda),
                    progress_cb=_emit_progress,
                )
            )
        if args.command == "export-onnx":
            from .onnx_export import ParityCheckError, export_model_and_verify_parity

            try:
                return _emit_ok(export_model_and_verify_parity(Path(args.training_dir), parity_tolerance=args.tolerance))
            except ParityCheckError as exc:
                return _emit_error("ONNX_PARITY_FAILED", str(exc), "Check opset compatibility and scaler match.")
        if args.command == "infer-verify":
            import numpy as np

            from .infer import run_onnx_inference

            epoch_arr = np.load(Path(args.epoch_npy))
            ch_names = json.loads(args.channels_json)
            return _emit_ok(run_onnx_inference(
                Path(args.bundle_dir), epoch_arr, ch_names, training_reference=args.training_reference,
            ))
        if args.command == "export-report":
            from .reports import export_research_report

            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            return _emit_ok(export_research_report(output_dir=Path(payload.pop("output_dir")), **payload))
        if args.command == "generate-sample":
            import mne
            import numpy as np

            sfreq = 256.0
            n_samples = int(sfreq * float(args.duration))
            t = np.arange(n_samples, dtype=np.float64) / sfreq
            ch_names = ["Fp1", "Fp2", "F3", "F4", "C3", "C4", "O1", "O2"]
            signals = np.vstack(
                [
                    20e-6 * np.sin(2.0 * np.pi * 10.0 * t + idx * 0.3) + 8e-6 * np.sin(2.0 * np.pi * 6.0 * t)
                    for idx in range(len(ch_names))
                ]
            )
            info = mne.create_info(ch_names=ch_names, sfreq=sfreq, ch_types="eeg")
            raw = mne.io.RawArray(signals, info, verbose=False)
            raw.set_annotations(mne.Annotations([1.0, 4.0], [2.0, 2.0], ["Baseline", "Task"]))
            out_path = Path(args.output)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            mne.export.export_raw(out_path, raw, fmt="edf", overwrite=True, verbose=False)
            return _emit_ok({"edf_path": str(out_path), "sfreq_hz": sfreq, "n_channels": len(ch_names)})
        if args.command == "generate-synthetic-study":
            from .synthetic_study import create_synthetic_study

            _emit_progress({"event": "progress", "stage": "synthetic_study", "completed": 1, "total": 2, "message": "Generating multi-subject synthetic EEG study"})
            recs = create_synthetic_study(Path(args.workspace), n_subjects=int(args.n_subjects))
            _emit_progress({"event": "progress", "stage": "synthetic_study", "completed": 2, "total": 2, "message": "Synthetic study ready"})
            return _emit_ok({"records": recs, "n_subjects": len(recs)})
        if args.command == "compute-eda":
            from .eda_corr import compute_channel_eda

            bads = json.loads(args.bads_json) if args.bads_json else []
            pq_path = Path(args.feature_parquet) if args.feature_parquet else None
            fif_path = Path(args.fif)
            eda_res = compute_channel_eda(
                fif_path,
                start_s=args.start,
                end_s=args.end,
                bad_channels=bads,
                bins=args.bins,
                feature_parquet=pq_path,
                progress_cb=_emit_progress,
            )
            try:
                from .analysis_artifacts import write_eda_analysis

                ws_root = next((p.parent for p in fif_path.parents if p.name == "data"), fif_path.parent)
                rec_slug = fif_path.parent.name if fif_path.stem in {"raw", "cleaned_raw", "epochs"} else fif_path.stem
                eda_json = write_eda_analysis(
                    ws_root,
                    analysis_id=f"eda-{rec_slug}",
                    recording_id=rec_slug,
                    eda=eda_res,
                )
                eda_res["analysis_json_path"] = str(eda_json)
            except Exception:
                pass
            return _emit_ok(eda_res)
        if args.command == "compute-correlation":
            from .eda_corr import compute_channel_correlation

            bads = json.loads(args.bads_json) if args.bads_json else []
            fif_path = Path(args.fif)
            corr_res = compute_channel_correlation(
                fif_path,
                method=args.method,
                start_s=args.start,
                end_s=args.end,
                bad_channels=bads,
                progress_cb=_emit_progress,
            )
            try:
                from .analysis_artifacts import write_eda_analysis

                ws_root = next((p.parent for p in fif_path.parents if p.name == "data"), fif_path.parent)
                rec_slug = fif_path.parent.name if fif_path.stem in {"raw", "cleaned_raw", "epochs"} else fif_path.stem
                eda_json = ws_root / "analyses" / f"eda-{rec_slug}" / "eda_analysis.json"
                eda_stub: dict[str, Any] = {
                    "n_channels": corr_res.get("n_channels", 0),
                    "sfreq_hz": None,
                    "window_start_s": corr_res.get("window_start_s", args.start),
                    "window_end_s": corr_res.get("window_end_s", args.end),
                }
                if eda_json.is_file():
                    prev = json.loads(eda_json.read_text(encoding="utf-8"))
                    prev_ev = next((e for e in (prev.get("evidence") or []) if e.get("id") == "EV-EDA-CHANNELS"), {})
                    eda_stub["n_channels"] = prev_ev.get("value", eda_stub["n_channels"])
                    eda_stub["sfreq_hz"] = (prev.get("processing") or {}).get("sampling_hz")
                corr_res["analysis_json_path"] = str(
                    write_eda_analysis(
                        ws_root,
                        analysis_id=f"eda-{rec_slug}",
                        recording_id=rec_slug,
                        eda=eda_stub,
                        correlation=corr_res,
                    )
                )
            except Exception:
                pass
            return _emit_ok(corr_res)
        if args.command == "run-stat-test":
            import pandas as pd

            from .statistics import run_statistical_analysis

            _emit_progress({"event": "progress", "stage": "statistics", "completed": 1, "total": 2, "message": "Running participant-level inferential test"})
            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            ws_root_arg = payload.pop("workspace_root", None)
            rec_id_arg = payload.pop("recording_id", None)
            sources = payload.pop("subject_sources", None)
            inferred_ws: Path | None = Path(ws_root_arg) if ws_root_arg else None
            if not payload.get("records") and isinstance(sources, list):
                feat_col = str(payload.get("feature_name", "rms_uv"))
                resolved: list[dict[str, Any]] = []
                for src in sources:
                    pq = src.get("parquet_path")
                    cond = str(src.get("condition") or "").strip()
                    pid = str(src.get("participant_id") or "").strip()
                    if not pq or not pid or not cond or cond.lower() == "unlabeled":
                        continue
                    pq_file = Path(pq)
                    if inferred_ws is None:
                        inferred_ws = next((p.parent for p in pq_file.parents if p.name == "data"), None)
                    if not pq_file.exists():
                        continue
                    df_pq = pd.read_parquet(pq_file)
                    if feat_col in df_pq.columns:
                        vals = pd.to_numeric(df_pq[feat_col], errors="coerce").dropna()
                        if len(vals) > 0:
                            resolved.append({
                                "participant_id": pid,
                                "condition": cond,
                                "value": float(vals.mean()),
                            })
                payload["records"] = resolved
            res = run_statistical_analysis(**payload)
            if inferred_ws is not None and inferred_ws.exists():
                try:
                    from .analysis_artifacts import write_eda_analysis

                    rec_slug = str(rec_id_arg or "cohort")
                    stat_json = write_eda_analysis(
                        inferred_ws,
                        analysis_id=f"stat-{rec_slug}",
                        recording_id=rec_slug,
                        eda={"n_channels": 0, "sfreq_hz": 0.0, "window_start_s": 0.0, "window_end_s": 0.0},
                        statistical_test=res,
                    )
                    res["analysis_json_path"] = str(stat_json)
                except Exception:
                    pass
            _emit_progress({"event": "progress", "stage": "statistics", "completed": 2, "total": 2, "message": "Statistical test completed"})
            return _emit_ok(res)
        if args.command == "export-stats-report":
            from .reports_stats import export_statistics_bundle

            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            out_dir = Path(payload.pop("output_dir"))
            return _emit_ok(export_statistics_bundle(out_dir, payload))
        if args.command == "probe-ollama":
            from .ollama_service import probe_ollama_runtime

            return _emit_ok(probe_ollama_runtime())
        if args.command == "start-ollama":
            from .ollama_service import start_ollama_daemon

            return _emit_ok(start_ollama_daemon(approved=args.approved))
        if args.command == "install-ollama":
            from .ollama_service import install_ollama_official

            return _emit_ok(install_ollama_official(approved=args.approved))
        if args.command == "pull-ollama":
            from .ollama_service import pull_ollama_model

            def on_pull(ev: dict[str, Any]) -> None:
                _emit_progress(ev.get("pct"), ev.get("status", "pulling"), int(ev.get("completed") or 0), max(1, int(ev.get("total") or 1)))

            return _emit_ok(pull_ollama_model(args.model, approved=args.approved, progress_cb=on_pull))
        if args.command == "save-ollama-key":
            from .secrets import save_secret

            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            return _emit_ok(save_secret("ollama_cloud_api_key", str(payload.get("api_key") or "")))
        if args.command == "delete-ollama-key":
            from .secrets import delete_secret

            return _emit_ok({"deleted": delete_secret("ollama_cloud_api_key")})
        if args.command == "build-evidence":
            from .evidence_adapter import build_evidence_packet

            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            return _emit_ok(build_evidence_packet(**payload))
        if args.command == "resolve-snapshot":
            from .evidence_adapter import resolve_evidence_snapshot

            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            return _emit_ok(resolve_evidence_snapshot(**payload))
        if args.command == "retrieve-knowledge":
            from .knowledge_rag import retrieve_knowledge

            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            return _emit_ok(retrieve_knowledge(**payload))
        if args.command == "run-eegmat-pilot":
            from .eegmat_pilot import evaluate_eegmat_cohort

            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            return _emit_ok(evaluate_eegmat_cohort(**payload))
        if args.command == "assistant-chat":
            from .ai_assistant import run_evidence_rag_assistant, run_grounded_assistant

            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            snap = payload.get("snapshot")
            ev_pkt = payload.get("evidence_packet")
            if payload.get("use_rag") or snap or (isinstance(ev_pkt, dict) and ev_pkt.get("snapshot_id")):
                resolved_snap = snap if isinstance(snap, dict) and snap else ev_pkt
                return _emit_ok(
                    run_evidence_rag_assistant(
                        prompt=str(payload.get("prompt") or ""),
                        snapshot=resolved_snap if isinstance(resolved_snap, dict) else {},
                        mode=str(payload.get("mode") or "local"),
                        model=str(payload.get("model") or "gemma4:e4b"),
                        model_digest=payload.get("model_digest"),
                        history=payload.get("history"),
                        consent_approved=bool(payload.get("consent_approved", False)),
                        api_key=payload.get("api_key"),
                        base_url=payload.get("base_url"),
                    )
                )

            token_count = 0

            def on_token(tok: str) -> None:
                nonlocal token_count
                token_count += 1
                print(
                    json.dumps({"event": "progress", "stage": "ai_token", "completed": token_count, "total": token_count + 1, "message": tok}),
                    flush=True,
                )

            grounded_keys = ("prompt", "evidence_packet", "mode", "model", "history", "consent_approved", "api_key", "base_url")
            grounded_args = {k: payload[k] for k in grounded_keys if k in payload}
            if "evidence_packet" not in grounded_args or grounded_args["evidence_packet"] is None:
                grounded_args["evidence_packet"] = {"scope": {"scope_key": "workspace"}, "refs": [], "unavailable_sections": []}
            return _emit_ok(run_grounded_assistant(**grounded_args, on_token=on_token))
    except ImportValidationError as exc:
        return _emit_error(exc.code, exc.message, exc.remediation)
    except ApprovalRequiredError as exc:
        return _emit_error("APPROVAL_REQUIRED", str(exc))
    except OllamaRuntimeError as exc:
        return _emit_error(exc.code, str(exc))
    except (OSError, ValueError, RuntimeError, KeyError, TypeError) as exc:
        return _emit_error("WORKER_ERROR", str(exc))
    return 0
