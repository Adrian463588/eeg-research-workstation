# Sprint 13 — UI/UX Hardening, Results-First Workspace & Progressive Onboarding

## 1. Executive Summary
Sprint 13 redesigned the QEEG interface into a Results-First Responsive Workspace, streamlined Single Import into a research-grade experience, and introduced contextual progressive onboarding.

---

## 2. Results-First Workspace Architecture

### 2.1 Viewport Budgeting (1280 × 720 Above-The-Fold)
- Prior to Sprint 13, the QEEG screen required extensive vertical scrolling past redundant data-source accordions and technical disclosures before topomaps became visible.
- The new architecture elevates `QeegTopomapStage` above the fold on standard 1280 × 720 displays.
- Key structural layers:
  1. **Compact Context Header**: Displays participant, session, format, duration, and sampling rate in a high-density status strip.
  2. **Single-Row Action Toolbar**: Holds Band Preset selector, Power Metric toggle (`Absolute`, `Relative`, `Log dB`), Color Scale mode (`Independent`, `Shared`), and the primary `Generate QEEG` action.
  3. **Collapsible Channel Selector Drawer**: Replaces bulky channel tables with a sliding drawer featuring region filters, search, and bulk toggles.
  4. **Immediate Topomap Stage**: Topomap figures, spatial mode pills, and channel power tables appear directly below the toolbar.

### 2.2 Stale Configuration & Synchronization Banner
- Whenever parameters change (e.g. toggling a channel, changing band preset, or adjusting time range), the figures enter a marked `stale` state.
- A high-contrast warning banner informs the researcher: `"Configuration changed since this figure was generated. Click Refresh Maps to update."`
- The `Refresh Maps` CTA triggers an immediate recalculation without disrupting existing review state.

---

## 3. Progressive Contextual Onboarding

### 3.1 Spotlight Flow
Using `AnchoredSpotlightPopover`, new researchers are guided through 3 non-intrusive steps:
1. **Target `qeeg-channels`**: Explains channel selection, regional filtering, and 3-mode spatial topographies.
2. **Target `qeeg-montage`**: Explains electrode coordinate verification, standard 10–20 proposals, and reviewer attribution.
3. **Target `qeeg-generate`**: Guides execution of Welch PSD and multi-band topomap rendering.

### 3.2 Dismissal & Privacy Persistence
- Researchers can click `"Got It"` or `"Dismiss"` at any time.
- State is persisted in `localStorage` under `eeg:onboarding:qeeg-guided-flow:dismissed`.
- Strictly adheres to Constitution Principle 3: no participant identifiers or EEG recording data are stored in onboarding keys.

---

## 4. Single Import UI/UX Hardening
- **Developer Test Buttons Eliminated**: Synthetic generators (`.edf`, `.csv`) and binary tester buttons have been decoupled from production views, preventing confusion for research participants and clinical operators.
- **De-duplicated Integrity Banners**: Replaced three overlapping header mismatch alerts with a single, clear `QCNotice` summarizing declared vs available durations and providing one-click access to partial import review.
- **Accessible Touch Targets**: All interactive elements meet WCAG 2.2 AA standards with $\ge 44\times 44$ px touch targets, high-contrast outlines (`focus-visible:outline-[#F25F63]`), and TalkBack screen reader labels.
