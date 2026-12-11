/**
 * Shared helpers for the user manual screenshots and operation videos.
 * LOCAL DEMO ONLY: drives the offline demo app (fictional project demo1).
 *
 * - Screenshots: `mark()` draws a red rounded box in the page itself (an injected
 *   overlay) before the screenshot, so images are never edited afterwards.
 * - Videos (no sound): an injected caption bar, a visible cursor and a click ripple,
 *   because the local ffmpeg has no drawtext/subtitles filters.
 */
// playwright-core is not a dependency of this repo. Point PLAYWRIGHT_CORE at an install of it
// (with chromium and ffmpeg installed for Playwright), e.g. <dir>/node_modules/playwright-core.
const PW = process.env.PLAYWRIGHT_CORE ?? 'playwright-core';
const { chromium } = require(PW);
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '../..');
const BASE = process.env.HISREPO_URL ?? 'http://localhost:3901';
// HISREPO_PROJECT: record another local project (e.g. a case imported under a zz id). Default: the demo project.
const PROJECT = process.env.HISREPO_PROJECT ?? 'demo1';
const P = `/ja/projects/${PROJECT}`;
// HISREPO_LOGIN=dev: the React app with the local worker (scripts/dev/worker-dev.zsh) signs in through
// /api/auth/dev-login instead of the Next app's session cookie (npm run demo:cookie).
const DEV_LOGIN = process.env.HISREPO_LOGIN === 'dev';

function sessionCookie() {
  return execFileSync('npm', ['run', '-s', 'demo:cookie'], { cwd: REPO, encoding: 'utf8' }).trim();
}

/** Runs in every document: hides the dev-server badge, keeps caption + cursor across navigations. */
const INIT = () => {
  const css = `
    nextjs-portal, [data-nextjs-toast], #__next-build-watcher { display: none !important; }
    .hm-mark { position: absolute; z-index: 2147483000; pointer-events: none; border: 4px solid #e0162b;
      border-radius: 14px; box-shadow: 0 0 0 2px rgba(255,255,255,.9), 0 2px 10px rgba(224,22,43,.35); }
    .hm-mark-label { position: absolute; left: -4px; top: -34px; background: #e0162b; color: #fff; font: 700 15px/1 "Hiragino Sans", sans-serif;
      padding: 7px 10px; border-radius: 8px; white-space: nowrap; }
    #hm-caption { position: fixed; left: 50%; bottom: 22px; transform: translateX(-50%); z-index: 2147483600; pointer-events: none;
      max-width: 1180px; width: max-content; background: rgba(17,24,39,.9); color: #fff; font: 600 27px/1.45 "Hiragino Sans", "Hiragino Kaku Gothic ProN", sans-serif;
      padding: 14px 28px; border-radius: 14px; text-align: center; letter-spacing: .02em; white-space: pre-line; box-shadow: 0 6px 24px rgba(0,0,0,.25);
      text-wrap: balance; word-break: auto-phrase; }
    /* long lines: balanced, broken between Japanese phrases (not before the last character) */
    #hm-caption.hm-top { bottom: auto; top: 22px; }
    #hm-caption:empty { display: none; }
    #hm-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none; width: 30px; height: 30px; transform: translate(-3px,-2px); }
    .hm-ripple { position: fixed; z-index: 2147483646; pointer-events: none; width: 20px; height: 20px; margin: -10px 0 0 -10px; border-radius: 50%;
      border: 4px solid #e0162b; background: rgba(224,22,43,.25); animation: hm-ripple .7s ease-out forwards; }
    @keyframes hm-ripple { from { transform: scale(.6); opacity: 1; } to { transform: scale(3.6); opacity: 0; } }
    .hm-panel { position: fixed; z-index: 2147483500; pointer-events: none; font-family: "Hiragino Sans", "Hiragino Kaku Gothic ProN", sans-serif; }
    .hm-panel-card { left: 0; top: 0; width: 100vw; height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center;
      background: linear-gradient(135deg, #1e3a8a, #312e81); color: #fff; text-align: center; padding: 0 60px; box-sizing: border-box; }
    .hm-title-series { font-size: 24px; opacity: .8; margin-bottom: 18px; letter-spacing: .08em; }
    .hm-title-main { font-size: 58px; font-weight: 700; line-height: 1.3; }
    .hm-title-sub { font-size: 26px; margin-top: 22px; opacity: .92; line-height: 1.6; white-space: pre-line; }
    .hm-panel-table { left: 50%; top: 120px; transform: translateX(-50%); width: 1180px; max-height: 520px; overflow: hidden; background: #fff; color: #111;
      border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.35); border: 1px solid #cbd5e1; padding: 14px 18px; box-sizing: border-box; }
    .hm-panel-table .hm-table-title { color: #166534; font: 700 18px/1.4 "Hiragino Sans", sans-serif; margin-bottom: 8px; }
    .hm-panel-table table { border-collapse: collapse; width: 100%; font-size: 15px; }
    .hm-panel-table th { background: #dcfce7; border: 1px solid #94a3b8; padding: 5px 8px; text-align: left; white-space: nowrap; }
    .hm-panel-table td { border: 1px solid #cbd5e1; padding: 5px 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 330px; }
    .hm-panel-note { margin-top: 8px; color: #475569; font-size: 14px; }
    .hm-panel-terminal { left: 50%; top: 80px; transform: translateX(-50%); width: 1100px; max-height: 585px; overflow: hidden; background: #0f172a; color: #e2e8f0;
      border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.45); font-family: Menlo, monospace; }
    .hm-term-bar { background: #334155; color: #cbd5e1; font: 600 14px/1 "Hiragino Sans", sans-serif; padding: 9px 14px; }
    .hm-term-body { padding: 10px 18px; font-size: 14px; line-height: 1.42; }
    .hm-term-body .hm-cmd { color: #fde68a; margin-top: 6px; }
    .hm-term-body .hm-prompt { color: #86efac; }
    .hm-term-body pre { margin: 2px 0 8px; white-space: pre-wrap; font: inherit; color: #e2e8f0; }
  `;
  const install = () => {
    if (document.getElementById('hm-style')) return;
    const st = document.createElement('style');
    st.id = 'hm-style';
    st.textContent = css;
    document.head.appendChild(st);
    if (window.__hmVideo) {
      const cap = document.createElement('div');
      cap.id = 'hm-caption';
      cap.textContent = sessionStorage.getItem('hm-caption') ?? '';
      cap.lang = 'ja';
      if (sessionStorage.getItem('hm-caption-top') === '1') cap.classList.add('hm-top');
      document.body.appendChild(cap);
      const cur = document.createElement('div');
      cur.id = 'hm-cursor';
      cur.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30"><path d="M3 2l7.5 19 2.6-7.9L21 10.5z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      const pos = JSON.parse(sessionStorage.getItem('hm-cursor') ?? '[640,400]');
      cur.style.left = pos[0] + 'px';
      cur.style.top = pos[1] + 'px';
      document.body.appendChild(cur);
      addEventListener('mousemove', (e) => {
        cur.style.left = e.clientX + 'px';
        cur.style.top = e.clientY + 'px';
        sessionStorage.setItem('hm-cursor', JSON.stringify([e.clientX, e.clientY]));
      }, true);
      addEventListener('mousedown', (e) => {
        const r = document.createElement('div');
        r.className = 'hm-ripple';
        r.style.left = e.clientX + 'px';
        r.style.top = e.clientY + 'px';
        document.body.appendChild(r);
        setTimeout(() => r.remove(), 800);
      }, true);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
  // Next.js re-renders <body> children on client navigation only inside its root, so the overlay stays; re-check anyway.
  setInterval(install, 500);
};

/** Sign a browser context in as the demo user (see HISREPO_LOGIN above). */
async function signIn(ctx) {
  if (!DEV_LOGIN) return ctx.addCookies([{ name: 'histact_session', value: sessionCookie(), domain: 'localhost', path: '/' }]);
  const res = await ctx.request.get(`${BASE}/api/auth/dev-login?callbackUrl=/`, { maxRedirects: 0 });
  if (res.status() !== 302) throw new Error(`dev-login: ${res.status()} (is the worker running with DEV_LOGIN=1?)`);
}

/**
 * Open a browser signed in as the demo user.
 * video: a folder to record into. viewport / scale: page size in CSS pixels and the device pixel ratio
 * (1280×720 at 3 records 3840×2160; the page lays out as at 1280×720, only sharper).
 * Returns { browser, ctx, page, capture } — capture (when recording) is the screencast below.
 */
async function launch({ video = null, cookie = true, viewport = { width: 1280, height: 800 }, scale = 1 } = {}) {
  // Headless Chromium ignores the context's deviceScaleFactor for what it paints unless forced here.
  const browser = await chromium.launch({ headless: true, args: scale !== 1 ? [`--force-device-scale-factor=${scale}`] : [] });
  const ctx = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    colorScheme: 'light',
    acceptDownloads: true,
  });
  if (video) await ctx.addInitScript(() => { window.__hmVideo = true; });
  await ctx.addInitScript(INIT);
  // Light theme and 詳しい表示 off, whatever the browser profile had.
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('theme', 'light');
      for (const k of Object.keys(localStorage)) if (/advanced/i.test(k)) localStorage.removeItem(k);
    } catch {}
  });
  if (cookie) await signIn(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const capture = video ? await startCapture(ctx, page, video, { width: viewport.width * scale, height: viewport.height * scale }) : null;
  return { browser, ctx, page, capture };
}

/**
 * Record the page through Chrome's screencast instead of Playwright's recordVideo, for two reasons
 * (2026-12-10, found while recording a 4K demo video):
 * - Playwright encodes VP8 at a fixed 1 Mbit/s, too little for 4K: text turns to blocks.
 * - Its video starts at its own first frame, not at our clock, so captions burned in by the steps came
 *   0.5–0.8 s before the times record-video.cjs wrote down, and narrate-video.cjs then showed the
 *   next caption while the previous sentence was still being spoken.
 * Each screencast frame carries its wall-clock time (seconds, the same clock as Date.now()), so the
 * video below starts exactly at `t0` and the step times line up with it.
 */
async function startCapture(ctx, page, dir, size) {
  const frameDir = path.join(dir, 'frames');
  fs.mkdirSync(frameDir, { recursive: true });
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  const writes = [];
  cdp.on('Page.screencastFrame', (f) => {
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    const file = path.join(frameDir, `${String(frames.length).padStart(6, '0')}.jpg`);
    frames.push({ file, ts: f.metadata.timestamp });
    writes.push(fs.promises.writeFile(file, Buffer.from(f.data, 'base64')));
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: size.width, maxHeight: size.height });
  return {
    /** Stop and write `out`: 25 fps, time 0 = t0Ms (Date.now() milliseconds), until endMs. */
    async stop(t0Ms, endMs, out) {
      await cdp.send('Page.stopScreencast').catch(() => {});
      await Promise.all(writes);
      const t0 = t0Ms / 1000;
      const end = endMs / 1000;
      // The frame showing at t0 is the last one before it (the screencast sends frames only on change).
      const startIdx = Math.max(0, frames.findIndex((f) => f.ts > t0) - 1);
      const used = (frames.findIndex((f) => f.ts > t0) < 0 ? frames.slice(-1) : frames.slice(startIdx)).map((f, i) =>
        i === 0 ? { ...f, ts: t0 } : f
      );
      if (!used.length) throw new Error('screencast: no frames');
      const lines = [];
      used.forEach((f, i) => {
        const next = i + 1 < used.length ? used[i + 1].ts : end;
        lines.push(`file '${f.file}'`, `duration ${Math.max(0.001, next - f.ts).toFixed(4)}`);
      });
      lines.push(`file '${used[used.length - 1].file}'`); // concat needs the last file twice for its duration
      const list = path.join(dir, 'frames.txt');
      fs.writeFileSync(list, lines.join('\n') + '\n');
      execFileSync(process.env.FFMPEG ?? '/opt/homebrew/bin/ffmpeg', [
        '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list,
        '-vf', `fps=25,scale=${size.width}:${size.height}:flags=lanczos,format=yuv420p`,
        '-c:v', 'libx264', '-crf', '12', '-preset', 'veryfast', '-t', (end - t0).toFixed(3), out,
      ]);
      fs.rmSync(frameDir, { recursive: true, force: true });
      return out;
    },
  };
}

async function go(page, url, wait = 2200) {
  await page.goto(BASE + url, { waitUntil: 'load', timeout: 90000 });
  await page.waitForTimeout(wait);
}

/** Red rounded box(es) around locators. `label` puts a short tag above the first box. */
async function mark(page, locators, { label, pad = 8 } = {}) {
  const list = Array.isArray(locators) ? locators : [locators];
  for (let i = 0; i < list.length; i++) {
    const loc = list[i].first();
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    const box = await loc.boundingBox();
    if (!box) throw new Error('mark: element not visible');
    await page.evaluate(({ box, pad, label }) => {
      const d = document.createElement('div');
      d.className = 'hm-mark';
      Object.assign(d.style, {
        left: `${box.x + scrollX - pad}px`, top: `${box.y + scrollY - pad}px`,
        width: `${box.width + pad * 2}px`, height: `${box.height + pad * 2}px`,
      });
      if (label) {
        const l = document.createElement('div');
        l.className = 'hm-mark-label';
        l.textContent = label;
        d.appendChild(l);
      }
      document.body.appendChild(d);
    }, { box, pad, label: i === 0 ? label : undefined });
  }
}

async function clearMarks(page) {
  await page.evaluate(() => document.querySelectorAll('.hm-mark').forEach((e) => e.remove()));
}

/** Scroll so the locator sits `offset` px below the top (the sticky bars are ~110px). */
async function scrollTo(page, locator, offset = 150) {
  const el = locator.first();
  await el.waitFor({ state: 'visible' });
  await el.evaluate((node, off) => {
    const y = node.getBoundingClientRect().top + scrollY - off;
    scrollTo({ top: Math.max(0, y), behavior: 'instant' });
  }, offset);
  await page.waitForTimeout(300);
}

const IMG = path.join(REPO, 'docs/manual/img');

/** Viewport screenshot (or clip) into docs/manual/img, marks removed afterwards. */
async function shot(page, name, opts = {}) {
  fs.mkdirSync(IMG, { recursive: true });
  const file = path.join(IMG, `${name}.png`);
  if (!opts.keepMouse) await page.mouse.move(1279, 799);
  delete opts.keepMouse;
  await page.waitForTimeout(250);
  await page.screenshot({ path: file, ...opts });
  await clearMarks(page);
  console.log('shot', name);
  return file;
}

const field = (predicate, i = 0) => `[id="field-${predicate}-${i}"]`;
const NS = {
  label: 'http://www.w3.org/2000/01/rdf-schema#label',
  description: 'http://schema.org/description',
  started: 'http://www.w3.org/ns/prov#startedAtTime',
  ended: 'http://www.w3.org/ns/prov#endedAtTime',
  location: 'http://www.w3.org/ns/prov#atLocation',
  used: 'http://www.w3.org/ns/prov#used',
  agent: 'http://www.w3.org/ns/prov#wasAssociatedWith',
  method: 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#appliedMethod',
};

module.exports = { REPO, BASE, PROJECT, P, IMG, launch, signIn, go, mark, clearMarks, scrollTo, shot, field, NS };
