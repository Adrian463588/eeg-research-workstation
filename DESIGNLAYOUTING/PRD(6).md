# PRD — Offline EEG Research Workstation

Version 0.1 · 18 November 2026 · Status: **Draft for clinical/research stakeholder validation**  
Product owner: Adrian Syah Abidin · Platform: Windows 11 x64 · Methodology: Spec Kit-style, design-first.

## 1. Product summary

A local-first desktop EEG research workstation for psychologists, psychophysiology researchers and trained technical staff to **import recordings, review and visualize each channel's time series, perform auditable preprocessing, extract per-channel/per-window features, annotate and export datasets**, and optionally evaluate stress-related machine learning models. This is **research/analysis software, not a certified diagnostic medical device**. Actual clinical deployment requires separate professional, regulatory and validation assessment.

User-reported setup: wired EEG electrode cap with individually gelled contacts such as Fp1/Fp2/F3/F4; hardware manufacturer, acquisition software and exported format **unknown**. Never assume electrode count, units, montage, sampling rate or availability of vendor API.

## 2. Non-negotiables and delivery order

1. **FigCraft-first:** use **ArtCraft FigCraft CLI/MCP**, create reviewed `.figcraft` frames, tokens, components and PNG proof *before* implementation. See `design.md`. Figma/Code Connect CLI is **not** the requested design tool.
2. **Bootstrap:** read `AGENTS.md`; inspect dependencies, clone 15 GitHub references into `reference/` with licensing audit. No unreviewed reference code execution.
3. **Specification:** freeze measurable acceptance requirements and interfaces, then implementation in vertical slices; no speculative features before evidence.
4. **Offline-only:** no patient data leaving workstation, no cloud auth/telemetry or web backend. Installer bundles required runtime assets; test without network.
5. **Data integrity:** original imports immutable, provenance and parameters retained, transformed copies reproducible.

## 3. Primary personas and jobs

| Persona | Job-to-be-done | Success signal |
| --- | --- | --- |
| Psychologist/researcher | Review a multi-electrode recording, identify noisy segments and annotate experiment phases | Can inspect full signals with time and channel context |
| EEG research assistant | Convert exported files into consistent channel-aware data | Validation catches wrong units, mapping and sample rate |
| Bioengineer | Run processing and extract features for ML | Reproducible reports, window-level feature export |
| ML researcher | Create subject-disjoint datasets and compare methods | Provenance, leakage checks, valid evaluation |
| IT administrator | Install and operate without internet | Offline installer, backup/restore and audit logs |

## 4. Scope and priorities

P0 (MVP): import, schema mapping, metadata/QC, multichannel EEG viewer, event annotations, filtering/re-reference/windowing, time-domain features, exports, local history, FigCraft-approved design, offline installer.

P1: ICA/interpolation subject to channel/montage requirements; spectral/time-frequency/connectivity features; dataset labeling; group-based ML, EEGNet, ONNX export/parity; report templates.

P2: direct hardware streaming through vendor SDK/BrainFlow/LSL; model explainability, batch processing, comparison against external reference protocols.

Out of scope initially: clinical diagnosis, automated neurological disease identification, medical recommendations, live treatment, remote/cloud synchronization, EHR connectivity, multi-site collaboration, unvalidated 'stress scores', and arbitrary unsupported proprietary binary formats.

## 5. Functional requirements

| ID | Priority | Requirement | Acceptance criterion |
| --- | --- | --- | --- |
| FR-001 | P0 | Universal **import entry point** with pluggable adapters | File sniffing (signature + extension), compatibility report, unsupported format handled gracefully |
| FR-002 | P0 | Supported structured inputs | EDF/EDF+, BDF, BrainVision triplet, EEGLAB set/fdt, FIF; CSV/TSV/XLSX via guided column/time/unit mapping; extension is never sole validation |
| FR-003 | P0 | Unknown vendor format strategy | Preserve original file; clearly report unsupported; offer documented export-to-standard path or future vendor adapter, never claim universal decoding |
| FR-004 | P0 | Channel metadata | Channel names, types, sampling rates, unit conversions, physical/digital ranges, reference/montage, timestamps and missing values shown or flagged |
| FR-005 | P0 | EEG viewer | Aligned time-series traces, scroll/pan/zoom, adjustable amplitude, channel controls, event lines and display units; no values fabricated |
| FR-006 | P0 | Quality inspection | Detect flatline, clipping, missing samples, unusual amplitude and inconsistent timestamps; mark findings as alerts, not automatic clinical interpretations |
| FR-007 | P0 | Immutable and auditable preprocessing | Ordered pipeline supports configurable band-pass, optional line-noise notch, re-reference, annotations and epoching; before/after preview and parameter log |
| FR-008 | P0 | Time-domain features per channel/window | Mean, variance, SD, RMS, peak-to-peak, min/max, line length, zero-crossing rate with definition, Hjorth activity/mobility/complexity; configurable windows/overlap |
| FR-009 | P0 | Provenance/export | Export feature table CSV/Parquet with subject/session/channel/window indices, sample rate, time, units, pipeline/version/checksum; data export error handling |
| FR-010 | P0 | Offline storage | SQLite metadata + immutable source files + derived FIF/Parquet, pseudonymization, workspace backup/restore and configurable retention |
| FR-011 | P1 | Advanced EEG features | PSD absolute/relative delta/theta/alpha/beta/gamma (subject to Nyquist), STFT/wavelets, spectral entropy, asymmetry and optional coherence |
| FR-012 | P1 | Artifact review | ICA/EOG component decisions documented and reversible; warn if montage/number of channels inadequate |
| FR-013 | P1 | Labels and dataset export | Session/event annotations, source of stress labels, subject-disjoint split manifest, explicit unknown/unlabeled state |
| FR-014 | P1 | Model training | Reproducible SVM/RF baseline and EEGNet/1D CNN experiments, grouped CV/LOSO as appropriate, balanced accuracy/F1/confusion matrix |
| FR-015 | P1 | ONNX models | Export model and inference contract (channel order, units, normalization, window length), compare native/ONNX predictions within documented tolerance |
| FR-016 | P1 | Results presentation | Distinguish predicted class, probability, confidence calibration and unusable/abstain; prominent research-only label |
| FR-017 | P2 | Live device adapter | Driver/SDK-based acquisition only when hardware/protocol established, timestamp integrity tests and disconnect recovery |

### Import matrix — no promises beyond actual parsers

| Source | Plan | Validation caveat |
| --- | --- | --- |
| EDF/EDF+, BDF | MNE readers | Verify channel calibration, annotations, extra signals |
| BrainVision `.vhdr` + `.eeg` + `.vmrk` | MNE reader | Require complete referenced file set |
| EEGLAB `.set` + optional `.fdt` | MNE reader | Verify epochs vs continuous data and file references |
| FIF | MNE native | Version and channel metadata checks |
| CSV/TSV | Mapping wizard | Need time/sfreq, signal columns, units, missing data policy |
| Excel `.xlsx` | Pandas/OpenPyXL parsing + mapping | Intended for exported time-series tables; Excel is not itself an EEG standard |
| XDF/LSL, GDF, vendor binaries | Specialized adapter after validation | Not automatically supported by all MNE readers; explicitly defer or implement per format |

## 6. Scientific contracts

- Canonical raw form `SignalRecording(channels × samples, sampling_rate, units, timestamps, events, metadata)`; channel order stable; SI volts internally, µV display after verified conversion.
- Windows are `[epochs, channels, samples]`; extracted features `[epochs, channels, feature_names]`. CSV export is tidy with `subject_id`, `session_id`, `epoch_id`, `start_s`, `end_s`, `channel`, `feature`, `value`, `unit`, `pipeline_hash`.
- RMS EEG amplitude: `sqrt(mean(x^2))` over a channel/window; window definition and reference matter. **SDNN is an inter-beat interval / HRV metric, not a standard standalone EEG-channel feature.** User-mentioned `DSDNN` and `RMSD` require an exact paper/formula before activation; do not invent definitions. If ECG-derived NN intervals exist, add a **separate HRV module** with SDNN/RMSSD and its own validation.
- Feature handling: numerical stability for zero variance, NaNs, short windows and data gaps; warn when high-frequency bands exceed Nyquist limit; tag rejected windows and artifact thresholds.
- Stress classifications must use labels derived from a validated protocol/annotation source; resting/task/recovery phase is an experimental condition, not by itself a clinical diagnosis.
- Train/validation/test split by participant, ensuring overlapping epochs and same participant never cross split. Report group sizes, class balance, confidence intervals where feasible.

## 7. Main UX flows

**Import-first:** Open app → Import → detect format → map/validate EEG channels, units, time and rate → preserve original → show QC summary → open waveform dashboard.

**Processing:** Select channels/events → choose pipeline → preview before/after → run local worker → inspect QC → create epoch windows → compute per-channel features → export/report.

**Research AI (later):** Label review → subject split → baseline + DL training → validation metrics → ONNX export + parity → local research inference (or abstention).

## 8. Non-functional requirements and measurable targets

| ID | Requirement | Validation |
| --- | --- | --- |
| NFR-001 | Offline Windows 11 x64, no mandatory server | Disable network; import, inspect, process, export and infer locally |
| NFR-002 | Data privacy | File access only approved local paths; no telemetry/automatic uploads; logs omit direct identifiers |
| NFR-003 | Responsiveness | UI remains interactive during background filtering/training; cancel supported |
| NFR-004 | Performance | On reference 8–32ch, 256Hz, 60min synthetic recording, target first usable overview under 10s with progressive loading (benchmark, not promise) |
| NFR-005 | Reproducibility | Identical inputs/config/versions yield matching feature outputs within tolerance; snapshot provenance |
| NFR-006 | Reliability | Corrupt/missing vendor file never crashes app; original data never overwritten |
| NFR-007 | Accessibility | Keyboard navigation, zoom/scaling, contrast, explicit units and non-color-only statuses |
| NFR-008 | Installer | Signed build when distribution begins, dependency bundled/version-pinned; clean VM installer smoke test |

## 9. Dependencies, risks, release gates

Unresolved: EEG vendor/model, native acquisition program, raw format, electrode montage, expected sample rates, clinical research protocol, patient consent framework and data retention requirements. These are **discovery blockers for device integration and claims**, not blockers for a synthetic-data reader MVP.

Regulatory/ethical gate: use for clinical diagnosis is prohibited until intended use, applicable medical-device regulation, risk management, quality management, clinical evidence and institutional ethics have been assessed by qualified specialists. Research prototypes cannot infer disorders from arbitrary EEG without validated models.

| Gate | Evidence |
| --- | --- |
| G0 — Discovery | Two reference files, actual device details if available, repository/tool audit |
| G1 — FigCraft Design | Native editable `.figcraft`, full screen/state exports, stakeholder review and approval |
| G2 — MVP | Tests for format adapters, time-series QC, preprocessing, feature correctness and offline packaging |
| G3 — Research AI | Subject-independent evaluation, provenance and ONNX parity evidence |
| G4 — Clinical consideration | Ethics, clinical validation and regulatory assessment outside MVP |

## 10. Final checklist

- [ ] FigCraft CLI/MCP installed/validated on Windows and screens designed before coding.
- [ ] User approved dark black/red clinical UI, dashboards and importer flow.
- [ ] All format claims demonstrated with fixture files and error-path tests.
- [ ] Time-series features validated against independently computed reference values.
- [ ] Original EEG immutable and identifiable data protected.
- [ ] Subject-level split and leakage prevention tested before ML performance reporting.
- [ ] ONNX inference reproduces native model predictions within recorded tolerance.
- [ ] Offline clean-machine Windows installation and no-network workflows passed.
- [ ] No clinical diagnosis or unvalidated disorder inference presented.
