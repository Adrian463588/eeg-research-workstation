# Quality Gates: Sprint 14

1. **Gate 1: Single/Batch Parity**: $P_{\text{batch}}(c, b) = P_{\text{single}}(c, b)$ within numerical precision ($10^{-6}$).
2. **Gate 2: Non-Blocking Individual Failure**: A corrupted recording in a batch must transition to `FAILED` with explicit reason without terminating independent jobs.
3. **Gate 3: Offline Windows Packaging**: 0 network requests permitted. All binaries and python dependencies bundled.
4. **Gate 4: WCAG 2.2 AA Accessibility**: 0 critical/serious axe-core violations on Batch Results Explorer.
5. **Gate 5: Reproducibility**: Output directory contains `batch_qeeg_manifest.json` and software version hashes.
