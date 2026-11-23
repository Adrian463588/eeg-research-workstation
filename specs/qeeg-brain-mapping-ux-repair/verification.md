# Verification Ledger: QEEG Brain Mapping UX Repair

Status values: `PASS`, `FAIL`, `BLOCKED`, `NOT RUN` (updated strictly after execution with real observed command results).

| Requirement | Verification Evidence | Result |
| --- | --- | --- |
| `QEEG-UX-01` Label & Reference Parsing | `tests/test_sprint12_qeeg.py`, `tests/test_qeeg_ux_repair.py`, `0000815.BDF` (16 10–20 standard channels mapped, `A1/A2` electrical reference preserved without synthetic rereferencing) | `PASS` |
| `QEEG-UX-02` Digitized vs Template & Unmapped `Add_lead` | `QeegMontageDialog.tsx`, `tests/test_qeeg_ux_repair.py` (explicitly reports template 10–20, excludes `Add_lead1–16`, no synthetic `Fz/Cz/Pz`) | `PASS` |
| `QEEG-UX-03` 16-Channel Subset Topomap Interpolation | `tests/test_qeeg_ux_repair.py` (`0000815.BDF` topomap generated on exact 16-channel subset) | `PASS` |
| `QEEG-UX-04` Montage Persistence & Stale Config Detection | `qeeg-redesign.test.tsx`, `0000815.BDF` native E2E (persists reviewer/standard to localStorage, displays honest "Stale Analysis Configuration" banner on param tweak) | `PASS` |
| `QEEG-UX-05` 4-Section Layout & Active-Source Simplicity | `qeeg-redesign.test.tsx`, `qeeg-redesign.spec.ts` (Sections A, B, C, D verified across 5 viewports, single active source, 0 horizontal scroll) | `PASS` |
| `QEEG-UX-06` Progressive Disclosure Analysis Configuration | `qeeg-redesign.test.tsx`, `qeeg-redesign.spec.ts` (Welch settings collapsed behind progressive disclosure, primary CTA immediately accessible) | `PASS` |
| `QEEG-UX-07` 5-Band Viridis/RdBu_r Grid & Unavailable States | `tests/test_qeeg_ux_repair.py`, native screenshots (`Delta | Theta | Alpha | Beta` rendered in authentic Viridis with individual scientific colorbars; `Gamma 30–45 Hz` marked `Unavailable` due to 0.5–30 Hz cleaned passband) | `PASS` |
| `QEEG-UX-08` Interactive Controls & Click-Electrode Real PSD | `qeeg-redesign.test.tsx`, `0000815.BDF` native E2E (interactive SVG overlays with Markers/Labels/Values toggles, click electrode inspects downsampled real Welch PSD from `psd.parquet`) | `PASS` |
| `QEEG-UX-09` Real Backend Recompute on Interval/Log Changes | `tests/test_qeeg_ux_repair.py` (`[0,30]` vs `[30,60]` recompute produces distinct band powers and hashes) | `PASS` |
| `QEEG-UX-10` Verified Export Controls (`PNG/SVG/PDF/CSV/Parquet`) | `cargo test --workspace --locked` (16/16 pass), `qeeg-redesign.test.tsx` (SHA-256 validated export via Tauri command `export_qeeg_artifact`) | `PASS` |
| `QEEG-UX-11` Micro-Interactions, Skeleton, Keyboard & WCAG 2.2 AA | `qeeg-redesign.test.tsx` (36/36 pass), `qeeg-redesign.spec.ts` (24/24 pass, 0 axe-core critical/serious violations, full Tab navigation) | `PASS` |

## Automated Test Execution Summary
- **Python Backend (`pytest`):** `102/102 PASSED` across full test suite (including `tests/test_sprint11_qeeg.py`, `tests/test_sprint12_qeeg.py`, `tests/test_qeeg_ux_repair.py`, `tests/test_eeg32_import_integrity.py`).
- **Python Linting (`ruff`):** Clean, 0 errors.
- **Rust Tauri Core (`cargo test`):** `16/16 PASSED` across workspace (including `qeeg::tests::export_qeeg_artifact_guard_works`).
- **TypeScript Typecheck:** 0 errors.
- **Frontend Unit/Component Tests (`vitest`):** `36/36 PASSED` across 6 test suites.
- **Playwright E2E & Accessibility:** `24/24 PASSED` across 5 viewports/DPI scales (`1280x720`, `1440x900`, `1920x1080`, `125% DPI`, `150% DPI`).
- **Native Windows Release Verification:** Executed on built `v0.8.0` app with real Contec recording `0000815.BDF` generating authentic topomaps and measured Welch PSD plots.
