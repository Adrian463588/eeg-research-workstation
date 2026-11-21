# Acceptance checks

Run a real root inventory, and independently run the archive inventory. Confirm the number of discovered EEG and Excel groups. Inspect the requested workbook example and compare sample counts with the selected recording. Use a known recording with nine independently specified intervals to check feature inclusion, samples, timestamps, repeated phases, manifests, and checksums. Verify invalid bounds, conflicting sample rates, unapproved timing, duplicate identity and output retry.

| Requirement | Production route | Verification |
| --- | --- | --- |
| EXP-01 | Batch EEG → source inventory and `experiment_overview` | Real folder and archive inventory; native measured overview |
| EXP-02 | Batch source review → stored cohort and recording manifests | One group and visit per participant record; known pair and duplicate-visit rejection |
| EXP-03 | Timeline → EEG32 sample profile and reviewed mapping | Real interval bounds conflict; exact 9-row synthetic grid |
| EXP-04 | Workbench Overview → `experiment_export` | QC-only continuous export; all synthetic segment rows and hash validation |
| EXP-05 | Workbench Metadata and Statistics → clinical score journal and reviewed comparison | Stored finite score; participant change test matches SciPy |
| EXP-06 | Workbench → reviewed phase dataset → Models → ONNX; apply external bundle | LOSO audit, label ledger checks, external prediction and abstention |
