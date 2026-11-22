# Implementation plan

Use the installed Spec Kit structure and project constitution. Reuse the Tauri Rust job manager and Python sidecar stream. Resolve single recordings through the SQLite processing run. Use the Sprint 07 manifest and checksum checks for batch sources and Sprint 08 active timeline review for condition segments.

MNE reads cleaned FIF without whole-recording preload and estimates density from bounded blocks of complete Hann Welch windows. Frequency integration reuses the shared spectral interval helper. Default definitions are delta 1–4, theta 4–8, alpha 8–13, beta 13–30 and gamma 30–45 Hz. Offer reviewed overrides. Require whole-band coverage and expose the actual denominator after passband clipping. Union retained spans and exclude their intersections with rejected spans and BAD annotations. Use saved retained epochs for older single runs and document the limits of available QC.

Render with MNE topomap on white using head orientation, measured sensor markers and a perceptually ordered color scale. Use a separate signed scale for differences. Save artifacts atomically per analysis and keep incomplete attempts separate. The black/red UI uses a setup column and white figure stage, with a text or table fallback for every figure. Use the shared tokens and place the editable FigCraft design in a separate file.
