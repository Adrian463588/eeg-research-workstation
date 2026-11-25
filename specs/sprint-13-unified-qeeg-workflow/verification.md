# Verification Ledger: Sprint 13 — Unified QEEG Workflow & Selective Channels

| Requirement | Implementation Artifact | Verification Command / Suite | Status |
|---|---|---|---|
| Direct Workflow Entry Points | `SignalPreprocessScreens.tsx`, `FeatureDatasetScreens.tsx`, `App.tsx` | Vitest `sprint13-qeeg-workflow.test.tsx` | PENDING |
| Reusable Channel Selector | `QeegChannelSelector.tsx` | Vitest `sprint13-qeeg-workflow.test.tsx` | PENDING |
| Selective Channel Backend Picks | `python/eeg_worker/qeeg.py` | Pytest `test_sprint13_selective_qeeg.py` | PENDING |
| Numerical Power Invariance | `python/eeg_worker/qeeg_spectral.py` | Pytest `test_sprint13_selective_qeeg.py` | PENDING |
| Three Mapping Modes (A/B/C) | `python/eeg_worker/qeeg_figures.py` | Pytest `test_sprint13_selective_qeeg.py` | PENDING |
| Montage Count Synchronization | `QeegScreen.tsx` | Vitest `sprint13-qeeg-workflow.test.tsx` | PENDING |
| Results-First Responsive Redesign | `QeegScreen.tsx`, FigCraft | FigCraft export & Playwright E2E | PENDING |
| Contextual Progressive Onboarding | `QeegScreen.tsx`, `onboarding.ts` | Vitest `sprint13-qeeg-workflow.test.tsx` | PENDING |
| Windows Release Build | `scripts/package-windows.ps1` | Sequential target archive slot 27 | PENDING |
| DevSecOps & Git Hygiene | `scripts/check-git-hygiene.sh` | Bash `--staged` & GitHub Actions CI | PENDING |
