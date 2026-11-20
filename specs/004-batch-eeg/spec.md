# Sprint 06 batch EEG

## Acceptance criteria

- Review a folder, ZIP, RAR, or selected native recordings before any processing. Exclude nested archives and unsafe members. Display participant mappings and require explicit selection of an EDF/BDF alternative per ambiguous acquisition.
- Process one recording at a time in the existing background job runner. Reuse native import, MNE cleaning and feature extraction. Each participant/session has versioned QC reports, cleaned continuous FIF, retained FIF/NumPy epochs, timings and feature rows. Interruptions preserve completed checkpoints.
- Aggregate approved participant outputs without inferring labels or silently intersecting channels. Produce per-participant and cohort descriptive EDA plus all-channel correlation coefficients with effective sample counts. Independent test units are participants. Cross-participant waveform comparison requires explicitly verified alignment. Condition tests require a supplied participant mapping and declared design.
- Build and publish a Windows release only after tests and real-file checks. Keep EEG and private provenance under ignored local output paths.

## Plan and stories

| Story | Delivery | Verification |
| --- | --- | --- |
| S6-01 | Safe import and review | Compare folder/ZIP discovery and inspect the available real RAR. |
| S6-02 | Background cleaning, durable checkpoint and resume | Open generated FIF, check checksums and retry a partial batch. |
| S6-03 | Cohort aggregation and research statistics | Check epoch lineage, sample SD, channel coverage, participant-based statistics and blocked designs. |
| S6-04 | Desktop workflow and versioned delivery | Run the native flow, package, push and inspect downloadable GitHub assets. |

The batch manifest and SQLite checkpoints live in the chosen destination. Rust reuses the existing cancellable sidecar scheduler. Python uses standard ZIP handling and a pinned RAR metadata parser. RAR decompression uses an existing local extractor. The desktop uses the shared input, panel and progress components.

## Primary references

- Workflow [GitHub Spec Kit](https://github.com/github/spec-kit) and [BMAD Method](https://github.com/bmad-code-org/BMAD-METHOD).
- Archive member metadata, CRC and extraction boundary [Python ZIP](https://docs.python.org/3.12/library/zipfile.html) and [RarFile API](https://rarfile.readthedocs.io/api.html).
- Retained samples, drop logs and epoch provenance [MNE Epochs](https://mne.tools/stable/generated/mne.Epochs.html).
- Paired observations and ANOVA assumptions [SciPy Pearson](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.pearsonr.html) and [SciPy ANOVA](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.f_oneway.html).
