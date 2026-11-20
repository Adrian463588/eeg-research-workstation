# Repair plan

BMAD existing-codebase route uses the report and reproduced failures as the repair story. Acceptance criteria in [spec.md](spec.md) define the build and review. Spec Kit tracks specification, plan, tasks and convergence in this directory. Existing workspace constitution applies.

1. Pin red tests for misleading ICA status, annotation timing, all-rejected epochs, spectrum/export disagreement, and correlation exclusions.
2. Keep MNE as the owner of calibrated volts, filters and retained epoch events. Preserve acquisition-reference derivations when channel labels show mixed references or positions are unknown. Gate interpolation and ICA on real inputs. Measure notch immediately around the pass. Persist measured settings per run.
3. Share the Welch and band integration code between the viewer and exporter. Use explicit 2-second periodic Hann segments, 50% overlap, and one-sided density. Clip integration to nominal available coverage. Display density in µV²/Hz or %/Hz. Summarize band power in µV² or %. Preserve tensor axes and exclude bad EEG channels from spectral averages and feature rows.
4. Reuse existing IPC, screen panels, and layout. Restore new run summaries from the versioned artifact. Distinguish continuous Statistics & EDA from retained-epoch spectral features. Reprocess the supplied dataset in a separate local workspace. Verify source hashes, run the project suites, and smoke-test the release.

Research and decisions are in [research.md](research.md). Task traceability is in [tasks.md](tasks.md).
