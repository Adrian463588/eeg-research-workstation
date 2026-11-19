"""Gate 1 scientific stack smoke verification: imports, MNE EDF/FIF roundtrip, CPU training, and ONNX parity."""

from __future__ import annotations

import importlib
import tempfile
from pathlib import Path

import mne
import numpy as np
import onnx
import onnxruntime as ort
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
import torch
from skl2onnx import convert_sklearn
from skl2onnx.common.data_types import FloatTensorType
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

REQUIRED_MODULES = [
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
    "brainflow",
    "eegprep",
]


def collect_versions() -> dict[str, str]:
    versions: dict[str, str] = {}
    for mod_name in REQUIRED_MODULES:
        mod = importlib.import_module(mod_name)
        versions[mod_name] = getattr(mod, "__version__", "unknown")
    return versions


def test_imports() -> None:
    versions = collect_versions()
    assert len(versions) == len(REQUIRED_MODULES)


def test_mne_roundtrip() -> None:
    sfreq = 256.0
    n_channels = 8
    n_times = int(sfreq * 4)
    rng = np.random.default_rng(42)
    data = rng.normal(0.0, 20e-6, size=(n_channels, n_times))
    ch_names = ["Fp1", "Fp2", "F3", "F4", "C3", "C4", "O1", "O2"]
    info = mne.create_info(ch_names=ch_names, sfreq=sfreq, ch_types="eeg")
    raw = mne.io.RawArray(data, info, verbose=False)
    raw.filter(l_freq=1.0, h_freq=40.0, verbose=False)

    with tempfile.TemporaryDirectory() as tmp:
        fif_path = Path(tmp) / "synthetic_raw.fif"
        edf_path = Path(tmp) / "synthetic.edf"
        raw.save(fif_path, overwrite=True, verbose=False)
        reloaded_fif = mne.io.read_raw_fif(fif_path, preload=True, verbose=False)
        assert reloaded_fif.info["sfreq"] == sfreq
        assert reloaded_fif.ch_names == ch_names
        assert reloaded_fif.get_data().shape == (n_channels, n_times)

        mne.export.export_raw(edf_path, raw, fmt="edf", overwrite=True, verbose=False)
        reloaded_edf = mne.io.read_raw_edf(edf_path, preload=True, verbose=False)
        assert reloaded_edf.info["sfreq"] == sfreq
        assert len(reloaded_edf.ch_names) == n_channels


def test_parquet_feature_roundtrip() -> None:
    df = pd.DataFrame(
        {
            "subject_id": ["sub-01", "sub-01", "sub-02", "sub-02"],
            "epoch_idx": [0, 1, 0, 1],
            "fp1_alpha_rel": [0.21, 0.24, 0.19, 0.22],
            "label": [0, 1, 0, 1],
        }
    )
    with tempfile.TemporaryDirectory() as tmp:
        pq_path = Path(tmp) / "features.parquet"
        pq.write_table(pa.Table.from_pandas(df), pq_path)
        read_df = pq.read_table(pq_path).to_pandas()
        assert len(read_df) == 4
        assert list(read_df.columns) == list(df.columns)


def test_pytorch_cpu_and_onnx_parity() -> None:
    torch.manual_seed(7)

    class TinyEEGNet(torch.nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.conv = torch.nn.Conv1d(8, 4, kernel_size=16, padding=8)
            self.pool = torch.nn.AdaptiveAvgPool1d(1)
            self.head = torch.nn.Linear(4, 2)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            x = torch.relu(self.conv(x))
            x = self.pool(x).squeeze(-1)
            return self.head(x)

    model = TinyEEGNet()
    x = torch.randn(2, 8, 512)
    y = torch.tensor([0, 1], dtype=torch.long)

    opt = torch.optim.SGD(model.parameters(), lr=0.05)
    loss = torch.nn.functional.cross_entropy(model(x), y)
    loss.backward()
    opt.step()

    model.eval()
    with torch.no_grad():
        py_out = model(x).numpy()

    with tempfile.TemporaryDirectory() as tmp:
        onnx_path = Path(tmp) / "tiny_eeg.onnx"
        torch.onnx.export(
            model,
            (x,),
            str(onnx_path),
            input_names=["eeg"],
            output_names=["logits"],
            dynamo=True,
            opset_version=18,
        )
        onnx.checker.check_model(str(onnx_path))
        sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
        ort_out = sess.run(["logits"], {"eeg": x.numpy()})[0]
        max_diff = float(np.max(np.abs(py_out - ort_out)))
        assert max_diff <= 1e-5, f"PyTorch/ORT parity diff too large: {max_diff}"


def test_sklearn_skl2onnx_parity() -> None:
    rng = np.random.default_rng(123)
    X = rng.normal(size=(20, 6)).astype(np.float32)
    y = np.array([0, 1] * 10)
    pipe = Pipeline([("scaler", StandardScaler()), ("clf", LogisticRegression(random_state=42))])
    pipe.fit(X, y)
    py_probs = pipe.predict_proba(X).astype(np.float32)

    onx = convert_sklearn(
        pipe,
        initial_types=[("features", FloatTensorType([None, 6]))],
        options={id(pipe): {"zipmap": False}},
    )
    sess = ort.InferenceSession(onx.SerializeToString(), providers=["CPUExecutionProvider"])
    ort_probs = sess.run(None, {"features": X})[1].astype(np.float32)
    max_diff = float(np.max(np.abs(py_probs - ort_probs)))
    assert max_diff <= 1e-5, f"skl2onnx/ORT parity diff too large: {max_diff}"


if __name__ == "__main__":
    vers = collect_versions()
    test_mne_roundtrip()
    test_parquet_feature_roundtrip()
    test_pytorch_cpu_and_onnx_parity()
    test_sklearn_skl2onnx_parity()
    print("GATE1_SMOKE_PASS")
    for k, v in vers.items():
        print(f"  {k}=={v}")
