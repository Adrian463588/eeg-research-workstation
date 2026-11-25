# Single Import UI/UX Hardening & Production Cleanliness

## 1. Context & Motivation

The Single Import screen previously accumulated developer testing utilities, stacked redundant warnings, and verbose technical registries that created visual noise and made the workstation feel like an unfinished prototype rather than a production research suite.

---

## 2. Key Hardening Actions

### 2.1 Elimination of Developer Testing Fixtures
The following three buttons were permanently removed from the production user interface:
1. `Generate Synthetic Sample (.edf)`
2. `Generate Synthetic Sample (.csv)`
3. `Test Unknown .dat Binary`

*Testing Continuity:* All negative proprietary binary checks and tabular CSV ingestion tests remain fully exercised in `tests/test_import.py` and `apps/desktop/src/__tests__/app.test.tsx` using authentic file paths and the production `Probe` button.

### 2.2 Header Mismatch Notice Consolidation
- Previously, two banners appeared on the same screen:
  - Banner 1: `EDF/BDF Header Record Count Notice (Non-Blocking)`
  - Banner 2: `Recording Header Notice`
- Both reported the same discrepancy (e.g. 698 declared records vs 632 available records).
- **Consolidated Notice:** A single non-blocking banner titled `Recording duration mismatch` now displays:
  > *"632 seconds are available from the 698 seconds declared in the file header. Review the incomplete recording before importing."*
- Stacking and visual clutter are eliminated.

### 2.3 Progressive Disclosure & Clean Information Hierarchy
- **Format Capability Registry:** Moved from an expansive permanent grid into a collapsible details disclosure.
- **Pre-Ingest SHA-256 & Staging Paths:** Encapsulated inside `Inspect File Details` to keep the primary import card focused on essential metadata: Participant Pseudonym, Consent Reference, Declared vs Available Duration, and Channel Count.
- **Card Naming:** Renamed from `Raw File Staging & Checksum Verification` to `Recording Details & Source Verification`.

---

## 3. Visual Prototype & Design Asset

The hardened screen is captured in:
- **FigCraft Design Document:** `design/single-import-redesign.figcraft`
- **Rendered High-Resolution Preview:** `design/exports/single-import-redesign.png`

---

## 4. Test Evidence

- **Unit Tests:** `apps/desktop/src/__tests__/single-import-redesign.test.tsx` verifies that:
  - Developer synthetic action buttons are completely absent from DOM.
  - Duration mismatch notices do not render multiple stacked banners.
  - Primary production `Validate & Import` action remains active.
