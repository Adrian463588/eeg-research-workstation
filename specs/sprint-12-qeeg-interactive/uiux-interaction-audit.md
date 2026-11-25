# Explorer design

Reuse desktop tokens. The focal interaction is selecting a span directly on actual EEG, with editable time boundaries for keyboard use. Show compact channel QC/filtering and a waveform overview. Present results for the current request only. Render loading, missing artifact, montage review, unsupported overlay and success states. Keep publication figures on a white background.

## Scalp map figure review

Give each band a full-width scalp outline with a centered, horizontal numeric color scale below it. Keep units beside the metric and keep the nose, ears and measured electrode markers visible. Use linear MNE interpolation and identify values near the head edge as extrapolated. Suppress dense contours for nearly uniform sensor values. The design canvas documents layout and terminology. Scientific pixels come from the worker and are checked against the exported values.
