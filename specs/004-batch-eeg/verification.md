# Sprint 06 verification

## Real Windows worker runs

The QA reviewed BDF when a BDF alternative was present and selected the only source otherwise. No condition or participant alignment was inferred. The research preset used 2 s epochs, 50% overlap, a 1–40 Hz band pass, and amplitude QC. The four batches were independent. The RAR fixture may repeat an acquisition already in a folder/archive batch and must not be added to a subject total.

| Source type | Processed / selected | Epochs retained | Channel × epoch features | Elapsed worker time |
| --- | ---: | ---: | ---: | ---: |
| Control ZIP | 30 / 30 | 19,615 | 627,680 | 383.69 s |
| Room A folder | 17 / 17 | 10,320 | 330,240 | 207.49 s |
| Room B folder | 16 / 16 | 10,298 | 329,536 | 253.94 s |
| Single-record RAR | 1 / 1 | 637 | 20,384 | 17.72 s |

Workers were started in two separate QA processes. Each batch ran one recording at a time. Peak observed worker working set was 845,455,360 bytes. This measures the worker process, excluding any separate archive extractor. Timings include local disk writes, genuine feature extraction and aggregation and are not throughput targets.

## Checks

- **PASS** Source inventories, approved alternative selection and raw SHA-256. The control ZIP contained 85 file entries and 30 selected acquisitions. The nested archive and vendor companions were inventoried without automatic decoding.
- **PASS** MNE read-back of continuous and retained FIF, retained epoch counts and original container member SHA-256. First-epoch mean and RMS were independently recalculated for every recording. Participant artifact digests, cohort Parquet rows and epoch-index row counts matched.
- **PASS** Native Windows RAR scan and review, cancellation, resume and recording reuse through Tauri. Python regression also exercises aggregate reuse, unsafe member rejection, verified cross-participant waveform alignment and the specified-reference mean test.
- **PASS** Local Windows release build and NSIS/portable packaging. Local suites passed 52 Python, 12 Rust and 8 frontend tests. Production source and packaging exclude EEG inputs and outputs.
- **BLOCKED on study metadata** Uji beda/ANOVA, synchronized cross-participant waveform correlation and supervised training for these real cohorts. The application computed cohort descriptive statistics and Pearson/Spearman on participant-level feature means. Unverified conditions and sample offsets were left empty.
- **NOT RUN** Forced hard termination between two completed participants, physical disk exhaustion, and Windows installer execution on a fresh disconnected machine. The first setup may require the locked Python dependencies. BrainVision, EEGLAB and mapped tabular batch adapters are outside the verified EDF/BDF/FIF batch path. The existing single-record import remains available.

The source files and output artifacts stay local under ignored paths. No raw EEG, participant IDs, or private fixture manifests are stored in Git.
