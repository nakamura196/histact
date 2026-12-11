/**
 * Operation videos for the user manual (LOCAL DEMO ONLY, fictional data). No sound: captions only.
 *
 *   node scripts/manual/record-video.cjs features            # all feature videos (resets demo1 first)
 *   node scripts/manual/record-video.cjs story               # use case A, chapters 1–7 + 0-全体
 *   node scripts/manual/record-video.cjs usecase-b           # use case B
 *   node scripts/manual/record-video.cjs usecase-c           # use case C (digital history; seeds up to the script via CLI)
 *   node scripts/manual/record-video.cjs feature-03 feature-04   # single scripts, no reset
 *   node scripts/manual/record-video.cjs story --from=story-3      # resume: restore the data saved after story-2
 *
 * Scripts live in docs/manual/video/scripts/<name>.json:
 *   { output, title, setup: [actions], steps: [{ caption, actions, cut?, read?, captionTop? }] }
 * The caption is drawn in a large bar inside the page (the local ffmpeg has no drawtext),
 * together with a cursor and a click ripple. Each caption is shown for its reading time
 * (0.12 s per character, at least 2.5 s; 60 % before the step's actions, 40 % after) plus the actions. Steps with `cut: true` run
 * off camera: they are removed from the video (API calls that pre-create the repetitive
 * parts of the story). A script with `concat` joins other videos (same encoding).
 *
 * Series (SERIES below) reset the data first with scripts/manual/prepare-demo.zsh:
 *   features  → seeded demo project;  story, usecase-b, usecase-c → --empty (standard form settings only)
 * `env` is passed to prepare-demo.zsh (the project title); `seed` runs after it with a local API key.
 * URLs/IRIs saved on the way are kept in scripts/manual/.video-state.json.
 *
 * Requires: demo app :3901, mock RDM :4091 (see prepare-demo.zsh), /opt/homebrew/bin/ffmpeg, pngquant.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { P, PROJECT, REPO, BASE, IMG, launch, signIn, go, field } = require('./lib.cjs');

const FFMPEG = process.env.FFMPEG ?? '/opt/homebrew/bin/ffmpeg';
const FFPROBE = process.env.FFPROBE ?? '/opt/homebrew/bin/ffprobe';
const VIDEO_DIR = path.join(REPO, 'docs/manual/video');
const SCRIPT_DIR = path.join(VIDEO_DIR, 'scripts');
const WORK = path.join(REPO, 'scripts/manual/.video-work');
const STATE = path.join(__dirname, '.video-state.json');
const SEC_PER_CHAR = 0.12;
const MIN_READ = 2.5;
const PREFIX = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  prov: 'http://www.w3.org/ns/prov#',
  schema: 'http://schema.org/',
  dcterms: 'http://purl.org/dc/terms/',
  hisrepo: 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#',
};
const GRAPH = `https://api.rdm.nii.ac.jp/v2/nodes/${PROJECT}/`;

const SERIES = {
  features: { prepare: [], scripts: ['feature-01', 'feature-02', 'feature-03', 'feature-04', 'feature-05', 'feature-06', 'feature-07', 'feature-08', 'feature-09', 'feature-10', 'feature-11', 'feature-12'] },
  story: { prepare: ['--empty'], scripts: ['story-1', 'story-2', 'story-3', 'story-4', 'story-5', 'story-6', 'story-7', 'story-intro', 'story-0'] },
  'usecase-b': { prepare: ['--empty'], scripts: ['usecase-b'] },
  'usecase-c': {
    prepare: ['--empty'],
    env: { DEMO_PROJECT_TITLE: 'ローマ期碑文の人的ネットワーク（架空・デモ）' },
    // Everything up to the dataset and the script; the video enters the figure, interpretation and tracing on screen.
    seed: { cmd: ['zsh', 'scripts/demo/seed/seed-usecase-c.zsh', PROJECT], env: { SEED_UNTIL: 'script' } },
    scripts: ['usecase-c'],
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const duration = (file) => Number(execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim());
const expand = (value, vars) => (typeof value === 'string' ? value.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? vars[k] : `{${k}}`)) : value);
const curie = (s) => s.replace(/^(\w+):(?!\/\/)/, (m, p) => PREFIX[p] ?? m);
const readTime = (s) => s.read ?? Math.max(MIN_READ, [...s.caption.replace(/\s/g, '')].length * SEC_PER_CHAR);

// ---------------------------------------------------------------------------------------------
// API (off-camera preparation, terminal panels): a local key for demouser, revoked at the end.
// ---------------------------------------------------------------------------------------------
let apiKey = null;
function key() {
  if (!apiKey) apiKey = execFileSync('npm', ['run', '-s', 'dev:key', '--', PROJECT], { cwd: REPO, encoding: 'utf8', env: { ...process.env, DEV_USER_ID: 'demouser' } }).trim().split('\n').pop();
  return apiKey;
}
async function api(method, url, body) {
  const res = await fetch(`${BASE}/api/projects/${PROJECT}${url}`, {
    method,
    headers: { Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${JSON.stringify(json)}`);
  return json;
}
function valuesOf(values, vars) {
  const out = {};
  for (const [k, v] of Object.entries(values)) out[curie(k)] = (Array.isArray(v) ? v : [v]).map((x) => curie(expand(x, vars)));
  return out;
}
async function revokeKeys() {
  const cookie = execFileSync('npm', ['run', '-s', 'demo:cookie'], { cwd: REPO, encoding: 'utf8' }).trim();
  const h = { Cookie: `histact_session=${cookie}` };
  const j = await fetch(`${BASE}/api/api-keys`, { headers: h }).then((r) => r.json());
  await Promise.all((j.data ?? []).map((k) => fetch(`${BASE}/api/api-keys/${k.id}`, { method: 'DELETE', headers: h })));
}

// ---------------------------------------------------------------------------------------------
// Page helpers
// ---------------------------------------------------------------------------------------------
function locate(page, t, vars) {
  const root = t.within === 'dialog' ? page.getByRole('dialog') : t.within === 'main' ? page.locator('main') : page;
  let loc;
  if (t.field) loc = root.locator(field(curie(t.field), t.i ?? 0));
  else if (t.dataField) loc = root.locator(`[data-field="${curie(t.dataField)}"]`);
  else if (t.option) loc = root.getByRole('option').filter({ hasText: expand(t.option, vars) });
  else if (t.role) {
    const opts = { name: t.nameRe ? new RegExp(expand(t.nameRe, vars)) : expand(t.name, vars), exact: t.exact ?? !t.nameRe };
    loc = (Array.isArray(t.role) ? t.role : [t.role]).map((r) => root.getByRole(r, opts)).reduce((a, b) => a.or(b));
  } else if (t.placeholder) loc = root.getByPlaceholder(t.placeholder);
  else if (t.text) loc = root.getByText(expand(t.text, vars), { exact: t.exact ?? false });
  else if (t.css) loc = root.locator(t.css);
  else throw new Error(`bad target ${JSON.stringify(t)}`);
  if (t.hasText) loc = loc.filter({ hasText: expand(t.hasText, vars) });
  return t.nth === 'last' ? loc.last() : loc.nth(t.nth ?? 0);
}

/** `top`: show the caption at the top of the screen (e.g. over a dialog whose buttons sit at the bottom). */
async function setCaption(page, text, top = false) {
  await page.evaluate(({ t, top }) => {
    sessionStorage.setItem('hm-caption', t);
    sessionStorage.setItem('hm-caption-top', top ? '1' : '');
    const el = document.getElementById('hm-caption');
    if (el) {
      el.textContent = t;
      el.classList.toggle('hm-top', top);
    }
  }, { t: text, top });
}

/** Smoothly bring an element to a comfortable height (below the sticky bars, above the caption). */
async function bringIntoView(page, loc, offset = 260) {
  await loc.waitFor({ state: 'visible', timeout: 20000 });
  const moved = await loc.evaluate((node, off) => {
    const r = node.getBoundingClientRect();
    // Inside a dialog the window does not scroll: scroll the dialog's own content instead
    // (a tall kind chooser pushes the "登録して選ぶ" button to the bottom edge).
    if (node.closest('[role=dialog]')) {
      if (r.bottom <= innerHeight - 40) return false;
      node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return true;
    }
    if (r.top >= 120 && r.bottom <= innerHeight - 170) return false;
    scrollTo({ top: Math.max(0, r.top + scrollY - off), behavior: 'smooth' });
    return true;
  }, offset);
  if (moved) await sleep(900);
}

async function moveTo(page, loc, offset) {
  await bringIntoView(page, loc, offset);
  const box = await loc.boundingBox();
  await page.mouse.move(box.x + Math.min(box.width / 2, 60), box.y + box.height / 2, { steps: 22 });
  await sleep(250);
}

/** In-page panels: title cards, sheet/CSV previews, a terminal (styles in lib.cjs). */
async function showPanel(page, html, kind) {
  await page.evaluate(({ html, kind }) => {
    document.getElementById('hm-panel')?.remove();
    const d = document.createElement('div');
    d.id = 'hm-panel';
    d.className = `hm-panel hm-panel-${kind}`;
    d.innerHTML = html;
    document.body.appendChild(d);
  }, { html, kind });
}
const hidePanel = (page) => page.evaluate(() => document.getElementById('hm-panel')?.remove());
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function tableHtml(title, rows, note) {
  const [head, ...body] = rows;
  return `<div class="hm-table-title">${esc(title)}</div><table><thead><tr>${head.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${body
    .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>${note ? `<div class="hm-panel-note">${esc(note)}</div>` : ''}`;
}

async function sheetRows(file, sheetName, maxRows, cols) {
  const ExcelJS = require(path.join(REPO, 'node_modules/exceljs'));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet(sheetName);
  const rows = [];
  ws.eachRow((row) => {
    if (rows.length >= maxRows) return;
    rows.push(cols.map((c) => {
      const v = row.getCell(c + 1).value;
      return v && typeof v === 'object' ? (v.text ?? v.result ?? '') : (v ?? '');
    }));
  });
  return rows;
}

function csvRows(file, maxRows, cols) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  return rows.map((r) => (cols ? cols.map((i) => r[i] ?? '') : r));
}

/** Screenshot for the manual, from a second (unrecorded) page at the same URL. */
let snapCtx = null;
async function snap(browser, page, a, vars) {
  if (!snapCtx) {
    snapCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', colorScheme: 'light' });
    await snapCtx.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const st = document.createElement('style');
        st.textContent = 'nextjs-portal{display:none!important}';
        document.head.appendChild(st);
      });
    });
    await signIn(snapCtx);
  }
  const p = await snapCtx.newPage();
  await p.goto(a.url ? BASE + expand(a.url, vars) : page.url(), { waitUntil: 'load' });
  await p.waitForTimeout(a.wait ?? 3000);
  for (const name of a.clickButtons ?? []) {
    await p.getByRole('button', { name, exact: true }).first().click();
    await p.waitForTimeout(1500);
  }
  if (a.select) {
    await p.getByRole('combobox').filter({ hasText: a.select.hasText }).first().selectOption({ label: a.select.label });
    await p.waitForTimeout(2000);
  }
  if (a.scrollText) {
    await p.getByText(a.scrollText, { exact: true }).first().evaluate((n, off) => scrollTo(0, n.getBoundingClientRect().top + scrollY - off), a.offset ?? 130);
    await p.waitForTimeout(600);
  }
  await p.mouse.move(1279, 799);
  const file = path.join(IMG, `${a.name}.png`);
  await p.screenshot({ path: file, fullPage: !!a.full });
  await p.close();
  execFileSync('pngquant', ['--force', '--ext', '.png', '--skip-if-larger', '--quality', '60-85', file]);
}

// ---------------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------------
async function run(ctx, a) {
  const { page, browser, vars, work } = ctx;
  const target = a.target ? locate(page, a.target, vars) : null;
  switch (a.do) {
    case 'goto':
      await go(page, expand(a.url, vars), a.wait ?? 2200);
      break;
    case 'reload':
      await page.reload({ waitUntil: 'load' });
      await sleep(a.wait ?? 2000);
      break;
    case 'click':
      // optional: skip when the element does not appear (e.g. a kind chooser shown only for some fields)
      if (a.optional && !(await target.waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false))) break;
      await moveTo(page, target, a.offset);
      await page.mouse.down();
      await sleep(90);
      await page.mouse.up();
      await sleep(a.wait ?? 900);
      break;
    case 'type':
      await moveTo(page, target, a.offset);
      await target.click();
      if (a.clear) await target.fill('');
      await page.keyboard.type(expand(a.text, vars), { delay: a.delay ?? 90 });
      await sleep(a.wait ?? 700);
      break;
    case 'press':
      await page.keyboard.press(a.key);
      await sleep(a.wait ?? 1500);
      break;
    case 'select':
      await moveTo(page, target, a.offset);
      await target.selectOption({ label: a.label });
      await sleep(a.wait ?? 1500);
      break;
    case 'check':
      await moveTo(page, target, a.offset);
      await target.check();
      await sleep(a.wait ?? 800);
      break;
    case 'upload':
      await target.setInputFiles(path.resolve(REPO, expand(a.file, vars)));
      await sleep(a.wait ?? 1000);
      break;
    case 'download': {
      await moveTo(page, target, a.offset);
      const [dl] = await Promise.all([
        page.waitForEvent('download'),
        (async () => { await page.mouse.down(); await sleep(90); await page.mouse.up(); })(),
      ]);
      const file = path.join(work, a.saveAs ?? dl.suggestedFilename());
      await dl.saveAs(file);
      if (a.as) vars[a.as] = file;
      await sleep(a.wait ?? 1000);
      break;
    }
    case 'scroll':
      if (target) await bringIntoView(page, target, a.offset ?? 160);
      else await page.evaluate((y) => scrollTo({ top: y, behavior: 'smooth' }), a.y ?? 0);
      await sleep(a.wait ?? 900);
      break;
    case 'hover':
      await moveTo(page, target, a.offset);
      await sleep(a.wait ?? 400);
      break;
    case 'wait':
      await sleep(a.ms);
      break;
    case 'waitUrl':
      await page.waitForURL(new RegExp(a.re), { timeout: 20000 });
      await sleep(a.wait ?? 1500);
      break;
    case 'saveUrl': {
      const pathname = new URL(page.url()).pathname.replace(/^\/(?!ja\/)/, '/ja/');
      vars[`${a.as}Path`] = pathname;
      vars[a.as] = GRAPH + pathname.replace(/^\/ja\/projects\/[^/]+\//, '');
      break;
    }
    case 'title': {
      await page.evaluate(() => { const c = document.getElementById('hm-caption'); if (c) c.style.visibility = 'hidden'; const k = document.getElementById('hm-cursor'); if (k) k.style.visibility = 'hidden'; });
      await showPanel(page, `<div class="hm-title-series">${esc(a.series ?? '')}</div><div class="hm-title-main">${esc(a.title)}</div><div class="hm-title-sub">${esc(a.subtitle ?? '')}</div>`, 'card');
      await sleep((a.seconds ?? 3.5) * 1000);
      await hidePanel(page);
      await page.evaluate(() => { const c = document.getElementById('hm-caption'); if (c) c.style.visibility = ''; const k = document.getElementById('hm-cursor'); if (k) k.style.visibility = ''; });
      break;
    }
    case 'sheet': {
      const rows = await sheetRows(path.resolve(REPO, expand(a.file, vars)), a.sheet, a.rows ?? 8, a.cols);
      await showPanel(page, tableHtml(a.title, rows, a.note), 'table');
      await sleep(a.wait ?? 500);
      break;
    }
    case 'csv': {
      const rows = csvRows(expand(a.file, vars), a.rows ?? 8, a.cols);
      await showPanel(page, tableHtml(a.title, rows, a.note), 'table');
      await sleep(a.wait ?? 500);
      break;
    }
    case 'terminal': {
      await showPanel(page, '<div class="hm-term-bar">ターミナル</div><div class="hm-term-body"></div>', 'terminal');
      for (const c of a.commands) {
        const html = `<div class="hm-cmd"><span class="hm-prompt">%</span> ${esc(c.show)}</div><pre>${esc(c._output)}</pre>`;
        await page.evaluate((h) => document.querySelector('#hm-panel .hm-term-body')?.insertAdjacentHTML('beforeend', h), html);
        await sleep(a.each ?? 3000);
      }
      break;
    }
    case 'logout':
      await ctx.page.context().clearCookies();
      break;
    case 'login':
      await signIn(ctx.page.context());
      break;
    case 'exec':
      execFileSync(a.cmd[0], a.cmd.slice(1).map((x) => expand(x, vars)), { cwd: REPO, stdio: 'inherit' });
      if (a.as) vars[a.as] = path.resolve(REPO, expand(a.value, vars));
      break;
    case 'hidePanel':
      await hidePanel(page);
      await sleep(a.wait ?? 300);
      break;
    case 'snap':
      await snap(browser, page, a, vars);
      break;
    case 'apiCreate': {
      const r = await api('POST', '/resources', { kind: a.kind, types: [curie(a.type)], values: valuesOf(a.values, vars) });
      if (a.as) vars[a.as] = r.resource.uri;
      break;
    }
    case 'apiUpdate': {
      const id = expand(a.id, vars).split('/').pop();
      const cur = await api('GET', `/resources/${id}`);
      await api('PUT', `/resources/${id}`, { version: cur.resource.version, values: valuesOf(a.values, vars) });
      break;
    }
    case 'apiFind': {
      const list = await api('GET', `/resources${a.kind ? `?kind=${a.kind}` : ''}`);
      const hit = list.data.find((r) => r.label === expand(a.label, vars));
      if (!hit) throw new Error(`apiFind: ${a.label} not found`);
      vars[a.as] = hit.uri;
      break;
    }
    default:
      throw new Error(`unknown action ${a.do}`);
  }
}

/** Run CLI commands for terminal panels before the recording starts (the output is shown later). */
function preflight(script) {
  for (const step of script.steps) {
    for (const a of step.actions ?? []) {
      if (a.do !== 'terminal') continue;
      for (const c of a.commands) {
        const r = require('child_process').spawnSync('npx', ['tsx', 'cli/hisrepo.ts', ...c.args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, HISREPO_URL: BASE, HISREPO_API_KEY: key() } });
        // Show the file name as typed, not the work directory the recorder writes to.
        const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/\S*\.video-work\//g, '');
        const lines = out.replace(/\s+$/, '').split('\n');
        const n = c.lines ?? 10;
        c._output = lines.slice(0, n).join('\n') + (lines.length > n ? '\n…' : '');
      }
    }
  }
}

async function record(name, vars) {
  const script = JSON.parse(fs.readFileSync(path.join(SCRIPT_DIR, `${name}.json`), 'utf8'));
  const work = path.join(WORK, name);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  if (script.concat) return concat(name, script);
  preflight(script);

  // Script options: viewport {width,height} in CSS pixels and scale (device pixels per CSS pixel).
  // HISREPO_VIDEO_SCALE overrides the scale (e.g. 1 for a quick draft of a 4K script).
  const scale = Number(process.env.HISREPO_VIDEO_SCALE) || script.scale || 1;
  const { browser, ctx: bctx, page, capture } = await launch({ video: work, viewport: script.viewport, scale });
  const ctx = { page, browser, vars, work };
  const t0 = Date.now();
  const now = () => (Date.now() - t0) / 1000;
  for (const a of script.setup ?? []) await run(ctx, a);
  const times = [];
  const cuts = [];
  for (const [i, s] of script.steps.entries()) {
    const start = now();
    if (s.cut) {
      for (const a of s.actions ?? []) await run(ctx, a);
      cuts.push([start, now()]);
      console.log(`  step ${i + 1}/${script.steps.length} (off camera ${(now() - start).toFixed(1)}s)`);
      continue;
    }
    if (s.caption !== undefined) await setCaption(page, s.caption, !!s.captionTop);
    // Most of the reading time comes before the action (the caption says what is about to happen),
    // the rest after it (so the result stays on screen with the caption).
    const before = s.actions?.length ? 0.6 : 1;
    if (s.caption) await sleep(Math.max(600, readTime(s) * before * 1000));
    for (const a of s.actions ?? []) await run(ctx, a);
    if (s.caption && before < 1) await sleep(readTime(s) * (1 - before) * 1000);
    times.push({ start, caption: s.caption });
    console.log(`  step ${i + 1}/${script.steps.length} at ${start.toFixed(1)}s ${(s.caption ?? '').replace(/\n/g, ' / ')}`);
  }
  await sleep(1000);
  const end = now();
  // The capture's time 0 is t0, the clock the step times above were read from.
  const recording = await capture.stop(t0, t0 + end * 1000, path.join(work, 'capture.mp4'));
  if (snapCtx) { await snapCtx.close(); snapCtx = null; }
  await bctx.close();
  await browser.close();

  // Keep [first step − 0.3 s, end] minus the off-camera steps. H.264, no audio track.
  const keep = [];
  let from = Math.max(0, (times[0]?.start ?? 0) - 0.3);
  for (const [a, b] of cuts) {
    if (a > from) keep.push([from, a]);
    from = Math.max(from, b + 0.2);
  }
  keep.push([from, end]);
  const expr = keep.map(([a, b]) => `between(t\\,${a.toFixed(2)}\\,${b.toFixed(2)})`).join('+');
  const out = path.join(VIDEO_DIR, script.output);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  execFileSync(FFMPEG, [
    '-y', '-v', 'error', '-i', recording, '-an',
    '-vf', `select=${expr},setpts=N/FRAME_RATE/TB,fps=25`,
    '-c:v', 'libx264', '-crf', String(script.crf ?? 28), '-preset', 'slow', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', out,
  ]);
  const shift = (t) => {
    let acc = 0;
    for (const [a, b] of keep) {
      if (t < a) return acc;
      if (t <= b) return acc + (t - a);
      acc += b - a;
    }
    return acc;
  };
  const info = { output: script.output, title: script.title, duration: duration(out), size: fs.statSync(out).size, steps: times.map((t) => ({ at: +shift(t.start).toFixed(1), caption: t.caption })) };
  fs.writeFileSync(path.join(work, 'info.json'), JSON.stringify(info, null, 2));
  console.log(`${script.output}: ${info.duration.toFixed(1)}s, ${(info.size / 1e6).toFixed(2)} MB`);
  return info;
}

/** A video made of other videos with the same encoding (e.g. the story's 0-全体). */
function concat(name, script) {
  const work = path.join(WORK, name);
  const list = path.join(work, 'list.txt');
  fs.writeFileSync(list, script.concat.map((p) => `file '${path.join(VIDEO_DIR, p).replace(/'/g, "'\\''")}'`).join('\n'));
  const out = path.join(VIDEO_DIR, script.output);
  // `crf` re-encodes the joined video (to keep a long one small); otherwise the parts are copied as they are.
  const codec = script.crf ? ['-c:v', 'libx264', '-crf', String(script.crf), '-preset', 'slow', '-pix_fmt', 'yuv420p', '-an'] : ['-c', 'copy'];
  execFileSync(FFMPEG, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, ...codec, '-movflags', '+faststart', out]);
  const info = { output: script.output, title: script.title, duration: duration(out), size: fs.statSync(out).size, parts: script.concat };
  fs.writeFileSync(path.join(work, 'info.json'), JSON.stringify(info, null, 2));
  console.log(`${script.output}: ${info.duration.toFixed(1)}s, ${(info.size / 1e6).toFixed(2)} MB (joined)`);
  return info;
}

(async () => {
  const args = process.argv.slice(2);
  fs.mkdirSync(WORK, { recursive: true });
  let vars = { ...(fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {}), P };
  for (const arg of args.filter((x) => !x.startsWith('--'))) {
    const series = SERIES[arg];
    if (series) {
      // Resuming (--from) starts from an empty project: the saved data already contains everything.
      const resuming = args.some((x) => x.startsWith('--from='));
      execFileSync('zsh', [path.join(__dirname, 'prepare-demo.zsh'), ...(resuming ? ['--empty'] : series.prepare)], { cwd: REPO, stdio: 'inherit', env: { ...process.env, ...series.env } });
      vars = { P };
      apiKey = null;
      if (series.seed && !resuming) {
        const seedLog = path.join(WORK, 'seed.log');
        execFileSync(series.seed.cmd[0], series.seed.cmd.slice(1), { cwd: REPO, stdio: 'inherit', env: { ...process.env, ...series.seed.env, HISREPO_URL: BASE, HISREPO_API_KEY: key(), SEED_LOG: seedLog } });
      }
    }
    let names = series ? series.scripts : [arg];
    // --from=<name>: continue a series from a chapter, restoring the data saved after the previous one
    const from = args.find((x) => x.startsWith('--from='))?.slice(7);
    if (series && from) {
      const i = names.indexOf(from);
      const prev = names[i - 1];
      const snapTtl = path.join(WORK, `snap-${prev}.ttl`);
      execFileSync('npx', ['tsx', 'cli/hisrepo.ts', 'rdf', 'import', PROJECT, snapTtl], { cwd: REPO, env: { ...process.env, HISREPO_URL: BASE, HISREPO_API_KEY: key() } });
      vars = JSON.parse(fs.readFileSync(path.join(WORK, `vars-${prev}.json`), 'utf8'));
      names = names.slice(i);
    }
    for (const name of names) {
      if (name.startsWith('--')) continue;
      console.log('== video', name);
      await record(name, vars);
      fs.writeFileSync(STATE, JSON.stringify(vars, null, 2));
      if (series) {
        fs.writeFileSync(path.join(WORK, `vars-${name}.json`), JSON.stringify(vars, null, 2));
        execFileSync('npx', ['tsx', 'cli/hisrepo.ts', 'rdf', 'export', PROJECT, '-o', path.join(WORK, `snap-${name}.ttl`)], { cwd: REPO, env: { ...process.env, HISREPO_URL: BASE, HISREPO_API_KEY: key() } });
      }
    }
  }
  if (apiKey) await revokeKeys();
})().catch(async (e) => {
  console.error(e);
  if (apiKey) await revokeKeys().catch(() => {});
  process.exit(1);
});
