# Sprint 04 Executable Verification Plan (`tests.md`)

| Req ID | Scenario / Gate | Verification Method | Target Artifact / Command | Pass Criterion |
| --- | --- | --- | --- | --- |
| `S4-001` | Zero preloaded mock session / zero fake tables | Vitest unit + DOM assert | `apps/desktop/src/__tests__/app.test.tsx` | Initial mount shows Empty State; `0.824` / `342 / 360` / `68%` absent cleanly |
| `S4-002` `S4-003` | Non-blocking stdout+stderr 64KB+ pipe streaming + `JobManager` milestones | Rust integration test | `cargo test --workspace` (`sprint04_jobs_and_db.rs`) | Concurrent drain completes cleanly without deadlock; milestones delivered |
| `S4-004` | Real OS child termination on cancel (`<1.5s`) | Rust integration test | `cargo test --workspace` (`cancel_running_sidecar_job`) | Python process killed, status=`canceled`, exit `< 1500 ms` |
| `S4-005` | Lazy-import fast CLI startup (`probe` / `health`) | Python unit + timed CLI check | `pytest tests/test_sprint04_pipeline.py` | Cold-start `health` / `probe` avoids eager `torch` import (`< 3s`) |
| `S4-006` | Multi-format real import + read-only raw + 50-row CSV probe | Python pytest + Rust E2E | `pytest tests -q` | Exact SHA-256 unchanged, up to 50 real CSV rows, unknown `.dat` rejected cleanly |
| `S4-007` | Real signal window + montage transform + persistent bad channels/events | Python + Rust SQLite + Vitest | `pytest` + `cargo test` + `vitest` | `min_uv`/`max_uv` differ across montages; channel `is_bad` & events survive DB reopen |
| `S4-008` | Real MNE preprocessing + ICA `<3` ch guard + real Before/After & notch attenuation | Python pytest (`60 min` synthetic EDF & low-ch edge case) | `pytest tests/test_sprint04_pipeline.py` | `ica_skipped_reason` set on `<3` good ch; 50 Hz attenuation negative dB; no hang |
| `S4-009` | Analytical feature verification (`RMS`, `SD`, `var`, `ptp`, `Hjorth`) & Welch PSD | Python pytest vs synthetic sine formula | `pytest tests/test_sprint04_pipeline.py` | Computed features match analytical sine ground-truth within tolerance |
| `S4-010` | Honest unbuilt dataset/model gates + real subject-disjoint training & ONNX parity | Python + Rust + Vitest | `pytest` + `vitest` | Disabled before `>=2` labeled subjects; trained ONNX `max_abs_diff <= 1e-5` & `ABSTAIN` |
| `S4-012` | Offline Windows Release `.exe` build & startup smoke | `scripts/package-windows.ps1` + binary smoke | `target/release/eeg-research-workstation.exe` | Clean build & NSIS installer; zero external network/manual dev server required |
