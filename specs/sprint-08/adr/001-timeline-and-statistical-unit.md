# ADR · Review timelines alongside the pinned batch

An alignment approval adds a version to the existing research workspace journal. Each version pins the selected recording digest, workbook digest, source sheet and rows, typed column selections, label mapping, clock parameters, anchor diagnostics and review evidence. A later action captures its journal checkpoint. The source batch stays immutable.

Sample endpoints are half-open and recording-relative. Condition feature rows use retained Sprint 06 epochs fully contained in each approved interval. The exact waveform path intersects the requested interval with retained QC coverage, removes overlap with rejected candidates and deduplicates samples before correlation or FIF export. The two scopes are documented because sample overlap can affect the feature and waveform denominators differently.

Aggregate windows into a recording mean, then give each recording equal weight within participant and condition. Reuse the Sprint 05 statistical engine. Preserve same-recording channel coefficients as descriptive and label the precise scope in each export.
