# Repair Plan — Waveform Single-Trace Rendering

1. **Trace Baseline & Spec Alignment**: Anchor changes on verified `4221d44` (`11:34 PM` feature baseline) without altering Python scientific DSP (`viewer._decimate_traces`, `preprocess.py`, `features.py`, `clean_export.py`).
2. **Renderer Fix (`WorkstationPrimitives.tsx`)**: Replace closed min-max polygon perimeter (`M upper L lower Z`) with interleaved vertical min-max column path (`fill="none"`, round caps/joins).
3. **Regression Tests (`app.test.tsx`)**: Enforce `fill="none"` and absence of closed `Z` polygons on both continuous (`02 Overview`) and `raw-vs-clean` modes.
4. **Visual & Full-Stack Verification**: Render continuous + raw-vs-clean frames from real `0000888.EDF` to headless Edge PNG for visual inspection, run Python (`ruff` + `pytest`), Rust (`cargo test --workspace`), Frontend (`tsc`, `vitest`, `vite build`), rebuild synchronized Windows release binaries (`target/release` & `target/feature-source-verified`), and verify live `.exe` launch (`Responding=True`).
5. **Version Control**: Commit specs + verification updates and push cleanly to `origin/main` with DevSecOps CI green.
