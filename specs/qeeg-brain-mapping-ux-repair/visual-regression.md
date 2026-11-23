# Visual Regression Ledger: QEEG Brain Mapping Redesign

| Viewport / Target | Scale | Focus Check | Before (`v0.8.0` Initial) | After (`qeeg-ux-redesign`) | Status |
| --- | --- | --- | --- | --- | --- |
| FigCraft Design Spec | `100%` | Auto-layout token parity, 4-section hierarchy, modal review dialog | N/A | [qeeg-brain-mapping-redesign.png](file:///d:/SEMESTER13/EEGPROJECT/design/exports/qeeg-brain-mapping-redesign.png) | `PASS` |
| `1280 × 720` Chromium | `100%` | Zero horizontal overflow, primary CTA visible without Welch clutter, WCAG AA | Overflows vertically; 16 Welch fields push CTA down | [qeeg-after-1280x720.png](file:///d:/SEMESTER13/EEGPROJECT/design/exports/qeeg-after-1280x720.png) | `PASS` |
| `1440 × 900` Chromium | `100%` | Hero 5-band grid (`Delta \| Theta \| Alpha \| Beta \| Gamma`), aligned colorbars | ~60% empty right void; `MONTAGE_REVIEW_REQUIRED` loop | [qeeg-after-1440x900.png](file:///d:/SEMESTER13/EEGPROJECT/design/exports/qeeg-after-1440x900.png) | `PASS` |
| `1920 × 1080` Chromium | `100%` | Wide grid symmetry & readability | Unbalanced spacing | Clean responsive grid, full section contrast | `PASS` |
| `1440 × 900` DPI Scaled | `125%` & `150%` | No clipped text, wrapped controls >=44px, keyboard focus rings visible | Clipped text and hidden CTAs | All controls accessible, 0 overflow, touch targets >=44px | `PASS` |
| Native Windows WebView2 (`0000815.BDF`) | Native DPI | Actual MNE Viridis topomaps + interactive electrode PSD + clean exclusion | `MONTAGE_REVIEW_REQUIRED` loop | [qeeg-native-815-grid.png](file:///d:/SEMESTER13/EEGPROJECT/design/exports/qeeg-native-815-grid.png), [qeeg-native-815-psd.png](file:///d:/SEMESTER13/EEGPROJECT/design/exports/qeeg-native-815-psd.png) | `PASS` |
