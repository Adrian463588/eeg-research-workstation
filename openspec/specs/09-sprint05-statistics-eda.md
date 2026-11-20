# OpenSpec 09 — Sprint 05 EEG32 Integration, Correlation & Statistical EDA

- **Specification**: [specs/sprint05/spec.md](../../specs/sprint05/spec.md)
- **Fixture Audit**: Local-only `docs/sprint05/a1-eeg32-audit.md` (gitignored per raw EEG metadata privacy)
- **Scope**: Extends the offline Tauri + Rust + Python workstation with 1–N/32-channel EDF/BDF normalization, channel/feature/condition descriptive EDA, full Pearson/Spearman channel correlation (`32×32` = `496` unique pairs with zero-variance & non-causality guardrails), hypothesis testing (`one_sample_t`, `welch_t`, `paired_t`, `mann_whitney`, `wilcoxon`, `one_way_anova`, `welch_anova`, `rm_anova`, `mixed_lm`) with strict subject-level aggregation & multiplicity adjustments (`fdr_bh`, `holm`, `bonferroni`), SQLite `002_statistics_eda.sql` provenance tables, CSV/XLSX/PDF/HTML reports, and the `10 Statistics & EDA` screen designed first in FigCraft.
