/**
 * Render docs/manual/README.md (with its images) to docs/manual/HistAct-manual.pdf (A4)
 * using headless Chrome.
 *
 *   node scripts/manual/md2pdf.cjs
 */
const fs = require('fs');
const path = require('path');
const { Remarkable } = require('remarkable');
// playwright-core is not a dependency of this repo; see lib.cjs.
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');

const REPO = path.resolve(__dirname, '../..');
const SRC = path.join(REPO, 'docs/manual/README.md');
const OUT = path.join(REPO, 'docs/manual/HistAct-manual.pdf');
const TITLE = 'HistAct 利用者マニュアル';

const CSS = `
@page { size: A4; margin: 16mm 15mm 18mm; }
:root { --ink:#1f2328; --soft:#57606a; --rule:#d0d7de; --accent:#1d4ed8; --wash:#f1f5f9; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif; color: var(--ink); font-size: 10.5pt; line-height: 1.8; margin: 0; }
h1 { font-size: 22pt; margin: 0 0 8pt; padding-bottom: 6pt; border-bottom: 3px solid var(--accent); }
h2 { font-size: 15pt; margin: 0 0 8pt; padding: 4pt 0 4pt 10pt; border-left: 6px solid var(--accent); background: var(--wash); break-before: page; break-after: avoid; }
h3 { font-size: 12pt; margin: 16pt 0 4pt; color: var(--accent); break-after: avoid; }
p, li { orphans: 3; widows: 3; }
ol, ul { padding-left: 1.6em; }
li { margin: 2pt 0; }
hr { display: none; }
strong { color: #b91c1c; }
code { font-family: Menlo, monospace; font-size: 8.8pt; background: var(--wash); padding: 0 3px; border-radius: 3px; overflow-wrap: anywhere; }
pre { background: #f6f8fa; border: 1px solid var(--rule); padding: 8pt; white-space: pre-wrap; font-size: 8.6pt; break-inside: avoid; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0 10pt; font-size: 9pt; }
tr { break-inside: avoid; }
th, td { border: 1px solid var(--rule); padding: 3pt 6pt; vertical-align: top; text-align: left; }
thead th { background: var(--wash); }
img { display: block; max-width: 92%; max-height: 105mm; margin: 6pt auto 10pt; border: 1px solid var(--rule); border-radius: 4px; break-inside: avoid; }
img[src$="05-source-detail-full.png"] { max-height: 235mm; }
a { color: var(--accent); text-decoration: none; }
.cover-note { color: var(--soft); font-size: 9pt; }
`;

/** GitHub-style heading ids, so the table of contents links work in the PDF too. */
const SLUG_JS = `
for (const h of document.querySelectorAll('h1,h2,h3')) {
  h.id = h.textContent.trim().toLowerCase().replace(/[^\\p{L}\\p{N}\\s-]/gu, '').replace(/\\s/g, '-');
}
// The first chapter follows the table of contents directly.
const first = document.querySelector('h2'); if (first) first.style.breakBefore = 'auto';
`;

(async () => {
  const md = new Remarkable('full', { html: false, typographer: false, breaks: false });
  const body = md.render(fs.readFileSync(SRC, 'utf8'));
  const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><base href="file://${path.dirname(SRC)}/"><title>${TITLE}</title><style>${CSS}</style></head><body>${body}<script>${SLUG_JS}</script></body></html>`;
  const tmp = path.join(__dirname, '.manual.html');
  fs.writeFileSync(tmp, html);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`file://${tmp}`, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.pdf({
    path: OUT,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: `<div style="font-size:7pt;color:#8c959f;width:100%;padding:0 15mm;text-align:right;font-family:Hiragino Sans">${TITLE}</div>`,
    footerTemplate: '<div style="font-size:7pt;color:#8c959f;width:100%;text-align:center;font-family:Hiragino Sans"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
  });
  await browser.close();
  fs.rmSync(tmp);
  console.log('wrote', path.relative(REPO, OUT), fs.statSync(OUT).size, 'bytes');
})();
