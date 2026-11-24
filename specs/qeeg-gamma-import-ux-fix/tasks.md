# Tasks: QEEG Gamma Recovery & Single Import UI/UX Hardening

**Document:** `specs/qeeg-gamma-import-ux-fix/tasks.md`  

---

## Task Checklist

- [ ] `TASK-01`: Backend - Implement `assess_band_eligibility` and `Limited Gamma` in `python/eeg_worker/qeeg_spectral.py`.
- [ ] `TASK-02`: Backend - Surface `band_eligibility` in `python/eeg_worker/qeeg.py` preview/run outputs.
- [ ] `TASK-03`: Backend - Add preprocessing presets (`standard_40`, `gamma_45`, `broadband_50`) in `python/eeg_worker/preprocess.py`.
- [ ] `TASK-04`: Frontend - Update `qeegTypes.ts` with `BandEligibility` interface and `Limited Gamma` preset.
- [ ] `TASK-05`: Frontend - Redesign `QeegTopomapStage.tsx` unavailable card with actionable diagnostic UI (`Use Limited Gamma`, `Reprocess`, `Inspect Spectrum`).
- [ ] `TASK-06`: Frontend - Wire actionable recovery in `QeegScreen.tsx`.
- [ ] `TASK-07`: Frontend - Remove developer testing buttons from `ImportOverviewScreens.tsx`.
- [ ] `TASK-08`: Frontend - Consolidate duplicate header warnings in `ImportOverviewScreens.tsx`.
- [ ] `TASK-09`: Frontend - Add progressive disclosure for SHA-256 and format registry in `ImportOverviewScreens.tsx`.
- [ ] `TASK-10`: Frontend - Expose filter presets in `SignalPreprocessScreens.tsx`.
- [ ] `TASK-11`: Design - FigCraft design prototype and exported screenshot.
- [ ] `TASK-12`: Testing - Write and run automated tests (Pytest, Cargo, Vitest, Playwright).
- [ ] `TASK-13`: Packaging - Build Windows `.exe` and portable `.zip` under `target/26_...`.
- [ ] `TASK-14`: Documentation - Author `docs/QEEG_GAMMA_FIX_IMPLEMENTATION.md`, `docs/SINGLE_IMPORT_UIUX_REDESIGN.md`, `docs/QEEG_IMPORT_FINAL_VERIFICATION.md`.
- [ ] `TASK-15`: Git Hygiene - Verify clean working tree, commit, push, and CI pass.
