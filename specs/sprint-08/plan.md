# Plan

Extend the Workbench with a Timeline tab. Reuse Batch EEG for canonical import and QC. Reuse the workspace-local append-only journal for verified timeline snapshots. Link approved intervals to the existing condition-filtered feature pipeline. Use the same background workers, publication path and privacy controls.

For clock times require an explicit date, timezone or UTC offset, recording clock documentation, and a rollover policy. A matched recorded marker proves an observed time, not its research meaning. An affine drift fit requires at least three distinct ordered anchors and checks residuals against a declared tolerance. Retain invalid rows without editing source data.

Source mechanics are documented by [MNE annotations](https://mne.tools/stable/auto_tutorials/raw/30_annotate_raw.html), [MNE trigger extraction](https://mne.tools/stable/generated/mne.find_events.html) and [openpyxl date systems and duration formats](https://openpyxl.readthedocs.io/en/stable/datetime.html).
