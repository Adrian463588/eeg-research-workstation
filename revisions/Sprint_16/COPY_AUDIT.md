# Sprint 16 Copy & Microcopy Audit (`COPY_AUDIT.md`)

Enforces plain, researcher-oriented sentence case across all 15 views while preserving exact methodological terms (`Welch PSD`, `10–20`, `µV²`, `Macro F1`, `Hedges g`) where scientifically required.

| Surface | Previous Copy (Baseline) | Sprint 16 Copy (Target) | Rule Applied |
| --- | --- | --- | --- |
| Global Header | `Windows Offline · Non-Diagnostic Research Scope` | Removed from global header | PRD §3 — remove repetitive global chrome |
| AI / Results / Reports | Large yellow `RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS` banner everywhere | Concise contextual notice: `Research interpretation, not a clinical diagnosis.` | PRD §3 — retain limitation near interpretation & reports without banner fatigue |
| UX01 `Import EEG` CTA | `Validate & Import` | `Import EEG` | PRD §3 copy map |
| UX02 `Batch EEG` Subtitle & Stepper | `Guided 5-step batch workflow for scanning, reviewing, configuring, and running...` + 5-box stepper | Concise subtitle + 3 task stages: `1. Select files` · `2. Review` · `3. Process` | PRD §2 UX02 & §3 copy map |
| UX05 `Preprocessing` CTA | `Run Auto-Cleaning` | `Clean EEG` | PRD §2 UX05 |
| UX07 `Statistics & EDA` | Giant `Statistics Updated` banner + `Terminology Guard` box | Transient toast `Statistics updated` + concise contextual limitation line | PRD §2 UX07 & §3 copy map |
| UX08 `Research Workbench` | `0 QC-passing recording(s) need explicit Reviewer approval...` / `Review QC (0 pending)` | Conditional exact state: pending review count only when `> 0`; distinct message when `0 included` | PRD §2 UX08 real bug fix |
| UX09 `QEEG Brain Mapping` CTA | `Generate QEEG` | `Analyze` | PRD §2 UX09 |
| UX10 `Datasets & Labels` | `Participant-Grouped Split Guard` / `Build Dataset Snapshot` | `Validation method` (audit under `Details`) / `Prepare dataset` | PRD §3 copy map |
| UX11 `Model Training` Title & CTA | `Models Workbench · Python ML & Deep Learning` / `Train Model` | `Train model` / `Train` | PRD §2 UX11 & §3 copy map |
| UX12 `Model Results` Title | `Results, ONNX Parity & Offline Inference` | `Model results` (ONNX & inference sandbox under `Advanced`) | PRD §2 UX12 & §3 copy map |
| UX13 `AI Research Assistant` | Raw Markdown (`**`, `###`), raw `EV-*` pills in prose | Structured summary, numeric metric cards, bullet findings, clickable `[Reference: Author, Year]` chips | PRD §2 UX13 & §7 |
| UX14 `Settings` Badge & Sections | `Zero External Network Calls Verified` + developer-heavy cards | `Local mode` (when verified) + tabs: `General`, `Appearance`, `Storage`, `AI models`, `Privacy`, `Advanced` | PRD §2 UX14 & §3 copy map |
| UX15 `Help & Manual` | Dense modal with long paragraphs | Searchable full-view Help Center with task guides, screenshots, and deep-link navigation buttons | PRD §2 UX15 |
