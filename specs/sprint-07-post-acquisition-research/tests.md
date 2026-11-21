# Acceptance scenarios

| ID | Scenario and expected evidence |
| --- | --- |
| T7-001 | Open the authorized archive's verified batch. Reconcile source members, logical acquisitions, alternates and successful recordings. |
| T7-002 | Open the batch without study metadata. Confirm that its name contributes no condition and yields no group p-value. |
| T7-003 | Preview and approve exact CSV, TSV and XLSX joins. Confirm that unapproved mappings have no effect. |
| T7-004 | Reject overlapping ranges. Require complete paired coverage by default and disclose explicit complete-case selection. |
| T7-005 | Add QC exclusion and inclusion decisions. Read both in order, verify portable review aliases and preserve source hashes. |
| T7-006 | Independently recompute RMS and integrated alpha PSD from a published synthetic clean epoch. |
| T7-007 | Reconcile 496 unique pairs for 32 channels. Keep constant-channel coefficients undefined. |
| T7-008 | Confirm that overlapping windows contribute to one participant summary per channel and condition. |
| T7-009 | Compare paired t, n, CI and effect size with SciPy on the same participant summaries and contrast order. |
| T7-010 | Compare balanced repeated ANOVA with statsmodels and test incomplete repeated conditions. |
| T7-011 | Verify explicit non-estimability and absent p-value when prerequisites are missing. |
| T7-012 | Compare the corrected channel family with statsmodels' Benjamini–Hochberg results. |
| T7-013 | Keep ERP unavailable without authenticated events and a usable epoch time base. |
| T7-014 | Keep topography unavailable without verified sensor positions. |
| T7-015 | Render real SVG, PNG and study tables. Validate the figure source checksums and source-value parity. |
| T7-016 | Inspect and search the PDF. Missing study fields must require review. |
| T7-017 | Scan the portable export for private identifiers, free text and raw files. Reject damaged artifacts. |
| T7-018 | Start, cancel and retry analysis in native Windows. Verify zero published runs from the canceled job. |
| T7-019 | Replay the saved plan and review checkpoint. Compare numeric evidence checksums and software versions. |
| T7-020 | Run the native workflow with host network disconnected. Record process-isolation checks separately. |
| T7-021 | Interrupt a worker during an artifact write. Reopen and retry without exposing the partial folder. |
| T7-022 | If FigCraft is unavailable, explicitly record the missing native design gate. |
