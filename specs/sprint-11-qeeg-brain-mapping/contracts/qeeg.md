# QEEG contract, schema 1

| Tauri entry point | Request | Response |
|---|---|---|
| `qeeg_command` | `action=catalog` plus source | Eligible and unavailable records, verified condition names and timeline IDs |
| `qeeg_command` | `action=inspect`, source, recording ID, optional montage review | EEG channels, exclusions, head geometry, recorded passband and reference |
| `start_qeeg_job` | Source, selections, optional pair reviewer, settings, or a saved resume ID | Existing background job ID and persistent QEEG run ID |
| `qeeg_command` | `action=state`, run ID | Saved outcome, or null when interrupted before publication |
| `qeeg_command` | `action=preview`, run ID and item index | Verified preview PNG, named channel measures, exclusions and manifest digest |

The source is `single` plus a recording ID, or `batch`/`workspace` plus a local folder. Rust resolves a single recording against SQLite and its processing directory. Python resolves a completed batch against the published dataset and hashes. The optional condition takes the label and exact active Sprint 08 review ID. A pair has exactly two ordered selections for one participant, with distinct sessions or verified conditions.

Settings carry Hann Welch window length, overlap, FFT multiplier, five frequency intervals, denominator range, montage and reviewer, aliases, contour count and electrode labels. Effective resolution, denominator and QC exclusions are recorded per input. Runs publish items as `MAPPED`, `NUMERIC_ONLY` or `FAILED`. Input and settings fingerprints plus artifact checksums guard checkpoint reuse.

Under `data/qeeg/<run>/item-<index>`, `band_power.csv` and `band_power.parquet` use µV² for absolute values and percent for relative values. CSV blanks and Parquet nulls represent unavailable measurements. The manifest lists every plotted channel/value vector in rendering order, color limits, units, interpolation and each output hash. Figures are PNG at 300 DPI, SVG and PDF. Methods and QC are JSON. No time-series arrays use Tauri IPC.
