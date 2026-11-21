# Acceptance scenarios

| Gate | Independent observations |
| --- | --- |
| FS-A | EDF and BDF probes/readback. Changing scrubber data, exact imported hashes, MNE epochs, feature parity and derivative contents. |
| FS-B | Multiple selected files, extracted tree and native archives. Expected inventories, duplicates and failed-input containment. |
| FS-C | Actual workbook and EEG marker presence, exact candidates, clock evidence, reviewed synthetic segment bounds and gating. |
| FS-D | NumPy/SciPy/statsmodels parity, invalid/constant signals, confidence intervals, correction and correct effective n. |
| FS-E | Real unlabeled status, feature/tensor identity and safety, independently audited splits, three trained synthetic models, ONNX numerical parity and abstention. |
| FS-F | Native cancel/restart and validation errors, atomic output, source immutability and Git dependency/privacy audit. |
| FS-R | Produce portable/installer output hashes, test isolated startup, inspect clean-system availability and document blocked gates. |

On Windows, select matching EDF and BDF exports from the authorized fixture. Set `EEG_TEST_EDF` and `EEG_TEST_BDF` to those two files and run the full scientific suite. The tests keep their historical fixture fallback for earlier workspaces.

```powershell
.\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -q
cargo test --workspace --offline --locked
npm --prefix apps/desktop run typecheck
npm --prefix apps/desktop test -- --testTimeout=15000
```

The native acceptance harnesses and evidence remain in ignored local data folders. Verify archive and export digests locally before reusing them. Use the released UI for native tests and keep the Windows host, installed WebView2 and network-isolation conditions in the evidence.
