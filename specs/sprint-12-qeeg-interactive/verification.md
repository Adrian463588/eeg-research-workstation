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

Baseline packages and digests below refer to the archived milestone `target/19_20261123_v0.8.0_sprint12-verified/`. See the topomap follow-up below for the active package.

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

## 5. Topomap follow-up (2026-11-23)

| Status | Verification | Evidence under `data/qa-sprint12/` |
| --- | --- | --- |
| PASS | Reproduced the prior polygon mask and dense contours in the archived native preview. Reviewed the new single and paired renders with circular clipping, explicit units and horizontal colorbars. | `native-mtungI/native-proof.json` and focused figure previews |
| PASS | 86 Python regression tests. 14 QEEG tests rerun with the final scalp clipping. Ruff used the locked project environment. | `pytest-topomap.log`, `pytest-topomap-final.log` |
| PASS | Independent SciPy Welch calculation on three tones and STFT parity tests. Maximum absolute band-power error 4.27 × 10⁻¹⁴ µV². | `topomap-parity.json` |
| PASS | 15 Rust tests, including the actual Python sidecar test. Retested from rebuilt local test binaries. | `rust-topomap-rebuilt.log` |
| PASS | 31 Vitest and 19 browser Playwright tests. Browser tests exercise layout at five Windows desktop sizes and scales. | `vitest-topomap-final.log`, `playwright-topomap.log` |
| PASS | Six native Windows checks using bundled Python and a blocked outbound proxy. Verified reviewed 10–20 mapping, region filtering, a superseded interval, raw/cleaned overlay, STFT, movie playback and scrubbing, ZIP paired export and native axe. Independently hashed six interval exports against the manifest. | `native-ZrmBfk/native-proof.json` and `native-ZrmBfk/scalp-map-preview.png` |
| PASS | Relaunched the Windows executable using the same fixture workspace. Reopened 255 persisted paired power rows and recovered the Explorer selection. | `native-topomap-restart.log` |
| PASS | Verified the packaged executable and four QEEG worker modules against the active ZIP and the checkout. Verified package digests and archived the milestone under `target/20_20261123_v0.8.0_sprint12-topomap/`. | `topomap-package-proof.json` and `package-topomap.log` |

| Active artifact under `target/release/bundle/` | SHA-256 |
| --- | --- |
| `portable/EEG-Research-Workstation-v0.8.0-win64-offline-portable.zip` | `fc8a70ff28055a5a2a49b9a5daa162410008dbfb900d60dfaf7785a63e494003` |
| `nsis/EEG-Research-Workstation-v0.8.0-win64-setup.exe` | `cdad0e0802a4d1efc8760655e99acdfb81537570efc61957d39c1626732b3b0d` |
| `portable/EEG-Research-Workstation-v0.8.0-win64-offline/eeg-research-workstation.exe` | `ece0f06b06d21628353248f4da5ddf60d02c62bddd5ed1e39afb27456837996f` |

The portable build requires an existing x64 WebView2 runtime. A clean-machine NSIS installation and a native RAR run were `NOT RUN`. The private EDF/BDF with conflicting record counts and normative maps remain `BLOCKED`.
