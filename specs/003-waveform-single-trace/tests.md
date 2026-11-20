# Verification Matrix (`003-waveform-single-trace`)

| Test ID | Criteria | Method / Command | Pass Condition |
| --- | --- | --- | --- |
| `TC-W01` | `AC-W01` `AC-W03` | `npm --prefix apps/desktop test` | Continuous preview & `raw-vs-clean` SVG `<path>` elements assert `fill="none"` and no closing `Z` |
| `TC-W02` | `AC-W02` `AC-W03` | Headless Edge PNG on real `0000888.EDF` (continuous + `preprocess_recording` before/after) | Single crisp waveforms visible with zero hollow double outlines |
| `TC-W03` | `AC-W04` | `ruff`, `pytest tests/`, `cargo test --workspace`, `tsc --noEmit`, `vite build` | `0` lint/compile errors, 100% passing tests |
| `TC-W04` | `AC-W04` | `package-windows.ps1` + synced `feature-source-verified` build + `Start-Process` runtime check | Both target dirs up to date on tested `HEAD`; `ALIVE=True`, `RESPONDING=True` |
