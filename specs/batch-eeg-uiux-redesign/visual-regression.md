# Visual Regression & Responsive Scaling Matrix

## Tested Desktop Viewports & Windows DPI Scales

| Matrix Case | Viewport / Scale | Sticky Stepper Safety | Table Overflow Behavior | Outcome & Evidence |
| --- | --- | --- | --- | --- |
| `VR-01` | `1280×720 @ 100%` | Sticky header sits above scroll content without overlap | Page `scrollWidth <= 1280` across Steps 1–5 | **PASS** (`batch-redesign.spec.ts` + Spotlight bounds verified in `sprint10-onboarding.spec.ts`) |
| `VR-02` | `1440×900 @ 100%` | Crisp single-row 5-step header (`stepperTop >= 0`) | All table columns + `"Unassigned"` Visit select unclipped; page overflow `false` (`scrollWidth: 1425..1440`) | **PASS** (`batch-redesign.spec.ts`, `after-batch-step1..5.png`, WebView2 CDP) |
| `VR-03` | `1920×1080 @ 100%` | Balanced full workspace layout | Zero empty void cards or horizontal overflow | **PASS** (`batch-redesign.spec.ts`) |
| `VR-04` | `1440×900 @ 125% DPI` (+ `1280×720 @ 125%` in shell suite) | No clipped step badges or action buttons | Horizontal table container scrolls locally, page `overflow-x: 0` | **PASS** (`batch-redesign.spec.ts` + `sprint09-uiux.spec.ts`) |
| `VR-05` | `1440×900 @ 150% DPI` (+ `1280×720 @ 150%` in shell suite) | Clean toolbar wrapping; tooltips/popovers clamped inside viewport | Page horizontal overflow `false`; focus rings verified | **PASS** (`batch-redesign.spec.ts` + `sprint09-uiux.spec.ts`) |

## Visual Asset Manifest
- **FigCraft Mockups:** `design/exports/batch-redesign-step1.png` .. `batch-redesign-step5.png` (Phase 2, inspected via `read_file`)
- **Playwright Live UI Captures:** `design/exports/after-batch-step1.png` .. `after-batch-step5.png` (Phase 4/5, `1440×900`, inspected via `read_file`)
