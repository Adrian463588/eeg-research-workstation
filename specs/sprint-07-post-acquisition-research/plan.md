# Implementation plan

Reuse Sprint 06 native readers and artifact manifests, Sprint 05 statistics, the existing Tauri job scheduler and report dependencies. Add a small SQLite review journal per workspace, scientific analysis and evidence writers in the existing worker, and a persistent Workbench with seven tabs. Bundle from the current local branch. No remote publication is in scope.

Verify at ingestion and immediately before use. Freeze a reviewed cohort and analysis settings in each result. Copy only pseudonymous analysis evidence into a separate local share package. Publish the result directory atomically on the same volume. No main database migration is required. Rollback is an application downgrade and retaining separate workspace files.

## References consulted

- [MNE retained selection and drop logs](https://mne.tools/stable/generated/mne.Epochs.html)
- [SciPy paired samples and CI](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.ttest_rel.html)
- [statsmodels balanced repeated-measures design](https://www.statsmodels.org/stable/generated/statsmodels.stats.anova.AnovaRM.html)
- [Matplotlib figure formats and DPI](https://matplotlib.org/stable/api/_as_gen/matplotlib.pyplot.savefig.html)
