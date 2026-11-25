# UI/UX & Anti-AI-Slop Audit: QEEG Brain Mapping

**Before Evidence:** `media_1795459150639_fc46a1a0.jpg` (top half), `media_1795459159078_3dad3407.png` (scrolled left form)

## 1. Identified Usability & Anti-AI-Slop Failures

1. **Cluttered, Overwhelming Form (`Analysis setup`):**
   - Rendered 3 equally prominent source buttons (`Use current cleaned recording`, `Open completed batch`, `Open Research Workspace`) stacked even when a single recording was already active.
   - Exposed an empty multi-line `Electrode aliases (optional)` textarea permanently in the primary flow.
   - Expanding `Welch and figure settings` revealed 16 numeric inputs (`Window`, `Overlap`, `FFT`, `Contours`, `Ref low/high`, 10 band edge inputs), pushing the primary `Generate QEEG` CTA off the bottom of a `1280×720` / `1440×900` window.
2. **Oversized Empty Result Area & Inverted Visual Hierarchy:**
   - Right-hand `Figures and channel power` left ~60% blank obsidian space (`media_1795459159078_3dad3407.png` right pane) while burying actual brain mapping below raw settings and debug identifiers (`Manifest SHA-256...`, `NUMERIC_ONLY`).
3. **Confusing Silent Validation & Stale State:**
   - Blank `Montage reviewer` threw an error only to a top-of-page `<p role="alert">` out of view when scrolled down, leaving previous `MONTAGE_REVIEW_REQUIRED` tables visible.
4. **Non-Interactive Static Topomap:**
   - Even when `MAPPED`, the previous result was a single static composite image (`preview.png`) with no band filter focus, no metric switcher (`Absolute / Relative / Log`), no interactive electrode marker/label/value overlays, no hover inspection, and no click-to-inspect measured electrode PSD.

## 2. Target 4-Section Guided Workspace

| Section | Layout Role | Shown Controls (Progressive Disclosure) |
| --- | --- | --- |
| **A. Data Source** | Top-left compact card | Shows active source badge + `Change source` button (hides redundant 3-button switcher once loaded), `Recording` select, optional `Condition` select, readiness metadata (`duration`, `passband`, `reference`), and `Open latest saved result` / multi-select comparison drawer for batch. |
| **B. Electrode & Montage Review** | Top-right compact card | Live counts (`Recognized`, `Valid scalp sites`, `Unmapped`), Montage source & review status, primary **`Review Electrode Mapping`** dialog button, 1-click **`Load reviewed standard 10–20 proposals`** shortcut when needed, inline reviewer attribution indicator, and `Open linked signal explorer`. |
| **C. Analysis Configuration** | Full-width compact bar | Primary row: `Band preset`, `Metric`, `Color scale`, `Time interval`, `Advanced Welch & figure settings` toggle, single crimson **`Generate QEEG`** button (with spinner & cancel), plus inline Stale Config banner if edited post-run. |
| **D. Brain Map Results** | Dominant full-width hero stage | Content-shaped skeleton when loading; interactive 5-band grid (`Delta | Theta | Alpha | Beta | Gamma`) with per-band/shared colorbars, `Markers / Labels / Values` toggles, hover telemetry bar, click-electrode measured PSD plot, export buttons (`PNG/SVG/PDF/CSV/Parquet`), and channel power table. |
