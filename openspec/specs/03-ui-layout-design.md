# OpenSpec / BMAD UI Design Contract: Gate G1 Layout & FigCraft Verification

- **Parent Contract**: [01-eeg-workstation-sdd.md](./01-eeg-workstation-sdd.md)
- **Canonical Spec**: [../../specs/003-ui-layout-design.md](../../specs/003-ui-layout-design.md)
- **Design Document**: [../../design.md](../../design.md)
- **FigCraft Audit**: [../../docs/design/figcraft-audit.md](../../docs/design/figcraft-audit.md)

## BMAD Role Deliverables for Design Gate (`G1`)

1. **UX Analyst**: Mapped full user journey from raw EEG ingestion (`.edf`, `.bdf`, `.vhdr`, `.set`, `.fif`, mapped `.csv`/`.xlsx`) through continuous time-series conversion, automated data cleaning, EDA feature dashboard, subject-disjoint labeling, Python ML/DL training, and offline ONNX inference (`PRD(6).md` + `AGENTS.md`).
2. **UI Architect (FigCraft)**: Established clinical obsidian/crimson design tokens (`design/tokens.json`), 16 reusable components (`01 Components`), 9 responsive `1440×900` screens + `1280×720` check (`02 Desktop Flows`), prototype flows, and 4 operational state frames (`03 States & Empty`) inside `design/EEG-Research-Workstation.figcraft`.
3. **Visual QA & Safety Reviewer**: Rendered PNG exports (`design/exports/*.png`) and verified via visual inspection that zero overlapping text, zero clipping, `>=4.5:1` contrast, explicit scientific units (`µV`, `Hz`, `s`), `INV-04` subject-split lock, `INV-06` ONNX parity check, `INV-07` non-diagnostic framing, and `ABSTAIN` guardrails are visible on canvas before unlocking Gate 3 coding.

## Exit Gate Criteria (`G1 -> Gate 3`)

- [x] FigCraft CLI (`0.18.1`) & MCP server audited (`docs/design/figcraft-audit.md`).
- [x] `design.md`, `specs/003-ui-layout-design.md`, `design/tokens.json` synchronized with `AGENTS.md` and `PRD(6).md`.
- [x] `design/EEG-Research-Workstation.figcraft` (`151,518` bytes) saved with all 5 pages (`00 Foundations`..`04 Handoff`) and `"End-to-End EEG Pipeline Flow"` prototype transitions.
- [x] All 17 PNG exports in `design/exports/` visually verified (`PASS`).
