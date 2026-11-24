# Research & Architectural Tradeoffs: Sprint 14 Batch QEEG

## 1. Multi-Participant PDF Reporting
- **Option A**: Render HTML in headless Chromium via Puppeteer.
  - *Tradeoff*: Heavy dependency, requires browser installation, inconsistent pagination.
- **Option B (Selected)**: Matplotlib `matplotlib.backends.backend_pdf.PdfPages`.
  - *Rationale*: Native Python, zero new dependencies, vector quality, guaranteed 100% offline execution on Windows.

## 2. Cohort Grand-Average Calculation
- **Rule**: Never average RGB pixels of rendered PNG topomaps!
- **Method**: Compute channel-wise mean across participants:
  $$\bar{P}(c, b) = \frac{1}{N_c} \sum_{i=1}^{N_c} P_i(c, b)$$
  where $N_c$ is the count of participants with valid, artifact-free measurements at channel $c$ for band $b$.
- Then project the aggregated channel values $\bar{P}(c, b)$ using the standard 3-mode spatial topomap pipeline.

## 3. Data Integrity & Invariance
- Batch QEEG outputs must match single-recording QEEG outputs to 6 decimal places for identical inputs and filter settings.
