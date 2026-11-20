# Ordered Tasks (`003-waveform-single-trace`)

- [x] **T3-01**: Author Spec Kit + OpenSpec (`specs/003-waveform-single-trace/*`, `openspec/specs/10-waveform-single-trace.md`) anchored on `4221d44` (`11:34 PM` baseline).
- [x] **T3-02 (RED)**: Add failing SVG `fill="none"` & non-closed `Z` regression test in `apps/desktop/src/__tests__/app.test.tsx`.
- [x] **T3-03 (GREEN)**: Replace closed envelope polygon in `apps/desktop/src/components/WorkstationPrimitives.tsx` with single-stroke interleaved min/max path.
- [x] **T3-04 (Visual + Raw-vs-Clean Test)**: Add direct `SignalWaveformSvg` `raw-vs-clean` regression test in `app.test.tsx` and visually verify both continuous & before/after real `0000888.EDF` PNG renders via headless Edge (`verify_sdd_waveforms.png`).
- [x] **T3-05 (Full Verification + Synced Builds)**: Verify full Python (`44/44`), Rust (`12/12`), Frontend (`8/8`), sync `target/release/` & `target/feature-source-verified/release/` binaries from tested `HEAD`, verify live `.exe` (`PID 21624`, `Responding=True`), record verification evidence, commit, and push cleanly.
