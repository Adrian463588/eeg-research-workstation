# EEG32 import test evidence

The RED test stopped at the first EDF assertion because the old probe omitted structured integrity metadata. The initial implementation check passed the EDF and BDF shortfall cases. The real-data audit independently reproduced the old rejection in both formats. Raw audit and verification files are under `data/qa-eeg32-import/`.

The locked Python environment supplied MNE and the EDF/BDF fixture writer. The real archive tests use the workstation's bounded member reader and existing Windows RAR support. Generated fixtures exercise canonical admission separately from the private research data.

| Status | Command or action | Observed result |
| --- | --- | --- |
| PASS | `python data/qa-eeg32-import/audit.py` with the project Python and `PYTHONPATH=python` | Reproduced the selected BDF/EDF mismatch and compared both bytes and calibrated samples. Audited 85 RAR entries and 30 logical EEG recordings. |
| PASS | `python data/qa-eeg32-import/verify_real.py` with the same environment | Verified all 60 RAR alternatives as recoverable partial. The RAR and ZIP share all 60 EEG digests. Saved a private review-only FIF containing 134,600 samples per channel while retaining the original hash. |
| BLOCKED | Canonical batch processing of the supplied RAR | All 30 selections returned `RECOVERABLE_PARTIAL` through the real batch contract. Zero participants were published as complete. |
| PASS | `python -m pytest tests/ -q --basetemp target/tmp/edf-repair-guard` | Exit 0, 94 passed and 25 warnings. Covered EDF, BDF, ZIP, RAR, folder, calibrated samples, truncation, staging, QEEG, and both admission and preprocessing guards for partial exports. `pytest-guard.log` |
| PASS | `cargo test --workspace --locked` | Exit 0 and 15 passed. `rust.log` |
| PASS | `npm test -- --maxWorkers=2` in `apps/desktop` | Exit 0 and 31 passed. `vitest.log` |
| PASS | `npm run test:e2e` in `apps/desktop` | Exit 0 and 19 Chromium tests passed. `playwright.log` |
| PASS | Ruff, focused format check, TypeScript and Vite | All completed in the locked project environments. `package-final.log` includes the typecheck and production build. |
| PASS | `node scripts/verify-eeg32-import-native.mjs <portable-exe>` with the selected BDF supplied privately | Exit 0 and five native Tauri/WebView2 checks passed. The real BDF reproduced 743 s versus 673 s. The test rejected direct preprocessing of a reviewed partial FIF. Both valid formats reached Overview and waveform, valid BDF completed cleaning, and the RAR batch published one valid BDF while retaining one partial failure. The review card had zero serious or critical axe violations. `native-yc6N28/native-proof.json` |
| PASS | Windows x64 executable launch using bundled Python | `target/release/bundle/portable/EEG-Research-Workstation-v0.8.0-win64-offline/eeg-research-workstation.exe` SHA-256 `46398575ec25d7bffd64f872dfb51033175dd3c11e29eca8459c42c0cd77de1e`. |
