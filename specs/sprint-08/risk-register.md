# Risks and controls

| Risk | Control |
| --- | --- |
| Archive and folder contain identical acquisitions | Namespaced source members, explicit alternative selection and content-digest duplicate rejection |
| Worksheet demography or participant notes leak | Workbook-only local preview and approval; exported IDs and condition labels aliased |
| Formula or macro execution | No workbook recalculation. Selected saved cache values are labeled; external links are disabled |
| False condition assignment or clock rounding | Explicit label dictionary, timing evidence, reproducible sample ceil boundaries, overlap and discontinuity rejection |
| Unsupported F marker meaning | Record MNE-observed source type and values; require evidence for an anchor and independent interpretation |
| Correlated samples inflate significance | Sample correlations are descriptive. Inferential comparisons use one participant summary per channel and condition |
| Interrupted processing publishes partial files | Same-volume atomic publication and independent replay snapshots; no reference to scratch files in results |
