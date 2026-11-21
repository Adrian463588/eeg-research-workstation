# Sprint 07 post-acquisition research workbench

Create a separate, versioned research workspace from published Sprint 06 output. Verify artifact checksums and preserve original files. Show cohort, channels, QC, epoch and metadata coverage. All condition records require explicit retrospective evidence and approval.

| Requirements | Acceptance |
| --- | --- |
| S7-001–010, S7-014 | Verify batch and audit cohort. Preview exact keys from CSV/TSV/XLSX. Read documented whole-recording or EEG-relative ranges. Persist append-only metadata and QC reviews. Show real retained-window features, missingness, waveform/PSD when available and selected versus independent participant counts. |
| S7-011–013 | Reuse the Sprint 05 engine for declared one-sample, Welch, paired, one-way and repeated designs. Use one value per participant per condition. Block missing labels/pairs and unsupported covariates. Compute descriptive Pearson and Spearman on matched participant summaries, with effective n. |
| S7-015–021 | Build real SVG/PNG, CSV/XLSX, HTML/PDF and deterministic Methods/Results. Publish only completed evidence folders. Pseudonymize subject IDs, omit raw paths, keep source and artifact hashes, and avoid external commands or network. |
| S7-022–027 | Keep event/montage/model-dependent analyses unavailable until verified. Support retrospective typed score evidence where provided. |
| S7-028 | Record human sign-off on an identified report version without overwriting original results or reviews. |

Authorized real fixture is `POST KONTROL.rar` only. Process a new isolated batch. Use isolated synthetic fixtures for labeled and temporal numerical tests.
