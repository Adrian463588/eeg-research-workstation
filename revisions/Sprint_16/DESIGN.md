# Sprint 16 Design System (`DESIGN.md`)

**Direction:** Professional Scientific Minimalism — restrained black-and-red desktop research instrument prioritizing EEG signals, spectral topographies, statistical clarity, and evidence-grounded AI interpretation over generic SaaS card walls.

## 1. Semantic Color Tokens (`apps/desktop/src/index.css`)

| Token | Dark Mode (Default) | Light Mode (`[data-theme="light"]`) | Contrast / Usage |
| --- | --- | --- | --- |
| `--bg-canvas` | `#101114` | `#F6F7F9` | Primary workspace canvas |
| `--bg-sidebar` | `#14161A` | `#EEF0F4` | Collapsible navigation rail (`216px` / `64px`) |
| `--bg-surface` | `#181A1E` | `#FFFFFF` | Primary panels, tables, plot frames |
| `--bg-surface-raised` | `#202329` | `#F1F3F6` | Secondary buttons, inputs, table headers |
| `--bg-hover` | `#282C34` | `#E6E9EF` | Interactive hover surface |
| `--border-default` | `#30343B` | `#D5DAE2` | Quiet 1px structural boundaries |
| `--border-strong` | `#454B57` | `#B5BDCB` | Active inputs and secondary controls |
| `--text-primary` | `#E9EAEC` | `#15181E` | Primary copy (`> 14:1` on canvas/surface) |
| `--text-secondary` | `#A5ABB5` | `#4E5664` | Supporting descriptions (`>= 6.5:1` on `#181A1E`) |
| `--text-muted` | `#8E95A2` | `#626B7A` | Captions and secondary timestamps (`>= 4.6:1`) |
| `--accent-primary` | `#CE3945` | `#C42F3B` | Brand accent, active nav indicator, primary CTA |
| `--accent-cta-hover` | `#DC4854` | `#B02530` | Primary CTA hover (`>= 4.7:1` with `#FFFFFF`) |
| `--focus-ring` | `#F25F63` | `#C42F3B` | `2px solid` `:focus-visible` ring (`2px` offset) |
| `--status-success` | `#45B692` | `#13795B` | Verified / pass status (always paired with icon/text) |
| `--status-warning` | `#E0AF5A` | `#9A6700` | Limitation / review status (always paired with icon/text) |
| `--status-error` | `#F36C70` | `#C62828` | Inline error state (always paired with icon/text) |

## 2. Typography & Spacing Scale
- **Font Stack:** `"Segoe UI", "Inter", system-ui, -apple-system, sans-serif`; tabular numerals (`.tnum`) on all measurements, frequencies, p-values, counts, and metrics; `"Cascadia Mono", Consolas, monospace` strictly inside collapsed technical details.
- **Type Hierarchy:**
  - Page Title (`h1`): `24px / 32px` (`1.5rem / 2rem`), Semibold (`600`), `-0.015em` tracking
  - Section Title (`h2`): `16px–18px / 24px`, Semibold (`600`)
  - Body: `14px / 20px`, Regular (`400`)
  - Caption / Metadata: `12px / 16px`, Regular/Medium (`400`–`500`)
- **Spacing & Controls:** `4px / 8px` rhythm; `16px–24px` content gaps; `36px–40px` standard buttons/inputs (`min-h-9` / `min-h-10`); `1px` crisp dividers instead of gratuitous shadows or gradients.

## 3. Interaction & Accessibility Contract
- **Navigation Shell:** Collapsible `216px` sidebar (`64px` icon rail on toggle or compact viewports); top bar contains only `Back`, context-scoped breadcrumb (recording filename shown only on single-recording screens), and active background job indicator. No global `Windows Offline` banner and no forced global checklist bar.
- **Hierarchy:** Exactly one primary `#CE3945` CTA per screen/task; secondary actions use neutral outline/ghost styles.
- **Progressive Disclosure:** Raw filesystem paths (`D:/...`), SHA-256 hashes, Parquet schema, filter/ICA fine-tuning, ONNX reference testing, and diagnostic bundles live inside clean expandable `<details>` sections or dedicated `Advanced` tabs.
- **Feedback:** Transient toast for noncritical success (`Statistics updated`, `Saved`); persistent inline actionable errors (`QCNotice` with collapsed `Technical details`); confirmation modals strictly for destructive actions (`Clear session`, `Delete`).
- **Accessibility & Motion:** WCAG 2.2 AA (`4.5:1` body text, `3:1` large/UI borders), full keyboard traversal, `:focus-visible`, `prefers-reduced-motion: reduce`, tested at `1024x768`, `1280x720`, `1366x768`, `1440x900`, `1920x1080`, and `100%/125%/150%` scaling.
- **Research Scope Consolidation:** Replace repeated yellow banners with one concise contextual limitation near AI interpretation, QEEG/statistics results, and exports: `Research interpretation, not a clinical diagnosis.`
