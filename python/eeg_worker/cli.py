"""CLI & JSONL entrypoint invoked by the Tauri/Rust application core."""

from __future__ import annotations

import argparse
import importlib
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np

from .constants import PIPELINE_VERSION, RESEARCH_DISCLAIMER
from .dataset import build_dataset_snapshot, verify_subject_disjoint_folds
from .features import extract_features_to_parquet
from .importer import ImportValidationError, import_recording, probe_recording
from .infer import run_onnx_inference
from .onnx_export import ParityCheckError, export_model_and_verify_parity
from .preprocess import preprocess_recording
from .reports import export_research_report
from .trainer import train_model
from .viewer import compute_welch_psd, read_waveform_window


def collect_runtime_health() -> dict[str, Any]:
    mods = ["mne", "edfio", "numpy", "scipy", "pandas", "pyarrow", "sklearn", "torch", "braindecode", "onnx", "onnxruntime", "skl2onnx", "eegprep"]
    versions: dict[str, str] = {}
    for mod in mods:
        try:
            loaded = importlib.import_module(mod)
            versions[mod] = str(getattr(loaded, "__version__", "installed"))
        except (ImportError, OSError, RuntimeError) as exc:
            versions[mod] = f"missing ({exc})"

    torch_mod = importlib.import_module("torch")
    return {
        "status": "ok",
        "pipeline_version": PIPELINE_VERSION,
        "python_version": sys.version.split()[0],
        "cuda_available": bool(torch_mod.cuda.is_available()),
        "disclaimer": RESEARCH_DISCLAIMER,
        "versions": versions,
    }


def _emit_ok(payload: dict[str, Any]) -> int:
    print(json.dumps({"status": "ok", **payload}, default=str))
    return 0


def _emit_error(code: str, message: str, remediation: str = "") -> int:
    print(json.dumps({"status": "error", "error_code": code, "message": message, "remediation": remediation}))
    return 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="eeg_worker")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("health")

    p_probe = sub.add_parser("probe")
    p_probe.add_argument("--path", required=True)

    p_imp = sub.add_parser("import-recording")
    p_imp.add_argument("--source", required=True)
    p_imp.add_argument("--workspace", required=True)
    p_imp.add_argument("--participant", required=True)
    p_imp.add_argument("--recording-id", default=None)
    p_imp.add_argument("--mapping-json", default=None)

    p_win = sub.add_parser("window")
    p_win.add_argument("--fif", required=True)
    p_win.add_argument("--start", type=float, default=0.0)
    p_win.add_argument("--duration", type=float, default=10.0)
    p_win.add_argument("--buckets", type=int, default=400)

    p_psd = sub.add_parser("psd")
    p_psd.add_argument("--fif", required=True)
    p_psd.add_argument("--fmax", type=float, default=45.0)

    p_prep = sub.add_parser("preprocess")
    p_prep.add_argument("--raw-fif", required=True)
    p_prep.add_argument("--output-dir", required=True)
    p_prep.add_argument("--recording-id", required=True)
    p_prep.add_argument("--config-json", default="{}")

    p_feat = sub.add_parser("extract-features")
    p_feat.add_argument("--epochs-fif", required=True)
    p_feat.add_argument("--output-parquet", required=True)
    p_feat.add_argument("--recording-id", required=True)
    p_feat.add_argument("--participant", required=True)
    p_feat.add_argument("--label", type=int, default=None)
    p_feat.add_argument("--stage", default="unlabeled")

    p_ds = sub.add_parser("build-dataset")
    p_ds.add_argument("--records-json", required=True)
    p_ds.add_argument("--output-dir", required=True)
    p_ds.add_argument("--strategy", default="loso")

    p_tr = sub.add_parser("train")
    p_tr.add_argument("--manifest", required=True)
    p_tr.add_argument("--output-dir", required=True)
    p_tr.add_argument("--track", default="classical_ml")
    p_tr.add_argument("--algorithm", default="svm_rbf")
    p_tr.add_argument("--seed", type=int, default=42)
    p_tr.add_argument("--epochs", type=int, default=15)

    p_exp = sub.add_parser("export-onnx")
    p_exp.add_argument("--training-dir", required=True)
    p_exp.add_argument("--tolerance", type=float, default=1e-5)

    p_inf = sub.add_parser("infer-verify")
    p_inf.add_argument("--bundle-dir", required=True)
    p_inf.add_argument("--epoch-npy", required=True)
    p_inf.add_argument("--channels-json", required=True)

    p_rep = sub.add_parser("export-report")
    p_rep.add_argument("--payload-json", required=True)

    p_gen = sub.add_parser("generate-sample")
    p_gen.add_argument("--output", required=True)
    p_gen.add_argument("--duration", type=float, default=12.0)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.command == "health":
            return _emit_ok(collect_runtime_health())
        if args.command == "probe":
            return _emit_ok(probe_recording(Path(args.path)))
        if args.command == "import-recording":
            mapping = json.loads(args.mapping_json) if args.mapping_json else None
            return _emit_ok(
                import_recording(
                    Path(args.source),
                    Path(args.workspace),
                    args.participant,
                    csv_mapping=mapping,
                    recording_id=args.recording_id,
                )
            )
        if args.command == "window":
            return _emit_ok(read_waveform_window(Path(args.fif), args.start, args.duration, args.buckets))
        if args.command == "psd":
            return _emit_ok(compute_welch_psd(Path(args.fif), fmax_hz=args.fmax))
        if args.command == "preprocess":
            return _emit_ok(
                preprocess_recording(
                    Path(args.raw_fif),
                    Path(args.output_dir),
                    args.recording_id,
                    config=json.loads(args.config_json),
                )
            )
        if args.command == "extract-features":
            return _emit_ok(
                extract_features_to_parquet(
                    Path(args.epochs_fif),
                    Path(args.output_parquet),
                    args.recording_id,
                    args.participant,
                    label=args.label,
                    protocol_stage=args.stage,
                )
            )
        if args.command == "build-dataset":
            records = json.loads(Path(args.records_json).read_text(encoding="utf-8"))
            snap = build_dataset_snapshot(records, Path(args.output_dir), split_strategy=args.strategy)
            audit = verify_subject_disjoint_folds(snap["manifest_path"])
            return _emit_ok({**snap, "audit": audit})
        if args.command == "train":
            return _emit_ok(
                train_model(
                    Path(args.manifest),
                    Path(args.output_dir),
                    track=args.track,
                    algorithm=args.algorithm,
                    seed=args.seed,
                    max_epochs=args.epochs,
                )
            )
        if args.command == "export-onnx":
            return _emit_ok(export_model_and_verify_parity(Path(args.training_dir), parity_tolerance=args.tolerance))
        if args.command == "infer-verify":
            epoch_arr = np.load(Path(args.epoch_npy))
            ch_names = json.loads(args.channels_json)
            return _emit_ok(run_onnx_inference(Path(args.bundle_dir), epoch_arr, ch_names))
        if args.command == "export-report":
            payload = json.loads(Path(args.payload_json).read_text(encoding="utf-8"))
            return _emit_ok(export_research_report(output_dir=Path(payload.pop("output_dir")), **payload))
        if args.command == "generate-sample":
            import mne

            sfreq = 256.0
            n_samples = int(sfreq * float(args.duration))
            t = np.arange(n_samples, dtype=np.float64) / sfreq
            ch_names = ["Fp1", "Fp2", "F3", "F4", "C3", "C4", "O1", "O2"]
            signals = np.vstack([
                20e-6 * np.sin(2.0 * np.pi * 10.0 * t + idx * 0.3)
                + 8e-6 * np.sin(2.0 * np.pi * 6.0 * t)
                for idx in range(len(ch_names))
            ])
            info = mne.create_info(ch_names=ch_names, sfreq=sfreq, ch_types="eeg")
            raw = mne.io.RawArray(signals, info, verbose=False)
            raw.set_annotations(mne.Annotations([1.0, 4.0], [2.0, 2.0], ["Baseline", "Task"]))
            out_path = Path(args.output)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            mne.export.export_raw(out_path, raw, fmt="edf", overwrite=True, verbose=False)
            return _emit_ok({"edf_path": str(out_path), "sfreq_hz": sfreq, "n_channels": len(ch_names)})
    except ImportValidationError as exc:
        return _emit_error(exc.code, exc.message, exc.remediation)
    except ParityCheckError as exc:
        return _emit_error("ONNX_PARITY_FAILED", str(exc), "Check opset compatibility and scaler match.")
    except (OSError, ValueError, RuntimeError, KeyError) as exc:
        return _emit_error("WORKER_ERROR", str(exc))
    return 0
