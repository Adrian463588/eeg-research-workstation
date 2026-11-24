# PRD — Sprint 14: Batch QEEG Brain Mapping & Bulk Research Export

## 1. Executive Summary
- **Product:** EEG Research Workstation (Offline Windows Desktop Application)
- **Scope:** Sprint 14 — Batch QEEG Brain Mapping, Cohort Results Explorer, and Bulk Research Deliverables Export
- **Root Repository:** `D:\SEMESTER13\EEGPROJECT`
- **Architecture:** Local-first, Tauri v2 + Rust orchestration, React + TypeScript + Tailwind CSS UI, isolated Python scientific sidecar (MNE / NumPy / SciPy / Matplotlib).

---

## 2. Problem Statement & Research Need
Researchers collecting EEG datasets across multiple participants (e.g. 10–64 recordings per cohort study such as `POST EKSPERIMEN_RUANG A`, `POST EKSPERIMEN_RUANG B`, `POST KONTROL`, `TM EEG`) previously had to:
1. Open and preprocess recordings individually or run batch preprocessing.
2. Manually navigate to QEEG Brain Mapping and re-configure montage review, channels, presets, and power metrics for each participant separately.
3. Export topomaps and power tables file-by-file without standardized study folder structures, cohort grand averages, or combined multi-page reports.

Sprint 14 eliminates this friction by integrating batch processing with QEEG brain mapping end-to-end: one scan, one configuration, one batch execution, and one-click bulk export of the complete research package.

---

## 3. Supported Entry Points
- **Entry A (Single Recording):** `Single Import -> Preprocessing -> QC -> QEEG Brain Mapping -> Single Export` (100% backward compatible, preserves existing numerical parity and interactive inspection).
- **Entry B (New Batch):** `Batch EEG -> Scan -> Review Participants -> Step 4 Configure (Enable QEEG) -> Preprocessing -> QC -> Batch QEEG -> Bulk Export`.
- **Entry C (Completed Batch / Research Workspace):** `QEEG Brain Mapping -> Open Completed Batch -> Select Participants -> Configure QEEG -> Generate -> Bulk Export` (reuses previously cleaned EEG recordings without re-running time-consuming filter/ICA stages).

---

## 4. Key Functional Requirements (BQ-001 through BQ-026)

### 4.1 Batch Execution & Eligibility
- **BQ-001:** Multi-participant batch execution with automated 7-gate eligibility check (Source, Processing, Channel, Montage, Spectral, Conditions, Export).
- **BQ-002:** Robust error isolation: a corrupt or failed recording in one participant must never terminate processing for eligible recordings in the cohort.
- **BQ-003:** Passband-aware frequency band evaluation: supports Standard 5-band (30–45 Hz Gamma), Limited Gamma (30–40 Hz), 4-Band (1–30 Hz), and EEG32 6-band presets.
- **BQ-004:** Power metrics: Absolute Power ($\mu\text{V}^2$), Relative Power ($\%$), and Log Power ($\text{dB re } 1\,\mu\text{V}^2$).

### 4.2 Spatial Adaptation
- **BQ-005:** Mode A (Full Scalp $\ge 8$ channels): Full MNE topomap interpolation over standard 10–20 geometry.
- **BQ-006:** Mode B (Regional 4–7 channels): Scalp topography bounded to recognized anatomical regions.
- **BQ-007:** Mode C (Sensor-Level $< 4$ channels): Polar azimuthal coordinate node layout with sensor-level power indicators.

### 4.3 Results Exploration & Inspection
- **BQ-008:** `BatchResultsExplorer` provides summary status counters (`Total Processed`, `Maps Generated`, `Needs Review`, `Failed / Skipped`).
- **BQ-009:** Search & status filter toolbar (`All`, `Mapped Only`, `Needs Review`, `Failed Only`).
- **BQ-010:** Bulk selection checkboxes for targeted batch exports.
- **BQ-011:** 1-click `View Maps` action to dynamically switch the active topomap figure and channel power table.

### 4.4 Bulk Deliverables & Cohort Grand Averages
- **BQ-012:** Standardized BIDS-inspired export folder hierarchy:
  - `participants/<sub_id>/<ses_id>/<rec_id>/` containing individual PNG, SVG, PDF topomaps and CSV/Parquet channel tables.
  - `cohort_band_power.csv` containing all participants' channel-level power metrics.
  - `descriptive_statistics.csv` containing mean, std, median, IQR, min, max across participants per band and channel.
  - `batch_summary.csv` containing per-participant execution status and metadata.
  - `batch_report.pdf` multi-page PDF executive report.
  - `batch_qeeg_manifest.json` cryptographic provenance manifest with SHA-256 digests.
- **BQ-013:** Cohort Grand Average topomap computed via scientific channel-wise power averaging ($\bar{P}(c, b) = \frac{1}{N}\sum P_i(c, b)$), never by averaging image pixels.
- **BQ-014:** Optional packaging into a single compressed `.zip` archive via native Windows `tar.exe`.

---

## 5. Non-Functional & Anti-Slop Requirements
- **Offline & Local-First:** Zero cloud services or external API dependencies.
- **Accessibility:** WCAG 2.2 AA compliant with zero critical/serious axe-core violations, explicit `aria-label`s, semantic `<dl>` structures, and keyboard navigation.
- **Strict Storage Bounds:** All build and release artifacts restricted strictly to `D:\SEMESTER13\EEGPROJECT\target\`. Sequential release slot `target/28_20261125_v0.8.0_sprint14-batch-qeeg/`.
