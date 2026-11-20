# Verification checklist

## Ruang A numeric acceptance

| Criteria | Evidence |
| --- | --- |
| AC-01 | The 17 runs retained the recorded A1/A2 derivations. ICA skipped because the files contained no typed, usable EOG channel. The artifact records which transformations ran. |
| AC-02 | Independent before/after notch comparison reproduced all 17 saved values in the 48.5–51.5 Hz measurement band within 0.0051 dB. The notch-only range was −1.87 to −1.32 dB. |
| AC-03 | The runs retained 10,770 of 10,772 candidate epochs. Case 11 retained 679 of 681. The saved time intervals matched the FIF event sample offsets, and sampled epochs matched data independently filtered from the recorded waveform. Regression cases cover BAD annotations, nonzero first sample, manual QC disable, and all-candidates-rejected. |
| AC-04 | All five integrated band means matched independently calculated SciPy Welch and the corresponding Parquet column means for all 17 recordings (`rtol=atol=1e-10`). Cleaned coverage was 1–40 Hz. Delta covered 1–4 Hz and gamma covered 30–40 Hz. The 344,640 rows derive from 32 channels across 10,770 retained epochs. |
| AC-05 | Marked channels produced a null correlation row with `excluded_bad_channel`. The table uses the recorded time window and identifies exported feature summaries as a separate scope. |
| AC-06 | The independent check verified the SHA-256 values of all 33 raw exports and validated each saved epoch tensor against its FIF. New run results were reopened from local workspace artifacts. Previous Ruang A artifacts are in their original workspace. |

The [Ruang A summary CSV](../../data/qa-ruang-a-eda/ringkasan-eda.csv) is local and ignored by Git. The Windows release uses the workspace Python sidecar. The NSIS installer was outside this check. Classifier and inferential results for Ruang A remain unavailable because the cohort has no verified labels.

## Release checklist

- [x] RED regressions reproduced four failures in ICA application status, QC rejection, spectral agreement, and correlation exclusions.
- [x] GREEN checks passed 40 Python tests, 12 Rust tests, and 7 Vitest tests. Ruff and `git diff --check` passed.
- [x] FigCraft preprocessing and spectral frames reviewed and adjusted. Screenshots of both release screens were visually checked.
- [x] Offline Windows release build passed. WebView2 confirmed restored raw/processed envelopes, measured settings, 1–40 Hz PSD coverage, relative density, saved Time-Domain and Parquet views, and the recorded-window correlation exclusion.
- [x] All 17 Ruang A artifacts verified with MNE, NumPy, and SciPy. Ruang B remains reserved for manual testing.

## Feature Explorer on POST KONTROL

- [x] Windows release imported `0000890.BDF` and showed a preprocessing requirement before any PSD or feature export.
- [x] Two runs retained 634 epochs each. One excluded `F4-A2` and exported 19,654 rows across 31 channels. The following run included 32 channels and exported 20,288 rows. The UI showed the measured 1–40 Hz range and refreshed when the run changed.
- [x] The current run rejected the preceding run's FIF path. The prior export did not appear in the new run's time-domain tab. Reopening the app restored the current Parquet and verified its source checksum.
- [x] An independent MNE and SciPy check matched every exported mean, SD, RMS and band power, the displayed PSD, paired CSV/Parquet values, and source checksums. Alpha power averaged 22.786 µV² in the 31-channel run and 22.795 µV² in the 32-channel run.
- [x] Vitest passed 7 tests and the project Python suite passed 44 tests. The Windows release built successfully.
