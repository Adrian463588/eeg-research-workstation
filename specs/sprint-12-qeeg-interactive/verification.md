# Verification Report — Sprint 12 & v0.8.0 Release Prep

## 1. Automated Verification Matrix

| Gate | Command | Scope & Result | Status |
| --- | --- | --- | --- |
| Python lint | `.\python\eeg_worker\.venv\Scripts\python.exe -m ruff check python/eeg_worker tests/ --ignore E501` | `python/eeg_worker` & `tests/`: 0 lint errors | `PASS` |
| Python unit & scientific parity | `.\python\eeg_worker\.venv\Scripts\python.exe -m pytest tests/ -v --tb=short` | **86 passed, 0 failed** in `262.89s` (incl. `test_scipy_welch_and_stft_numerical_parity`, `test_eeg32_subband_preset_end_to_end`, `test_settings_for_canonicalizes_alphabetized_json_bands_and_rejects_overlaps`) | `PASS` |
| Rust workspace tests | `cargo test --workspace --locked` | `15 passed, 0 failed` (`crates/core` & Tauri tests; re-verified prior to docs-only edits) | `PASS` |
| Frontend typecheck | `npm --prefix apps/desktop run typecheck` | `tsc --noEmit`: 0 errors | `PASS` |
| Frontend Vitest unit/integration | `npm --prefix apps/desktop test` | **5/5 test files, 31/31 tests passed** (`32.43s`) | `PASS` |
| Frontend production bundle | `npm --prefix apps/desktop run build` | `tsc -b && vite build`: clean `dist/` (`4.82s` / `5.00s`) | `PASS` |
| Playwright E2E + WCAG 2.2 AA | `npm --prefix apps/desktop run test:e2e` | **19/19 passed** (`48.5s`) across `batch-redesign.spec.ts` (6), `sprint09-uiux.spec.ts` (3), `sprint10-onboarding.spec.ts` (4), `sprint11-qeeg.spec.ts` (1), `sprint12-qeeg.spec.ts` (5); `0` horizontal overflow & `0` critical/serious `axe-core` violations at `1280x720`, `1440x900`, `1920x1080`, `125%`, `150%` | `PASS` |
| Windows `v0.8.0` offline packaging | `powershell -ExecutionPolicy Bypass -File .\scripts\package-windows.ps1 -BundlePython` | Exit 0; staged Python 3.12 runtime, `uv` check (`94` packages), NSIS installer, offline portable ZIP, `SHA256SUMS.txt` | `PASS` |
| Native WebView2 packaged verification | `node scripts/verify-sprint12-native.mjs target\release\bundle\portable\EEG-Research-Workstation-v0.8.0-win64-offline\eeg-research-workstation.exe` | **6/6 checks PASS** (`data/qa-sprint12/native-mtungI/native-proof.json`): binary EDF probe, drag `[6, 10]` PSD/map (`alpha=1.1376e-8`, `beta=50.0097`), raw/cleaned Both overlay + butterfly + STFT spectrogram, 5-frame Brain Movie playback, WebView2 `axe-core` 0 blocking issues, ZIP Batch paired comparison | `PASS` |
| GitHub Release `v0.8.0` tag/publish | `.github/workflows/release.yml` | Blocked on feature branch `codex/sprint-12-qeeg-interactive` (`release.yml` enforces `git merge-base --is-ancestor HEAD origin/main` before tag release) | `BLOCKED` |

## 2. Packaged Windows `v0.8.0` Artifacts & SHA-256 Checksums

- **NSIS Setup Installer**: `target\release\bundle\nsis\EEG-Research-Workstation-v0.8.0-win64-setup.exe`
  - Size: `4,584,918` bytes
  - SHA-256: `532a13f8b69f1013576b22c277dc044e6d70d13ee233e33af5dd7736c89ba00a`
- **Offline Portable Bundle**: `target\release\bundle\portable\EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip`
  - Size: `400,383,365` bytes
  - SHA-256: `23b83f9dd3b17d51e2e1530a6fd102a4d1aa234638536eb5afc141ba5d7039a5`
- **Portable Desktop Binary**: `target\release\bundle\portable\EEG-Research-Workstation-v0.8.0-win64-offline\eeg-research-workstation.exe`
  - Size: `13,596,160` bytes
  - SHA-256: `c5161e45bb011ea98f588e0ca6b9710aae80aa630b44e2715b58df15d7a5ae51`
- **Checksum Manifest**: `target\release\bundle\SHA256SUMS.txt`

## 3. Native Visual Evidence

- `design/exports/s12-native-overlay-spectrogram.png` (`397,018` bytes)
- `design/exports/s12-native-brain-movie.png` (`445,574` bytes)
- `design/exports/s12-interactive.png` (`99,534` bytes)

## 4. Real EDF/BDF Integrity Diagnosis (`data/qa-sprint12/source-audit.json`)

- Inspected binary headers/records on private test fixtures (`0000817`, `0000888`): 0 UTF-8 replacement sequences; actual cause is a declared-vs-actual EDF/BDF record count mismatch (`720` declared vs `652` present; `704` declared vs `638` present).
- `python/eeg_worker/importer.py::edf_layout` deterministically classifies truncated/mismatched payloads as `CORRUPT_SOURCE` without altering raw source bytes.
