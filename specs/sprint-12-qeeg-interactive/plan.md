# Implementation plan

- Extend the existing importer with bounded binary header validation before tolerant MNE readers. Recheck registered single originals before QEEG. Keep researchers' files unmodified.
- Keep MNE Welch and the existing retained/rejected-span contract. Review spatial aliases without changing recorded channel labels or references. Limit rendering to a verified subset and keep its exact values in the manifest.
- Reuse QEEG job IPC and make display windows bounded. Bind selection and result by request generation, persist analysis settings and sample bounds, and export the density separately from integrated power.
- Keep the desktop shell and black/red tokens. Give the waveform most of the space. Put a compact channel filter beside it and the interval results below it at narrower widths. Show a single time axis and an explicit updating state. Put advanced display settings in disclosure controls.
- Validate with independent fixtures before versioning, packaging and scoped Git staging. Sprint 11 is the branch parent. All work stays in the original checkout.
