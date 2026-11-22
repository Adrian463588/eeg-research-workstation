# Sprint 10 Implementation Plan & Architecture Decisions

> Target version: `0.6.0`. Builds directly on hardened Sprint 09 (`v0.5.0`) architecture.

## 1. Architecture Decisions (ADRs)

### ADR-001: Sandboxed Workspace Link Discovery (`find_linked_research_workspaces` & `workspace_links.json`)
- **Context:** In v0.5.0, `BatchScreen` passed only `(result.path, review.sources)` to `ResearchWorkbenchScreen`, which placed users back onto empty `Create research workspace` / `Open research workspace` inputs even when a `research-*` workspace already existed (as shown in the user's `POST KONTROL\Research\research-f9943e713b2c` screenshots). Meanwhile, `001_init.sql` / `002_statistics_eda.sql` are guarded by `crates/core` schema tests.
- **Decision:** Keep SQLite schema untouched. Add Rust commands `find_linked_research_workspaces` and `register_workspace_link` in `apps/desktop/src-tauri/src/lib.rs`, storing non-sensitive batch-to-workspace mappings in `<workspace_root>/database/workspace_links.json` alongside on-disk discovery across `known_workspaces` (`localStorage`) and safe bounded sibling folders (`<batch_parent>/Research/research-*`, `<batch_grandparent>/Research/research-*`, `<batch_parent>/research-*`, `<workspace_root>/data/research-workspaces/research-*`), validating `workspace.json` + `research.sqlite` + `source_hashes.batch` SHA-256 parity and rejecting symlinks / `..` / UNC paths.
- **Consequences:** Single `VALID` workspace reopens in 1 click from `Continue Research`; `>1` prompts explicit selection; `MISSING` / `STALE` / `CORRUPT` enters explicit recovery with `default_destination` pre-filled (`../Research` when batch lives under `Output/`).

### ADR-002: Non-Modal Action-Driven Contextual Onboarding & Derived State Engine
- **Context:** Traditional product tours block interaction and go stale if UI elements move or hide.
- **Decision:** Implement `deriveWorkflowState` (`apps/desktop/src/lib/onboarding.ts`) consuming real React/backend state (SQLite sessions, batch outputs, workspace counts, timeline intervals, dataset snapshots, trained models), paired with a portal-rendered non-modal `AnchoredSpotlightPopover` (`--z-spotlight`), collapsible `DockableTaskChecklist`, inline `WelcomeGoalSelector`, and `ModalFrame`-based `OfflineHelpHub`. Target elements carry stable `data-onboarding-target` attributes; clicking the real target advances guidance only when backend state transitions succeed.

### ADR-003: Bundled Offline PDF Manual via Chromium Print + PdfCraft Verification
- **Context:** `reportlab`/`weasyprint`/`pypdf`/`fitz` are not installed in `python/eeg_worker/.venv`, whereas Playwright Chromium (`@playwright/test`) and ArtCraft `pdfcraft-cli` / MCP are available locally.
- **Decision:** Author `docs/manual/USER_MANUAL.md`, capture clean pseudonymized release-candidate screenshots into `docs/manual/screenshots/`, render `docs/manual/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf` deterministically via Playwright Chromium headless print (`scripts/build-user-manual-pdf.mjs`), verify every page using `pdfcraft`, and bundle the PDF via `tauri.conf.json` (`resources/docs/EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf`) + `scripts/package-windows.ps1`, exposed in-app via `get_user_manual_info` and `open_user_manual`.
