# Sprint 09 Risk Register

| Risk ID | Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|---|
| R9-01 | Tight CSS/DOM changes break existing `app.test.tsx` selectors (`getByRole('status')`, `getByRole('button')`, `<svg>` path assertions) | High | Medium | Preserve native `<button aria-pressed>` subtabs, keep single `role="status"` on `JobProgress`/Results, keep `SignalWaveformSvg` exact open `<path>` structure, run `npm test` after every batch. |
| R9-02 | Changing `#E5484D` breaks visual brand identity | Medium | Low | Keep `#E5484D` as brand accent, active rail bar, and chart highlight; reserve `#C63338` / `#D63E43` specifically for filled white-text CTA buttons to exceed `4.5:1` contrast. |
| R9-03 | `axe-core` / `@playwright/test` installation or Chromium launch issue offline | Medium | Low | Check local Playwright cache (`ms-playwright` already verified present); test `npm test:e2e` headless Chromium directly. |
| R9-04 | `tauri://drag-drop` payload differences between Tauri v2 dev/release or tests | Medium | Medium | Wrap Tauri drag-drop listener in defensive runtime check alongside standard HTML5 drag/drop handler with `dataTransfer.files` fallback. |
| R9-05 | Stale `Cargo.lock` with `--locked` after version bump to `0.5.0` | Medium | High | Run `cargo test --workspace` after editing `Cargo.toml` to refresh `Cargo.lock` cleanly, then re-verify with `cargo test --workspace --locked`. |
| R9-06 | Accidental commit of untracked PRD prompts, `data/`, `target/`, or `.tsbuildinfo` | High | Medium | Stage files explicitly by path, keep `.gitignore` intact, and run `sh scripts/check-git-hygiene.sh --staged` before committing. |
