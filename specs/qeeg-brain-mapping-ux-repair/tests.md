# Test Matrix: QEEG Brain Mapping Montage Repair & Redesign

| Scope | Suite / Command | Key Assertions |
| --- | --- | --- |
| **Python Scientific & Real Data** | `pytest tests/ -v` (`test_qeeg_ux_repair.py`, `test_sprint11_qeeg.py`, `test_sprint12_qeeg.py`) | SciPy Welch parity (`abs`, `rel`, `log10*10`), shared vs independent limits, zero-centered `RdBu_r` paired limits, valid `0 <= x_norm, y_norm <= 1` electrode projection, `channel_spectra` parity with `psd.parquet`, real `0000815.BDF` 16 mapped 10–20 + 16 excluded `Add_lead` + unavailable `Gamma` + time-interval `[0,30]` vs `[30,60]` recomputation. |
| **Python Static Lint** | `ruff check python/ tests/` | Zero lint/unused/import issues. |
| **Rust IPC & Security** | `cargo test --workspace --locked` | `export_qeeg_artifact` rejects path traversal (`../`) and non-allowlisted filenames; existing 15 SQLite/job/path-sandbox tests remain green. |
| **Frontend Component & WCAG** | `npm --prefix apps/desktop test` | `sprint12-qeeg.test.tsx` (3 tests) + `qeeg-redesign.test.tsx` covering 4-section disclosure, montage dialog, persistence, stale-config detection, interactive topomap grid, metric/band/overlay toggles, click-electrode PSD, exports, cancel/retry, keyboard nav, `axe-core`. |
| **Chromium Responsive E2E** | `npm --prefix apps/desktop run test:e2e` | `1280×720`, `1440×900`, `1920×1080` at `100%`, `125%`, `150%` DPI scaling: `0` horizontal overflow, `0` critical/serious `axe-core` WCAG 2.2 AA violations (including contrast), visual screenshots saved cleanly. |
| **Native Windows Desktop E2E** | `node verify-eeg32-import-native.mjs` + native `0000815.BDF` QEEG E2E | Real `0000815.BDF` in packaged `.exe`: `01 Import → 04 Preprocessing → QEEG Brain Mapping → Review Electrode Mapping → Approve & Apply Mapping → Generate QEEG → Interactive 5-Band Grid → Toggle Relative/Labels/Values → Click Fp1-A1 for PSD → Export SHA-256 parity`. |
