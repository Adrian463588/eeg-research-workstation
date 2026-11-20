# POST KONTROL analysis-ready EEG export

**AC-01** Given the local `POST KONTROL/POST KONTROL` folder, probing discovers all native EDF/BDF candidates recursively. Selecting a file imports its real samples; switching the saved selection updates metadata and raw waveform together.

**AC-02** Overview shows the selected recording name and measured metadata. Signal Explorer labels its default waveform as recorded and updates the measured min–max envelope and RMS after a timeline seek.

**AC-03** Preprocessing and features derive from the selected recording and its retained epochs. Verify the outputs against MNE, NumPy and SciPy, and compare source hashes before and after processing.

**AC-04** After a successful QC-enabled run, Save Clean EEG Package opens the native save dialog. The local ZIP contains MNE epoch FIF, NumPy tensor in microvolts, and a manifest with source checksum, run, sample intervals, channel order, units, effective settings, and residual limitations. Exclude flagged channels and non-EEG signal types in the exported data while preserving the original run.

**AC-05** Canceling the dialog creates nothing. Failed or disabled QC, stale run selection, or missing artifacts cannot produce a package labeled QC-retained. A save failure preserves original recordings and existing destinations.

## Plan

1. Inventory native inputs and select one usable export per recording code for local QA.
2. Exercise the worker and native IPC with real files. Fix cross-recording presentation provenance and add the save workflow.
3. Verify ZIP contents numerically, including channel selection and source integrity. Check saved-run reuse and the Windows UI.

Visible wording describes QC-retained epochs. Filtering and QC reduce identifiable artifacts. Remaining noise and the absence of an independently verified artifact-free reference prevent claiming complete removal.
