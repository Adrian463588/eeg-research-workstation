# OpenSpec 10 — Single-Stroke EEG Waveform Rendering

- **Specification**: [`specs/003-waveform-single-trace/spec.md`](../../specs/003-waveform-single-trace/spec.md)
- **Plan & Verification**: [`plan.md`](../../specs/003-waveform-single-trace/plan.md) · [`tests.md`](../../specs/003-waveform-single-trace/tests.md)
- **Summary**: Fixes the `M upper ... L lower ... Z` hollow double-line stroke introduced in `4221d44` by rendering decimated `(min_uv, max_uv)` buckets via a continuous single open interleaved path (`fill="none"`) across `02 Overview`, `03 Signal Explorer`, and `04 Preprocessing`, preserving full extrema amplitude while syncing release desktop builds.
