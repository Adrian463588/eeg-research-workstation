# Verification Matrix (`005-gitignore-reference-purge`)

| Test ID | Criteria | Verification Command | Expected Pass Condition |
| --- | --- | --- | --- |
| `TC-R01` | `AC-R01` | `git check-ignore -v reference reference/MANIFEST.md reference/mnelab` | All resolve to `.gitignore` (`reference/` / `/reference/`) with exit `0` |
| `TC-R02` | `AC-R01` `AC-R02` | `Test-Path reference\mnelab; Test-Path reference\MANIFEST.md; Test-Path docs\setup\reference-manifest.md` | Local `reference/` directory preserved intact on disk; tracked manifest exists at `docs/setup/reference-manifest.md` |
| `TC-R03` | `AC-R03` | `git ls-files reference/` and `git log --all --format="%H" -- reference/` | Both return zero output after history purge |
| `TC-R04` | `AC-R03` | `git rev-list --objects --all` filtered for `reference/` | Zero objects matching `^<oid> reference(/|$)` across entire object database |
| `TC-R05` | `AC-R04` | Negative dry-run hook test / `.githooks/pre-commit` check | Pre-commit hook exits non-zero if any `reference/` path is force-staged |
| `TC-R06` | `AC-R05` | `uv lock --check`, `ruff`, `pytest`, `cargo test --workspace`, `npm run typecheck`, `npm test`, `npm run build` | Zero lint/type/compile/test errors after history rewrite |
| `TC-R07` | `AC-R04` `AC-R05` | `gh run watch <ci-run-id> --exit-status` | GitHub Actions `DevSecOps Guard & CI Verification` passes all jobs on purged `main` |