# Specification: QEEG Gamma Band Recovery & Single Import UI/UX Hardening

**Feature ID:** `SPEC-QEEG-GAMMA-IMPORT-UX-2026-11`  
**Status:** In Progress / Spec-Driven Implementation  
**Methodology:** GitHub Spec Kit & BMAD Phased Gates  
**Root Path:** `D:\SEMESTER13\EEGPROJECT`  

---

## 1. Background & Problem Statement

### 1.1 QEEG Gamma Band Issue
In QEEG Brain Mapping, the `Gamma (30–45 Hz)` topomap consistently shows `Unavailable` because the default cleaning pipeline filters data to $1 - 40\text{ Hz}$. Standard 30–45 Hz requests exceed the $40\text{ Hz}$ lowpass ceiling. Rather than offering actionable recovery, the UI renders an uninformative placeholder card.

### 1.2 Single Import Usability & Clutter
The Single Import screen currently contains developer test actions (`Generate Synthetic Sample (.edf)`, `Generate Synthetic Sample (.csv)`, `Test Unknown .dat Binary`), duplicate header record count warning banners, an overly complex two-column technical layout, and exposed technical metadata that distract researchers from the core workflow of selecting, validating, and importing raw EEG recordings.

---

## 2. Requirements & User Stories

### 2.1 QEEG Gamma Eligibility & Solutions (`QEEG-GAMMA-*`)

- **`QEEG-GAMMA-01`: Explicit Band Eligibility Diagnostics**
  - The QEEG service MUST assess every requested frequency band against recording properties: Nyquist frequency, effective cleaned passband (`[highpass, lowpass]`), and available Welch window count.
  - The status MUST be one of:
    - `AVAILABLE`: Band entirely within passband, sufficient valid windows.
    - `LIMITED_BANDWIDTH`: Band lower bound is within passband, but upper bound exceeds passband ceiling (e.g., $30 - 45\text{ Hz}$ requested on $1 - 40\text{ Hz}$ data).
    - `OUTSIDE_EFFECTIVE_PASSBAND`: Band entirely outside passband.
    - `INSUFFICIENT_VALID_WINDOWS`: Usable Welch windows count is 0.
    - `NYQUIST_LIMIT`: Requested upper frequency exceeds $f_{\text{Nyq}} = f_s / 2$.
  - The response MUST return: `requested_range`, `validated_range`, `reason`, and `suggested_actions`.

- **`QEEG-GAMMA-02`: Scientifically Valid Limited Gamma (30–40 Hz)**
  - When data has a $40\text{ Hz}$ ceiling, the system MUST support an explicit `Limited Gamma (30–40 Hz)` band.
  - It MUST integrate power strictly over $30.0 - 40.0\text{ Hz}$ using unattenuated frequency bins.
  - It MUST compute accurate absolute power ($\mu\text{V}^2$), relative power ($\%$), and log power ($\text{dB}$).
  - It MUST render an authentic MNE topomap labeled `Limited Gamma · 30–40 Hz`.
  - It MUST NEVER represent Limited Gamma as full 30–45 Hz Gamma.

- **`QEEG-GAMMA-03`: Gamma-Compatible Reprocessing Flow**
  - When raw EEG supports $> 45\text{ Hz}$ (e.g. $f_s = 200\text{ Hz}$), the system MUST allow reprocessing the immutable raw file with a `Gamma-Compatible (1–45 Hz)` filter preset.
  - When reprocessed, `effective_passband_hz` becomes `[1.0, 45.0]`, allowing full standard Gamma ($30 - 45\text{ Hz}$) to be evaluated and rendered.

- **`QEEG-GAMMA-04`: Actionable Unavailable Card in Topomap Grid**
  - When Gamma is unavailable due to `LIMITED_BANDWIDTH`, the card MUST NOT be an empty void.
  - It MUST display:
    - Title: `Gamma · 30–45 Hz`
    - Badge: `Limited by recording bandwidth`
    - Diagnostic info: Requested ($30–45\text{ Hz}$), Validated ($30–40\text{ Hz}$), Reason (`Cleaned passband ceiling is 40.0 Hz`).
    - Actionable CTA button: `Use Limited Gamma (30–40 Hz)` to switch preset and render immediately.
    - Actionable button: `Reprocess for Gamma (1–45 Hz)` to open Preprocessing.
    - Actionable button: `Inspect Spectrum` to view measured Welch PSD.

---

### 2.2 Single Import Production Hardening (`IMPORT-UX-*`)

- **`IMPORT-UX-01`: Remove Developer Test Buttons from Production UI**
  - The buttons `Generate Synthetic Sample (.edf)`, `Generate Synthetic Sample (.csv)`, and `Test Unknown .dat Binary` MUST be removed from the production `ImportOverviewScreens.tsx`.
  - Synthetic data generation backend commands MUST remain intact for isolated test harnesses, but MUST NOT be presented to researchers on the ingest screen.

- **`IMPORT-UX-02`: Consolidate Duplicate Header Warnings**
  - Multiple redundant warnings for header record count mismatch (e.g., 698 declared vs 632 complete payload records) MUST be consolidated into a single actionable `QCNotice`:
    - Title: `Recording duration mismatch`
    - Detail: `"632 seconds are available from the 698 seconds declared in the file header. Review the incomplete recording before importing."`
  - Duplicate identical notices MUST be suppressed.

- **`IMPORT-UX-03`: Progressive Disclosure & Clean Visual Hierarchy**
  - Page header: Clean `Import EEG Recording` without developer secondary actions.
  - Collapsible/compact onboarding guide.
  - Large drop zone with immediate auto-probe on file selection/drop.
  - Validated recording summary card with clean channel/sampling/duration chip.
  - Expandable `Inspect File Details` details element holding technical items: full source path, pre-ingest SHA-256 digest, record counts, and immutability lock status.
  - Move format capability registry into a Help/documentation popover or collapsible section.

- **`IMPORT-UX-04`: Accessibility & Performance**
  - WCAG 2.2 AA compliant focus rings, keyboard navigation (Escape, Enter, Tab).
  - Minimum touch/click targets $\ge 44\times 44\text{px}$.
  - Zero layout shift during file probing.
