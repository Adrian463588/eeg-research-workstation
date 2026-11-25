# Tasks: QEEG Brain Mapping Montage Repair & Guided Interactive Redesign

| Task ID | Requirements | Description | Outputs | Verification Test |
| --- | --- | --- | --- | --- |
| `T01` | All | Author Spec Kit docs (`spec.md`, `montage-root-cause.md`, `uiux-audit.md`, `plan.md`, `tasks.md`, `tests.md`, `visual-regression.md`, `verification.md`) | `specs/qeeg-brain-mapping-ux-repair/*.md` | Cross-reference audit |
| `T02` | `QEEG-UX-05`, `QEEG-UX-07` | Build 4-section QEEG Brain Mapping & Montage Dialog layout in ArtCraft FigCraft + export visual PNG | `design/qeeg-brain-mapping-redesign.figcraft`, `design/exports/qeeg-brain-mapping-redesign.png` | `inspect_document` + `read_file` visual QA |
| `T03` | `QEEG-UX-03`, `QEEG-UX-07` | Extend `qeeg_figures.py` with `color_scale` (`independent`/`shared`), `interpolation`, `show_markers`, per-panel `panel-NNN.png`, and `projected_electrodes` | `python/eeg_worker/qeeg_figures.py` | `tests/test_qeeg_ux_repair.py` |
| `T04` | `QEEG-UX-08` | Add `channel_spectra_preview()` to `qeeg_explorer.py` | `python/eeg_worker/qeeg_explorer.py` | `tests/test_qeeg_ux_repair.py` |
| `T05` | `QEEG-UX-01`, `QEEG-UX-03`, `QEEG-UX-07`, `QEEG-UX-09` | Extend `qeeg.py` (`settings_for`, `publish`, `preview` payload enrichment) | `python/eeg_worker/qeeg.py` | `tests/test_qeeg_ux_repair.py`, `test_sprint11_qeeg.py`, `test_sprint12_qeeg.py` |
| `T06` | `QEEG-UX-10` | Add `export_qeeg_artifact` allowlisted SHA-256 verified export IPC + Rust tests | `apps/desktop/src-tauri/src/{qeeg.rs,lib.rs}` | `cargo test --workspace --locked` |
| `T07` | `QEEG-UX-01`, `QEEG-UX-02`, `QEEG-UX-04` | Implement `qeegTypes.ts` and `QeegMontageDialog.tsx` with mapping table & persistence | `apps/desktop/src/components/qeeg/*` | `qeeg-redesign.test.tsx`, `sprint12-qeeg.test.tsx` |
| `T08` | `QEEG-UX-07`, `QEEG-UX-08`, `QEEG-UX-10` | Implement `QeegTopomapStage.tsx` interactive grid, SVG electrode overlay, PSD viewer, exports | `apps/desktop/src/components/qeeg/QeegTopomapStage.tsx` | `qeeg-redesign.test.tsx` |
| `T09` | `QEEG-UX-04`, `QEEG-UX-05`, `QEEG-UX-06`, `QEEG-UX-11` | Redesign `QeegScreen.tsx` (4 sections, progressive disclosure, stale check, skeleton) & wire `App.tsx` job pill | `apps/desktop/src/screens/QeegScreen.tsx`, `apps/desktop/src/App.tsx` | `qeeg-redesign.test.tsx`, `sprint12-qeeg.test.tsx` |
| `T10` | All | Add Python real/synthetic tests, Vitest component/accessibility tests, Playwright 5-viewport E2E | `tests/test_qeeg_ux_repair.py`, `qeeg-redesign.test.tsx`, `qeeg-redesign.spec.ts` | Full automated suite |
| `T11` | `QEEG-UX-01..11` | Package `v0.8.0` Windows bundle, run native WebView2 E2E on `0000815.BDF`, archive `target/25_...` | `target/25_20261124_v0.8.0_qeeg-ux-redesign/` | `verify-eeg32-import-native.mjs` + native QEEG BDF check |
| `T12` | All | Document findings & evidence in `docs/QEEG_BRAIN_MAPPING_UIUX_FIX_REPORT.md` and pass DevSecOps git hygiene + CI | `docs/QEEG_BRAIN_MAPPING_UIUX_FIX_REPORT.md` | `check-git-hygiene.sh`, `gh run list` |
