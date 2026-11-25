# UI/UX Audit: Single Import & QEEG Gamma Hardening

**Document:** `specs/qeeg-gamma-import-ux-fix/uiux-audit.md`  

---

## 1. Single Import: Before vs After

| UI Element | Current (Before) | Redesigned (After) | UX Principle / Rationale |
| --- | --- | --- | --- |
| **Developer Actions** | 3 buttons in header (`Generate Synthetic Sample (.edf)`, `Generate Synthetic Sample (.csv)`, `Test Unknown .dat Binary`) | **Completely Removed** from production UI. | Anti-AI-slop. Production software should look like a rigorous scientific instrument, not a test harness. |
| **Header Warnings** | Duplicate stacked warnings for header record count mismatch (Notice 1 + Notice 2). | **Consolidated Single Warning:** `Recording duration mismatch` showing available vs declared duration and clear action. | Hick's Law & Cognitive Load reduction. Prevents alert fatigue. |
| **File Staging / Paths** | Two wide text inputs exposing raw folder paths, candidate names, and separate "Probe" button. | **Unified File Card:** Drop zone or single browse action with automatic probing upon selection. | Interaction cost reduction. Eliminates redundant manual "Probe" click. |
| **Technical Checksums** | SHA-256 digest and low-level record counts exposed permanently in main view. | **Progressive Disclosure:** Moved into an expandable `Inspect File Details` section. | Keeps primary focus on valid recording metadata (channels, sampling rate, duration). |
| **Format Registry** | Large card displaying 6 capability pills across the bottom. | **Moved to Help / Collapsible Details:** Accessible when needed, but doesn't take up 25% of the viewport. | Clean visual hierarchy. |

---

## 2. QEEG Gamma Card: Before vs After

| UI State | Current (Before) | Redesigned (After) | UX Principle / Rationale |
| --- | --- | --- | --- |
| **Gamma Card (when cleaned passband is 1–40 Hz)** | Large dark empty box with static text: `Gamma 30–45 Hz — Unavailable. Exceeds cleaned passband (1–40 Hz) or insufficient valid Welch windows.` | **Actionable Diagnostic Card:**<br>1. Title: `Gamma · 30–45 Hz`<br>2. Status Badge: `Limited by recording bandwidth`<br>3. Diagnostic values: Requested ($30–45\text{ Hz}$), Validated ($30–40\text{ Hz}$)<br>4. Primary Action: `Use Limited Gamma (30–40 Hz)` button (switches band and renders topomap immediately)<br>5. Secondary Action: `Reprocess for Gamma (1–45 Hz)` button<br>6. Tertiary Action: `Inspect Spectrum` button. | Actionability over passive failure. Gives the researcher immediate control based on real physics. |
| **Limited Gamma Card (when active)** | N/A (Not supported). | **Full Authentic Topomap:** Renders an authentic MNE topomap for $30.0 - 40.0\text{ Hz}$ with its own scientific Viridis colorbar, electrode markers, and power readouts. | Scientific truth without sacrificing visualization. |
