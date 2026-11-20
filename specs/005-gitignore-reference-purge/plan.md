# Implementation Plan (`005-gitignore-reference-purge`)

**Methodology**: Spec Kit + BMAD (`Analyst -> Architect -> Developer -> QA/DevSecOps`)

1. **Analyst Gate (Audit)**:
   - Enumerate all `git rev-list --objects --all` matching `reference/` and verify exact scope before rewriting history (`only reference/MANIFEST.md from 994cb1c; 0 third-party repo blobs`).
2. **Architect Gate (Exclusion & Guardrail Design)**:
   - Update `.gitignore` to ignore `reference/` and `/reference/` unconditionally.
   - Relocate tracked manifest to `docs/setup/reference-manifest.md` and update links in `SECURITY.md`, `docs/setup/*`, `openspec/specs/*`, `specs/verification.md`, and `docs/PROJECT-COMPLETION-REPORT.md`.
   - Harden `.github/workflows/devsecops.yml` (`fetch-depth: 0`, asserting empty `git ls-files reference/` and empty `git log HEAD -- reference/`) and add tracked local pre-commit hook `.githooks/pre-commit` + `scripts/install-git-hooks.ps1`.
3. **Developer Gate (Safe Mirror History Purge)**:
   - Run `git rm --cached reference/MANIFEST.md`, activate local `.githooks`, and commit SDD + hygiene changes on `main`.
   - Run `git filter-repo --invert-paths --path reference --force` inside an isolated temporary mirror clone so local `D:\SEMESTER13\EEGPROJECT\reference\` contents (`15` upstream clones + `Refrence1` + `MANIFEST.md`) stay untouched on disk.
   - Fetch purged `main` and rewritten tags `v0.1.0`, `v0.2.0`, `v0.3.0` back into the workspace (`git reset --hard`, preserving ignored local directories) and expire local pre-purge reflogs (`git reflog expire --expire=now --all && git gc --prune=now`).
4. **QA / DevSecOps Gate (Verification & Sync)**:
   - Verify `git ls-files reference/`, `git log --all -- reference/`, `git rev-list --objects --all | Select-String reference`, `git check-ignore -v reference reference/MANIFEST.md`, pre-commit hook rejection, and full Python/Rust/React test suites before and after force-pushing rewritten `main` + tags to `origin`, then watch GitHub CI green.