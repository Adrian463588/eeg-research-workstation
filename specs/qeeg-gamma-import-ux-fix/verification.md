# Verification Ledger: QEEG Gamma Recovery & Single Import UI/UX Hardening

**Document:** `specs/qeeg-gamma-import-ux-fix/verification.md`  

Status values: `PASS`, `FAIL`, `BLOCKED`, `NOT RUN` (updated strictly after real execution).

| Requirement ID | Description | Verification Method | Status |
| --- | --- | --- | --- |
| `QEEG-GAMMA-01` | Explicit Band Eligibility Diagnostics (`AVAILABLE`, `LIMITED_BANDWIDTH`, etc.) | Pytest unit test `tests/test_qeeg_gamma_spike.py` | `NOT RUN` |
| `QEEG-GAMMA-02` | Scientifically Valid Limited Gamma ($30 - 40\text{ Hz}$) | Pytest unit test + topomap rendering test | `NOT RUN` |
| `QEEG-GAMMA-03` | Gamma-Compatible Reprocessing ($1 - 45\text{ Hz}$) | Pytest preprocessing + QEEG run on reprocessed FIF | `NOT RUN` |
| `QEEG-GAMMA-04` | Actionable Unavailable Card with One-Click Recovery | Vitest + Playwright E2E | `NOT RUN` |
| `IMPORT-UX-01` | Remove Developer Test Buttons from Production UI | Vitest + Playwright DOM query assertion | `NOT RUN` |
| `IMPORT-UX-02` | Consolidate Duplicate Header Warnings | Vitest + Playwright warning count assertion | `NOT RUN` |
| `IMPORT-UX-03` | Progressive Disclosure for Checksums & Formats | Vitest + Playwright DOM inspection | `NOT RUN` |
| `IMPORT-UX-04` | WCAG 2.2 AA Accessibility & Keyboard Nav | Axe-core Playwright audit | `NOT RUN` |
| `SYS-RELEASE` | Windows `.exe` and portable `.zip` build in `target/26_...` | PowerShell build + SHA-256 verification | `NOT RUN` |
