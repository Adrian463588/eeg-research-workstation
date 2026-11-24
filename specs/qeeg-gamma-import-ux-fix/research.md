# Technical Research & Spike: QEEG Gamma Band & Single Import Hardening

## 1. Executive Summary

This research document consolidates empirical findings from:
1. Ground-truth spectral analysis on real EEG32 recordings (`0000815.BDF`, $f_s = 200\text{ Hz}$).
2. Clinical Contec EEG software display analysis from direct hardware photos (`media_1795536879189_a3b668e8.jpg`).
3. Single Import UI/UX audit identifying developer testing artifacts.

---

## 2. Gamma Band Spike & Ground Truth

### 2.1 Hardware Capabilities vs. Preprocessing Passband
- **Device Sampling Rate:** $f_s = 200\text{ Hz}$.
- **Nyquist Frequency:** $f_{\text{Nyq}} = 100\text{ Hz}$.
- **Physiological Potential:** The device hardware captures genuine signal up to $100\text{ Hz}$.
- **Clinical Display Finding:** Direct examination of the clinic/hospital EEG software running on the clinical laptop (`media_1795536879189_a3b668e8.jpg`) reveals that the native Contec clinical protocol computes 6 sub-bands:
  - **Delta:** 0.8–3.8 Hz
  - **Theta:** 4.0–7.8 Hz
  - **Alfa1:** 8.0–9.8 Hz
  - **Alfa2:** 10.0–12.8 Hz
  - **Beta1:** 13.0–19.8 Hz
  - **Beta2:** 20.0–30.0 Hz
  *Notice:* The clinical display terminates at 30.0 Hz and does not calculate Gamma.
- **Preprocessing Bottleneck:** To suppress 50 Hz line noise in Indonesia and Europe without notch-filter ringing, standard research preprocessing applies lowpass filter `h_freq: 40.0 Hz`.
- **The Conflict:** Standard Research 5-band requested Gamma at 30–45 Hz. Because $45.0 > 40.0\text{ Hz}$, the band ceiling exceeded the effective filter cutoff, correctly triggering `OUTSIDE_EFFECTIVE_PASSBAND`.

### 2.2 Numerical Welch PSD Power Integration
From `specs/qeeg-gamma-import-ux-fix/spike_gamma.py` on real `0000815.BDF`:
| Band / Range | Raw Signal Power | Cleaned (1–40 Hz) Power | Cleaned (1–45 Hz) Power | Ratio / Preservation |
|---|---|---|---|---|
| **30–40 Hz** | $0.7712\ \mu\text{V}^2$ | $0.7712\ \mu\text{V}^2$ | $0.7712\ \mu\text{V}^2$ | **100.0%** |
| **40–45 Hz** | $0.0689\ \mu\text{V}^2$ | $0.0461\ \mu\text{V}^2$ | $0.0689\ \mu\text{V}^2$ | **66.9%** (attenuated by 40 Hz roll-off) |
| **30–45 Hz** | $0.8401\ \mu\text{V}^2$ | $0.8173\ \mu\text{V}^2$ | $0.8401\ \mu\text{V}^2$ | 97.3% (partially attenuated) |

**Conclusion:**
- Computing 30–40 Hz (`Limited Gamma`) on 1–40 Hz cleaned data is 100% mathematically valid and identical to raw data.
- Computing full 30–45 Hz Gamma requires reprocessing with `h_freq: 45.0 Hz` (`gamma_45` preset), remaining 5 Hz below Indonesian 50 Hz power grid noise.

---

## 3. UI/UX Single Import Hardening

### 3.1 Developer Artifact Removal
In production, researchers should not be exposed to internal mock generators:
- `Generate Synthetic Sample (.edf)`: REMOVED
- `Generate Synthetic Sample (.csv)`: REMOVED
- `Test Unknown .dat Binary`: REMOVED
These fixtures remain isolated in automated test suites (`app.test.tsx`, `test_import.py`).

### 3.2 Notification Consolidation
- Previously, two duplicate warning cards (`EDF/BDF Header Record Count Notice` and `Recording Header Notice`) appeared simultaneously for whole-record mismatches.
- Consolidated into a single clean non-blocking banner: `Recording duration mismatch` (`"632 seconds are available from the 698 seconds declared in the file header. Review the incomplete recording before importing."`).

### 3.3 Progressive Disclosure
- Format Capability Registry moved into collapsible details.
- Technical hashes (SHA-256) and staging paths grouped under expandable `Inspect File Details`.
