# Feature Specification: Sprint 14 — Batch QEEG Brain Mapping & Bulk Research Export

## 1. Problem Statement
Researchers working with multi-participant cohorts currently face a fragmented workflow: while batch preprocessing can clean recordings in bulk, QEEG brain mapping requires manually inspecting, configuring, generating topomaps, and exporting outputs for every participant individually. For a study with 30–100 participants, this manual repetition introduces operational fatigue, human error, and inconsistent export structures.

## 2. User Scenarios & Acceptance Criteria

### User Scenario 1: Batch Import to QEEG Brain Maps (Entry B)
- **Given** a research folder, ZIP, or RAR archive (e.g. `POST KONTROL`),
- **When** the researcher configures the batch with `"Generate QEEG Brain Maps"` enabled,
- **Then** the workstation runs preprocessing, validates montages, computes Welch PSDs, renders 2D topomaps for all eligible participants, and presents a Batch QEEG Results Explorer upon completion.

### User Scenario 2: QEEG from Completed Batch (Entry C)
- **Given** an existing completed batch with valid cleaned EEGs and QC reports,
- **When** the researcher navigates to QEEG Brain Mapping and selects `"Open Completed Batch"`,
- **Then** all participants are listed with bulk selection controls, compatible Standard 10–20 montages can be applied in one click, and Batch QEEG executes without re-running cleaning.

### User Scenario 3: Bulk Export of Research Deliverables
- **Given** a completed batch QEEG run with multiple participants,
- **When** the researcher clicks `"Export All"` or `"Export Selected"`,
- **Then** the workstation generates a structured export folder containing per-participant figures (PNG, SVG, PDF), tables (CSV, Parquet), run-level summary reports (`batch_summary.csv`, multi-page PDF `batch_report.pdf`), cohort grand averages, and an optional research ZIP archive.

### User Scenario 4: Single Recording Backward Compatibility (Entry A)
- **Given** a single imported EDF/BDF recording,
- **When** processed through Preprocessing and QEEG Brain Mapping,
- **Then** all single-recording interactions, cursor synchronization, and exports continue to function with exact numerical parity.

---

## 3. Scope & Requirements Matrix

| ID | Feature Description | Priority |
| :--- | :--- | :--- |
| **BQ-001** | QEEG directly from Batch Import wizard (Step 4 & 5) | P0 |
| **BQ-002** | QEEG from Completed Batch / Research Workspace | P0 |
| **BQ-003** | Multi-participant selection with bulk checkboxes | P0 |
| **BQ-004** | Bulk channel selection & anatomical region presets | P0 |
| **BQ-005** | Bulk montage review with per-recording geometry checks | P0 |
| **BQ-006** | 7 preflight eligibility gates per recording | P0 |
| **BQ-007** | Absolute, Relative, and Log Power metrics | P0 |
| **BQ-008** | Delta, Theta, Alpha, Beta, and passband-aware Gamma | P0 |
| **BQ-009** | 3 spatial modes: Full Scalp, Regional, and Sensor-Level | P0 |
| **BQ-010** | Batch Results Explorer with search, filter, and participant table | P0 |
| **BQ-011** | Single export (PNG, SVG, PDF, CSV, Parquet) per item | P0 |
| **BQ-012** | Bulk export organized by participant/session/recording | P0 |
| **BQ-013** | Multi-page PDF summary report (`PdfPages`) | P0 |
| **BQ-014** | Research ZIP package creation | P0 |
| **BQ-015** | Resilient execution: single participant failure does not abort batch | P0 |
| **BQ-016** | Cohort grand-average topomap & descriptive statistics | P1 |
