# Waveform Single-Trace Rendering Specification (`003-waveform-single-trace`)

- **Baseline Codebase**: `4221d44` (`20-Nov-26 11:34 PM` verified `001-eda-preprocessing` + `002-clean-eeg-export` build)
- **Methodology**: Spec Kit + BMAD (`Existing Codebase Repair` route)
- **Affected Views**: `02 Overview`, `03 Signal Explorer`, `04 Preprocessing` (`SignalWaveformSvg` in [`WorkstationPrimitives.tsx`](../../apps/desktop/src/components/WorkstationPrimitives.tsx))

## Problem Statement

In commit `4221d44` (`target/feature-source-verified`, 11:34 PM build), `traceEnvelopePath` drew each decimated bucket array as a closed SVG polygon (`M upper ... L lower ... Z`) stroked along the outer perimeter (`strokeWidth=1.6`, `fillOpacity=0.12`). Because `upper` (`max_uv`) and `lower` (`min_uv`) trace two separated contours, SVG stroked both top and bottom borders around a dim interior, producing hollow "double lines" on recorded and cleaned EEG traces.

## Acceptance Criteria

- **AC-W01 (Zero Double Borders)**: Every `<path>` emitted by `SignalWaveformSvg` uses `fill="none"` with an open path string (never closed with `Z`), preventing separate top/bottom perimeter outlines.
- **AC-W02 (Extrema & Frequency Fidelity)**: Every decimated `(min_uv[i], max_uv[i])` bucket plots both min and max bounds vertically at bucket column `x_i` (`yHi <-> yLo` alternating excursion, collapsing to one point when `|yLo - yHi| < 0.25 px`), retaining high-frequency bursts and 50 Hz amplitude without midpoint flattening or even/odd sample loss.
- **AC-W03 (Before-vs-After Legibility)**: `mode="raw-vs-clean"` renders dashed `#80848E` (`strokeOpacity=0.45`, `strokeWidth=1.15`) behind solid signal trace (`strokeWidth=1.3`) cleanly as two distinct single strokes rather than four borders.
- **AC-W04 (Release Build Sync & Live Runtime)**: All features from the 11:34 PM `4221d44` build (`001-eda-preprocessing`, `002-clean-eeg-export`, `Statistics & EDA`) remain intact; canonical `target/release/eeg-research-workstation.exe` and `target/feature-source-verified/release/eeg-research-workstation.exe` are rebuilt from verified `HEAD`, launched cleanly without WebView2 resource lock conflicts, and verified responsive (`Responding=True`).
