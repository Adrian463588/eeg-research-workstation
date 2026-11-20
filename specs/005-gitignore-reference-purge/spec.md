# Feature Specification — Complete Exclusion & History Purge of `reference/` (`005-gitignore-reference-purge`)

**Methodology**: Spec Kit + BMAD (`KISS`, `DRY`, `DevSecOps`, Git History Hygiene)
**OpenSpec**: [`openspec/specs/12-reference-exclusion.md`](../../openspec/specs/12-reference-exclusion.md)

## Problem Statement

An audit of `git log --all --raw -- reference/` across all commits (`994cb1c..9aa21a2`) confirmed that none of the 15 cloned third-party repositories or `Refrence1/` ever entered Git history; however, `reference/MANIFEST.md` remained tracked via `.gitignore` negation (`!/reference/MANIFEST.md`), causing a `reference/` folder to appear on GitHub and in commit history. Repository policy requires completely excluding `reference/` from `.gitignore`, removing `reference/` from both current tracking and all historical commits, and blocking future accidental tracking.

## Acceptance Criteria

- **`AC-R01` (Full `.gitignore` Exclusion)**: `.gitignore` excludes `reference/` and `/reference/` with zero negation exceptions (`!/reference/...`), preserving all files locally under `D:\SEMESTER13\EEGPROJECT\reference\`.
- **`AC-R02` (Manifest Preservation)**: Tracked SHA/license metadata moves to `docs/setup/reference-manifest.md` (per `AGENTS.md` §3 option `"or keep the manifest under docs/setup/"`), and documentation links point there cleanly without breaking local files.
- **`AC-R03` (Full History Purge)**: `git filter-repo --invert-paths --path reference` removes every historical object/commit entry under `reference/` across `main` and release tags (`v0.1.0`, `v0.2.0`, `v0.3.0`) so `git log --all -- reference/` and `git ls-files reference/` are both empty.
- **`AC-R04` (Local & CI Guardrails)**: `.github/workflows/devsecops.yml` (`fetch-depth: 0`) enforces empty `git ls-files reference/` and empty `git log HEAD -- reference/`, while `.githooks/pre-commit` (`scripts/install-git-hooks.ps1`) rejects staging `reference/` locally even under `git add -f`.
- **`AC-R05` (Zero Regression & Clean Push)**: Local automated suites (`ruff`, `pytest`, `cargo test --workspace`, `npm typecheck/test/build`), local `reference/` preservation check, and GitHub Actions `DevSecOps Guard & CI Verification` pass after history rewrite and push.