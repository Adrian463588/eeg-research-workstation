# Sprint 08 · Reviewed EEG timeline

S8-001–006 discover EEG and spreadsheets from local sources, inspect the workbook's storage format, then require an exact selection of the recording and any participant key. Source folder names and source labels confer no experimental semantics.

S8-007–013, S8-029 parse explicit time units, reconcile actual marker observations with named anchors, and display proposed intervals and residuals. A researcher supplies evidence and approves a preview bound to the workbook, recording, timing options and current review state. Reject ambiguity, overlapping labels, unsupported clocks and out-of-range samples.

S8-014–025, S8-030 intersect half-open aligned intervals with existing QC coverage and aggregate eligible MNE features by participant and condition. Calculate within-recording Pearson/Spearman on synchronous samples. Reuse the existing inferential engine, background jobs and evidence pack. Export aliases, alignment details, checksums and audit data. Keep source files immutable.

S8-026–028 remain conditional on verified comparable features, supported model designs and a reviewed participant-safe dataset.
