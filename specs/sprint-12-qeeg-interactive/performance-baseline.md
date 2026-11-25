# Performance & Measured Native Output Baseline — Sprint 12

Captured from actual packaged Windows WebView2 execution (`node scripts/verify-sprint12-native.mjs target\release\bundle\portable\EEG-Research-Workstation-v0.8.0-win64-offline\eeg-research-workstation.exe`, evidence folder `data\qa-sprint12\native-mtungI\native-proof.json`):

- **Execution Model & Cancellation**:
  - Continuous waveform pointer dragging updates only local React highlight state (`drag` range).
  - Analysis jobs are debounced (`140 ms` UI debounce), serialized behind active queue completion, and superseded requests invoke `cancelJob` on the Rust `JobManager` (`taskkill /T /F` process tree termination).
  - Superseded or canceled `runKey` values are never rendered into `Selected interval results`.
- **Measured Native Interval Computation (`6.000–10.000 s`, 16 reviewed 10–20 channels, 200 Hz synthetic fixture)**:
  - Verified interval: `[6, 10]` (`4.0 s`)
  - Measured `Fp1-A1` Alpha (`8–13 Hz`): `1.1375527831590595e-8` µV² (`< 0.01` µV² expected for 20 Hz segment)
  - Measured `Fp1-A1` Beta (`13–30 Hz`): `50.00972589244731` µV² (within `0.1` µV² of exact `50.0` µV² analytic RMS power for `sqrt(100)` µV amplitude sinusoid)
  - Persisted artifacts in `item-0/`:
    - `band_power.csv`: `12,503` bytes
    - `band_power.parquet`: `10,127` bytes
    - `psd.parquet`: `29,825` bytes
    - `figure_manifest.json`: `36,504` bytes
    - `methods.json`: `24,798` bytes
    - `preview.png`: `203,628` bytes
    - `scalp.png`: `1,070,566` bytes
    - `scalp.svg`: `399,000` bytes
    - `scalp.pdf`: `190,851` bytes
- **Measured Brain Movie (`0.000–10.000 s`, `2 s` window, `2 s` step, Alpha band)**:
  - Generated discrete measured frames: `5` frames (`2 s` intervals, hard upper bound `<= 24` frames enforced).
  - Playback advances frame index sequentially under fixed movie limits without recomputing spectral estimates per tick.
- **Playwright Full Test Duration (`5` E2E specs, `19` tests across 5 desktop viewports/scales)**: `48.5 s` total.
