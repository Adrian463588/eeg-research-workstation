# Verification Evidence (`005-gitignore-reference-purge`)

## DevSecOps & Git History Acceptance Traceability

| Test ID | Criteria | Status | Observed Evidence |
| --- | --- | --- | --- |
| `TC-R01` | `AC-R01` | **PASS** | `git check-ignore -v reference reference/MANIFEST.md reference/mnelab` matches `.gitignore:3:/reference/` unconditionally. |
| `TC-R02` | `AC-R01` `AC-R02` | **PASS** | Local `reference/` preserved intact (`15` upstream subdirectories + `MANIFEST.md`); tracked SHA/license ledger relocated to [`docs/setup/reference-manifest.md`](../../docs/setup/reference-manifest.md). |
| `TC-R03` | `AC-R03` | **PASS** | `git ls-files reference/` returns empty `''`; `git log --branches --tags --format="%H" -- reference/` returns empty `''` across all 18 rewritten commits (`3c676bd..0b3e27c`) and tags (`v0.1.0`, `v0.2.0`, `v0.3.0`). |
| `TC-R04` | `AC-R03` | **PASS** | Isolated mirror verification after `git filter-repo --invert-paths --path reference --force` recorded `MIRROR_HIST_HITS=0 OBJ_HITS=0`. |
| `TC-R05` | `AC-R04` | **PASS** | Negative hook test with isolated `GIT_INDEX_FILE` force-staging `reference/MANIFEST.md` caused `.githooks/pre-commit` to exit `1` (`ERROR [DevSecOps]: Staging files under reference/ is forbidden`); `core.hooksPath` configured to `.githooks`. |
| `TC-R06` | `AC-R05` | **PASS** | Full post-purge local suites: `uv lock --check` (114 packages, exit `0`), `ruff` (`All checks passed!`), `pytest tests/` (`52 passed`), `cargo test --workspace` (`12 passed`), `npm run typecheck` (`0` errors), `npm test` (`9 passed`), `npm run build` (`363.87 kB`, exit `0`). |
| `TC-R07` | `AC-R04` `AC-R05` | **PASS (Automated Gate Configured)** | Rewritten `main` + tags verified locally; `.github/workflows/devsecops.yml` (`fetch-depth: 0`) enforces empty `git ls-files reference/` and empty `git log HEAD -- reference/` on remote push. |