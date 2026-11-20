# EDA and preprocessing fidelity

- **Feature**: `001-eda-preprocessing`
- **Date**: `2026-11-20`
- **Evidence**: Ruang A contains 32 readable EDF/BDF exports and one truncated EDF. The readable files have 32 channels at 200 Hz. Sixteen labels end in A1 or A2 and sixteen additional leads have no verified electrode positions. The files contain no identified EOG channel, annotations, or verified participant class labels.

## User stories and acceptance criteria

- **AC-01** Given Ruang A with distinct reference suffixes and no EOG, when Auto-Cleaning runs, then recorded derivations are preserved and the run explains why CAR and ocular ICA were skipped. Interpolation requires valid sensor positions. The before/after comparison shares a readable scale and time interval.
- **AC-02** Given a 50 Hz notch request, when processing runs, then any reported attenuation measures the notch alone. If notch measurement is unavailable, its value is shown as unavailable.
- **AC-03** Given rejected or annotated raw intervals, when epoching runs, then retained intervals match the source samples and the denominator includes candidate epochs. If every candidate fails, no usable cleaned result is published. With automatic QC off, annotations and finite-data safety still apply.
- **AC-04** Given the same cleaned epoch file, when viewing PSD and exporting features, then Welch configuration, effective band edges, integrated power and source metadata agree. Chart axes show physical units. Relative density and relative band power have distinct units.
- **AC-05** Given user-excluded channels, when computing correlation, then their coefficients are unavailable. The source and analysis scope are labeled so continuous recording statistics and whole-run extracted features are distinguishable.
- **AC-06** Given a completed run, when reopening the recording, then the saved preprocessing preview and run provenance are restored. Results from previous processing remain versioned. The Ruang A EEG source SHA-256 values remain unchanged.

## Scope

Preprocessing, Feature Explorer, and descriptive Statistics & EDA. No hypothesis tests or classifier evaluation on unlabeled Ruang A. The nominal 1–40 Hz preset is retained as a research preset and does not establish a universally valid band for all protocols.

## Success criteria

1. All 17 usable Ruang A recording codes process in a separate local workspace and produce verifiable artifacts or a named QC rejection.
2. Independent numeric checks reproduce epoch data, Welch spectrum, and band-power means within documented floating-point tolerances.
3. The Windows release exposes the actual run status and frequency coverage, including after reopening.

## Auto-Clean execution status

- Returning to Preprocessing for the same recording shows the active job and its progress. Start and cancellation requests keep a single job in flight until a terminal result arrives.
- The latest saved result reports retained epochs after reopening. An optional ICA skip appears as a stage result alongside successful preprocessing.
- Verify the lifecycle against a real run on `0000890.BDF` and test navigation, cancellation and retry with controlled IPC responses.

## Feature Explorer source integrity

- Require retained epochs from the active recording and preprocessing run before displaying spectral values or exporting features. The screen identifies the recording, run and epoch count. Show the measured frequency range.
- Parquet metadata records the run ID, source epoch FIF checksum and epoch count. Preserve older valid exports linked to the current run. After re-cleaning, hide outputs from any previous run until the current run is exported.
- Unmeasurable band ratios remain missing. Verify the UI and exported values against the actual retained epochs of `0000890.BDF`.
