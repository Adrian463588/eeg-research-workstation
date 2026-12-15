import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const desktopDir = path.join(repoRoot, 'apps', 'desktop');
const manualDir = path.join(repoRoot, 'docs', 'manual');
const mdPath = path.join(manualDir, 'USER_MANUAL.md');
const pdfPath = path.join(manualDir, 'EEG_RESEARCH_WORKSTATION_USER_MANUAL.pdf');

const require = createRequire(path.join(desktopDir, 'package.json'));
const { chromium } = require('playwright');

function escapeHtml(str) {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function slugify(title) {
  return title
    .toLowerCase()
    .replace(/[`*_~()]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function formatInline(text) {
  let out = escapeHtml(text);
  // Inline code
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Markdown links
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  // Bold + italic
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

function markdownToHtml(md) {
  const lines = md.split(/\r?\n/);
  const blocks = [];
  let i = 0;
  let coverDone = false;

  while (i < lines.length) {
    const line = lines[i];

    // Skip the H1 title + metadata block because we generate an editorial cover page
    if (!coverDone && line.startsWith('# ')) {
      while (i < lines.length && lines[i].trim() !== '---') i++;
      if (i < lines.length && lines[i].trim() === '---') i++;
      coverDone = true;
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    if (line.trim() === '---') {
      blocks.push('<hr class="section-divider" />');
      i++;
      continue;
    }

    // Images: ![alt](screenshots/file.png)
    const imgMatch = line.match(/^!\[([^\]]*)\]\(([^)]+)\)\s*$/);
    if (imgMatch) {
      const alt = imgMatch[1];
      const rel = imgMatch[2];
      const absImg = path.resolve(manualDir, rel);
      const dataUri = fs.existsSync(absImg)
        ? `data:image/png;base64,${fs.readFileSync(absImg).toString('base64')}`
        : '';
      blocks.push(
        `<figure class="screenshot-fig">${
          dataUri ? `<img src="${dataUri}" alt="${escapeHtml(alt)}" />` : `<div class="missing-img">${escapeHtml(rel)}</div>`
        }<figcaption>${escapeHtml(alt)}</figcaption></figure>`,
      );
      i++;
      continue;
    }

    // Headings
    if (line.startsWith('## ')) {
      const title = line.slice(3).trim();
      const id = slugify(title);
      const isToc = id === 'table-of-contents';
      if (!isToc && !title.startsWith('1. ')) {
        blocks.push(`<h2 id="${id}">${formatInline(title)}</h2>`);
      } else {
        blocks.push(`<h2 id="${id}" class="${isToc ? 'toc-heading' : ''}">${formatInline(title)}</h2>`);
      }
      i++;
      continue;
    }
    if (line.startsWith('### ')) {
      const title = line.slice(4).trim();
      blocks.push(`<h3 id="${slugify(title)}">${formatInline(title)}</h3>`);
      i++;
      continue;
    }

    // Markdown table
    if (line.trim().startsWith('|') && i + 1 < lines.length && lines[i + 1].includes('---')) {
      const parseRow = (r) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      blocks.push(
        `<table><thead><tr>${headers.map((h) => `<th>${formatInline(h)}</th>`).join('')}</tr></thead><tbody>${rows
          .map((row) => `<tr>${row.map((c) => `<td>${formatInline(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table>`,
      );
      continue;
    }

    // Lists (unordered & ordered, including indented sub-items)
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items = [];
      const ordered = /^\s*\d+\.\s+/.test(line);
      while (i < lines.length && (/^\s*([-*]|\d+\.)\s+/.test(lines[i]) || /^\s{2,}[-*]\s+/.test(lines[i]))) {
        const cur = lines[i];
        const nested = /^\s{2,}[-*]\s+/.test(cur);
        const text = cur.replace(/^\s*([-*]|\d+\.)\s+/, '').trim();
        if (nested && items.length > 0) {
          items[items.length - 1].sub.push(text);
        } else {
          items.push({ text, sub: [] });
        }
        i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      const cls = items.length >= 14 && ordered ? ' class="toc-list"' : '';
      blocks.push(
        `<${tag}${cls}>${items
          .map(
            (it) =>
              `<li>${formatInline(it.text)}${
                it.sub.length ? `<ul>${it.sub.map((s) => `<li>${formatInline(s)}</li>`).join('')}</ul>` : ''
              }</li>`,
          )
          .join('')}</${tag}>`,
      );
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].startsWith('#') &&
      !lines[i].startsWith('![') &&
      lines[i].trim() !== '---' &&
      !(lines[i].trim().startsWith('|') && i + 1 < lines.length && lines[i + 1].includes('---')) &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(`<p>${formatInline(paraLines.join(' '))}</p>`);
  }

  return blocks.join('\n');
}

const markdown = fs.readFileSync(mdPath, 'utf-8');
const bodyHtml = markdownToHtml(markdown);

const fullHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>EEG Research Workstation v0.6.0 — User Manual</title>
<style>
  @page {
    size: A4;
    margin: 20mm 16mm 20mm 16mm;
  }
  @page :first {
    margin: 0;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    font-family: "Segoe UI", Inter, Arial, sans-serif;
    font-size: 10.2pt;
    line-height: 1.52;
    color: #1A1D24;
    background: #FFFFFF;
  }
  .cover {
    width: 210mm;
    height: 297mm;
    padding: 36mm 24mm 26mm 24mm;
    background: #0B0C0F;
    color: #F5F5F6;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    page-break-after: always;
  }
  .cover-badge {
    display: inline-block;
    border: 1px solid #C63338;
    background: #302024;
    color: #F36C70;
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 9.5pt;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .cover h1 {
    margin: 22px 0 12px 0;
    font-size: 31pt;
    line-height: 1.12;
    font-weight: 700;
    color: #FFFFFF;
  }
  .cover-sub {
    font-size: 13pt;
    color: #A5A8B1;
    max-width: 150mm;
    line-height: 1.5;
  }
  .cover-box {
    border: 1px solid #E0AF5A;
    background: #2E2618;
    color: #E0AF5A;
    padding: 14px 16px;
    border-radius: 8px;
    font-size: 9.5pt;
    font-weight: 600;
    margin-top: 24px;
  }
  .cover-meta {
    border-top: 1px solid #30333C;
    padding-top: 16px;
    font-size: 9.5pt;
    color: #A5A8B1;
    display: flex;
    justify-content: space-between;
  }
  .content {
    padding: 0;
  }
  h2 {
    margin: 18pt 0 7pt 0;
    padding-bottom: 4pt;
    border-bottom: 1.5px solid #C63338;
    font-size: 13.5pt;
    color: #111216;
    break-after: avoid;
    page-break-after: avoid;
  }
  h3 {
    margin: 11pt 0 5pt 0;
    font-size: 11pt;
    color: #202229;
    break-after: avoid;
    page-break-after: avoid;
  }
  p {
    margin: 0 0 7pt 0;
    text-align: left;
  }
  ul, ol {
    margin: 0 0 8pt 0;
    padding-left: 18pt;
  }
  li {
    margin-bottom: 3.5pt;
  }
  .toc-list {
    columns: 2;
    column-gap: 20pt;
    break-after: page;
    page-break-after: always;
  }
  a {
    color: #A8292E;
    text-decoration: none;
  }
  code {
    font-family: "Cascadia Mono", Consolas, monospace;
    font-size: 8.8pt;
    background: #F2F4F7;
    border: 1px solid #DCE1E8;
    padding: 1px 4px;
    border-radius: 4px;
    color: #111216;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 10pt 0 12pt 0;
    font-size: 8.8pt;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  th, td {
    border: 1px solid #D0D5DD;
    padding: 6pt 7pt;
    text-align: left;
    vertical-align: top;
  }
  th {
    background: #17191E;
    color: #FFFFFF;
    font-weight: 600;
  }
  tr:nth-child(even) td {
    background: #F9FAFB;
  }
  .screenshot-fig {
    margin: 10pt 0 13pt 0;
    padding: 8pt;
    border: 1px solid #D0D5DD;
    border-radius: 8px;
    background: #F8F9FB;
    break-inside: avoid;
    page-break-inside: avoid;
    text-align: center;
  }
  .screenshot-fig img {
    width: 100%;
    height: auto;
    max-height: 112mm;
    object-fit: contain;
    border-radius: 4px;
    border: 1px solid #30333C;
  }
  .screenshot-fig figcaption {
    margin-top: 5pt;
    font-size: 8.6pt;
    color: #475467;
    font-weight: 600;
  }
  hr.section-divider {
    border: none;
    border-top: 1px solid #E4E7EC;
    margin: 10pt 0;
  }
</style>
</head>
<body>
  <section class="cover">
    <div>
      <span class="cover-badge">Offline Research Documentation · v0.9.2</span>
      <h1>EEG Research Workstation<br/>User Manual</h1>
      <p class="cover-sub">
        Complete end-to-end reference for single-recording inspection, multi-participant Batch EEG processing, Research Workbench quality control, Excel Time Frame alignment, QEEG Brain Mapping, participant-level EDA &amp; ANOVA, leakage-free ML/ONNX modeling, and evidence-grounded AI interpretation on Windows 11 x64.
      </p>
      <div class="cover-box">
        RESEARCH CLASSIFICATION ONLY — NOT FOR CLINICAL OR MEDICAL DIAGNOSIS.<br/>
        All bundled workflows operate locally offline with SHA-256 provenance and explicit consent for optional cloud Ollama models.
      </div>
    </div>
    <div class="cover-meta">
      <span>Stack: Tauri v2 · React 19 · Rust · Python 3.12 / MNE / ORT</span>
      <span>Release v0.9.2 · GPL-3.0-only</span>
    </div>
  </section>
  <main class="content">
    ${bodyHtml}
  </main>
</body>
</html>`;

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(fullHtml, { waitUntil: 'networkidle' });
  await page.pdf({
    path: pdfPath,
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate:
      '<div style="font-size:8px;color:#667085;width:100%;padding:0 16mm;display:flex;justify-content:space-between;font-family:Segoe UI,Arial,sans-serif;"><span>EEG Research Workstation v0.9.2 — User Manual</span><span>Offline Non-Diagnostic Research Scope</span></div>',
    footerTemplate:
      '<div style="font-size:8px;color:#667085;width:100%;padding:0 16mm;display:flex;justify-content:space-between;font-family:Segoe UI,Arial,sans-serif;"><span>Local &amp; Confidential Research Use</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
    margin: { top: '20mm', bottom: '20mm', left: '16mm', right: '16mm' },
  });
  const stat = fs.statSync(pdfPath);
  console.log(`Generated ${pdfPath} (${(stat.size / 1024).toFixed(1)} KiB)`);
} finally {
  await browser.close();
}
