# Sprint 11 verification

| Scope | Status | Evidence |
|---|---|---|
| Source and design | PASS | Existing single, batch and research paths traced against Sprint 04–11 PRDs, specifications and source. The repository architecture document is `DESIGNLAYOUTING/architecture(2).md`. The four supplied figures informed the panel layout. FigCraft headless design and rendered setup live under `design/`. |
| Q11-001–009, 016–018 | PASS | EDF with continuous FIF and BDF with saved legacy epochs produced genuine Welch results. ZIP, RAR and folder inputs ran through published batch artifacts. Missing or duplicated positions and excluded auxiliary channels have test coverage. |
| Q11-007–010 | PASS | A 128 Hz 6 s waveform with 20 µV at 10 Hz and 10 µV at 6 Hz gave 200 µV² alpha and 50 µV² theta. Relative power was 80% and 20%. Maximum absolute density error from the independent SciPy calculation was 1.137 × 10⁻¹³ µV²/Hz. Welch used 2 s Hann windows and 50% overlap. |
| Q11-010–012, 018–019 | PASS | Compared every plotted sensor vector with its Parquet values. Verified per-file SHA-256 and visually rendered the single and paired PDF using PdfCraft. Gamma at 30–45 Hz was unavailable after the fixture's 40 Hz low-pass. |
| Q11-013–015 | PASS | Approved Excel condition covered samples `[640, 1152)`. An unapproved condition returned `REVIEW_REQUIRED`. Native ZIP pairing produced common before/after limits and centered signed differences. |
| Q11-020–024 | PASS | Native Tauri/WebView2, live SQLite and bundled MNE worker completed EDF import, cleaning, previews, export, ZIP pairing and Excel condition mapping. Recovered a saved request after both cancellation and a forced worker exit. A changed cleaned FIF was rejected on resume. The native QEEG result screen had zero serious or critical axe findings. |
| Regression suites | PASS | Ruff, new-file formatting checks, TypeScript production build, 25 Vitest tests, 8 Playwright tests, 76 Python tests with 1 skipped, and 15 Rust tests. Playwright used a local-only port override for both the server and Sprint 09 DPI test because Windows denied binding to 4173. |
| Windows packaging | PASS | Built v0.7.0 x64 application, NSIS bundle and offline portable ZIP. Extracted and exercised the ZIP on Windows 11 with its bundled Python runtime, a proxy denying external HTTP traffic, and preinstalled WebView2. |
| Normative Z-scores | BLOCKED | A validated, licensed and compatible normative reference is required. |
| Clean-machine NSIS install | NOT RUN | Native verification uses the offline portable package on Windows 11 with WebView2 present. |
| P1 | NOT RUN | Frequency grids, cohort grand means, multitaper and log ratios are outside this P0 implementation. |

## Run the checks

```powershell
uv run --project python/eeg_worker --frozen --offline ruff check python/eeg_worker tests --ignore E501
uv run --project python/eeg_worker --frozen --offline pytest -q tests
cargo test --workspace --locked --offline
npm --prefix apps/desktop test
npm --prefix apps/desktop run build
npm --prefix apps/desktop run test:e2e
node scripts/verify-sprint11-native.mjs <path-to-built-exe> <evidence-directory>
```

Evidence uses synthetic records and explicitly reviewed fixture metadata. Deployment requires a researcher to confirm montage and condition applicability for the intended recording. Older retained-epoch runs supply retained spans but may lack the original rejected-window record. Local interpolation keeps coverage dependent on sensor positions. A legacy import can classify a reference contributor as EEG before cleaning. QEEG records those contributors and excludes auxiliary channels from the new scalp estimates.
