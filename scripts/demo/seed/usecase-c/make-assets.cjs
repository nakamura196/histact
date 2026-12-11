/**
 * DEMO ONLY. Builds the fictional files of use case C (digital history):
 *   inscriptions.csv   架空の碑文データセット（40 件、人物と関係）
 *   network.png        そのデータから作ったネットワーク図（媒介中心性で点の大きさ）
 *   centrality.txt     図に使った媒介中心性の上位（確認用）
 *
 * Everything here is fictional: the towns, the people and the inscriptions do not exist.
 * build_network.py and prompt.txt in this folder are hand-written companions (the script
 * that "would" draw the same figure with NetworkX, and the prompt of the AI draft step).
 *
 * 前提: playwright-core とそのブラウザ（PNG の描画に使う。HistAct の依存ではない）
 *   PLAYWRIGHT_CORE=<playwright-core を入れたフォルダ>（既定は require で探せる playwright-core）
 * 使い方:
 *   node scripts/demo/seed/usecase-c/make-assets.cjs
 * 出力はリポジトリにコミット済み。作り直したときだけ差分を確かめてコミットする。
 */
const fs = require('fs');
const path = require('path');

const OUT = __dirname;
const PW = process.env.PLAYWRIGHT_CORE ?? 'playwright-core';

// ---------------------------------------------------------------------------
// People (fictional). community: A = Aquae Fictae（架空の都市）, B = Vicus Imaginarius（架空の村）
// ---------------------------------------------------------------------------
const PEOPLE = {
  'M. Fictius Rufus': ['ingenuus', 'A'],
  'Fictia Secunda': ['ingenua', 'A'],
  'M. Fictius Rufus f.': ['ingenuus', 'A'],
  'M. Fictius Hermes': ['libertus', 'A'],
  'M. Fictius Eros': ['libertus', 'A'],
  'Fictia Chloe': ['liberta', 'A'],
  'Anthus': ['servus', 'A'],
  'L. Varius Probus': ['ingenuus', 'A'],
  'Varia Prima': ['ingenua', 'A'],
  'L. Varius Felix': ['libertus', 'A'],
  'Q. Umbrius Severus': ['ingenuus', 'A'],
  'Umbria Tertia': ['ingenua', 'A'],
  'Q. Umbrius Philetus': ['libertus', 'A'],
  'T. Caelius Macer': ['ingenuus', 'A'],
  'C. Imaginius Celer': ['ingenuus', 'B'],
  'Imaginia Maxima': ['ingenua', 'B'],
  'C. Imaginius Celer f.': ['ingenuus', 'B'],
  'Imaginia Tyche': ['liberta', 'B'],
  'C. Imaginius Pamphilus': ['libertus', 'B'],
  'P. Nonius Verus': ['ingenuus', 'B'],
  'Nonia Paulla': ['ingenua', 'B'],
  'P. Nonius Syntrophus': ['libertus', 'B'],
  'Donatus': ['servus', 'B'],
  'Sex. Pinarius Gallus': ['ingenuus', 'B'],
  'Pinaria Lucilla': ['ingenua', 'B'],
  'Sex. Pinarius Epaphra': ['libertus', 'B'],
  'A. Sentius Rufinus': ['ingenuus', 'B'],
  'M. Fictius Iustus': ['ingenuus', 'B'],
};

const FINDSPOT = { A: 'Aquae Fictae', B: 'Vicus Imaginarius' };
// [findspot, genre, person_a, relation, person_b, date]
const ROWS = [
  ['A', '墓碑', 'Fictia Secunda', '夫婦', 'M. Fictius Rufus', '後2世紀前半'],
  ['A', '墓碑', 'M. Fictius Rufus f.', '親子', 'M. Fictius Rufus', '後2世紀前半'],
  ['A', '顕彰碑', 'M. Fictius Hermes', '保護者と解放奴隷', 'M. Fictius Rufus', '後2世紀前半'],
  ['A', '墓碑', 'M. Fictius Eros', '保護者と解放奴隷', 'M. Fictius Rufus', '後2世紀前半'],
  ['A', '墓碑', 'Fictia Chloe', '保護者と解放奴隷', 'M. Fictius Rufus', '後2世紀前半'],
  ['A', '墓碑', 'Anthus', '主人と奴隷', 'M. Fictius Rufus', '後2世紀前半'],
  ['A', '墓碑', 'Varia Prima', '夫婦', 'L. Varius Probus', '後2世紀'],
  ['A', '墓碑', 'L. Varius Felix', '保護者と解放奴隷', 'L. Varius Probus', '後2世紀'],
  ['A', '顕彰碑', 'L. Varius Probus', '顕彰', 'M. Fictius Rufus', '後2世紀前半'],
  ['A', '墓碑', 'Umbria Tertia', '夫婦', 'Q. Umbrius Severus', '後2世紀'],
  ['A', '墓碑', 'Q. Umbrius Philetus', '保護者と解放奴隷', 'Q. Umbrius Severus', '後2世紀'],
  ['A', '奉献碑', 'Q. Umbrius Severus', '同僚', 'T. Caelius Macer', '後2世紀'],
  ['A', '顕彰碑', 'T. Caelius Macer', '顕彰', 'L. Varius Probus', '後2世紀'],
  ['A', '墓碑', 'Fictia Chloe', '同じ組合', 'L. Varius Felix', '後2世紀'],
  ['A', '奉献碑', 'Q. Umbrius Philetus', '同じ組合', 'L. Varius Felix', '後2世紀'],
  ['A', '墓碑', 'M. Fictius Eros', '同じ組合', 'Fictia Chloe', '後2世紀'],
  ['A', '顕彰碑', 'M. Fictius Rufus f.', '顕彰', 'Q. Umbrius Severus', '後2世紀中頃'],
  ['A', '奉献碑', 'M. Fictius Eros', '同じ組合', 'M. Fictius Hermes', '後2世紀'],
  ['A', '墓碑', 'Imaginia Tyche', '同じ組合', 'Fictia Chloe', '後2世紀中頃'],
  ['B', '墓碑', 'Imaginia Maxima', '夫婦', 'C. Imaginius Celer', '後2世紀前半'],
  ['B', '墓碑', 'C. Imaginius Celer f.', '親子', 'C. Imaginius Celer', '後2世紀前半'],
  ['B', '墓碑', 'Imaginia Tyche', '保護者と解放奴隷', 'C. Imaginius Celer', '後2世紀前半'],
  ['B', '墓碑', 'C. Imaginius Pamphilus', '保護者と解放奴隷', 'C. Imaginius Celer', '後2世紀前半'],
  ['B', '墓碑', 'Nonia Paulla', '夫婦', 'P. Nonius Verus', '後2世紀'],
  ['B', '墓碑', 'P. Nonius Syntrophus', '保護者と解放奴隷', 'P. Nonius Verus', '後2世紀'],
  ['B', '墓碑', 'Donatus', '主人と奴隷', 'P. Nonius Verus', '後2世紀'],
  ['B', '墓碑', 'Pinaria Lucilla', '夫婦', 'Sex. Pinarius Gallus', '後2世紀'],
  ['B', '墓碑', 'Sex. Pinarius Epaphra', '保護者と解放奴隷', 'Sex. Pinarius Gallus', '後2世紀'],
  ['B', '顕彰碑', 'P. Nonius Verus', '顕彰', 'C. Imaginius Celer', '後2世紀前半'],
  ['B', '奉献碑', 'Sex. Pinarius Gallus', '同僚', 'A. Sentius Rufinus', '後2世紀'],
  ['B', '顕彰碑', 'A. Sentius Rufinus', '顕彰', 'P. Nonius Verus', '後2世紀'],
  ['B', '奉献碑', 'C. Imaginius Pamphilus', '同じ組合', 'P. Nonius Syntrophus', '後2世紀'],
  ['B', '墓碑', 'Sex. Pinarius Epaphra', '同じ組合', 'C. Imaginius Pamphilus', '後2世紀'],
  ['B', '顕彰碑', 'C. Imaginius Celer f.', '顕彰', 'Sex. Pinarius Gallus', '後2世紀中頃'],
  ['B', '墓碑', 'Imaginia Tyche', '夫婦', 'M. Fictius Hermes', '後2世紀中頃'],
  ['B', '墓碑', 'M. Fictius Iustus', '親子', 'M. Fictius Hermes', '後2世紀後半'],
  ['B', '墓碑', 'M. Fictius Iustus', '親子', 'Imaginia Tyche', '後2世紀後半'],
  ['B', '奉献碑', 'M. Fictius Hermes', '同じ組合', 'C. Imaginius Pamphilus', '後2世紀中頃'],
  ['B', '奉献碑', 'M. Fictius Eros', '同じ組合', 'P. Nonius Syntrophus', '後2世紀中頃'],
  ['B', '顕彰碑', 'M. Fictius Hermes', '顕彰', 'C. Imaginius Celer', '後2世紀中頃'],
];

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------
const counters = { A: 0, B: 0 };
const csvRows = ROWS.map(([spot, genre, a, rel, b, date]) => {
  for (const p of [a, b]) if (!PEOPLE[p]) throw new Error(`unknown person ${p}`);
  counters[spot]++;
  const id = `${spot === 'A' ? 'AF' : 'VI'}-${String(counters[spot]).padStart(3, '0')}`;
  return [id, FINDSPOT[spot], genre, a, PEOPLE[a][0], rel, b, PEOPLE[b][0], date];
});
const header = ['inscription_id', 'findspot', 'genre', 'person_a', 'status_a', 'relation', 'person_b', 'status_b', 'date_text'];
const q = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = [
  '# 架空の碑文データセット（HistAct のデモ用。実在の碑文・人物ではありません）',
  header.join(','),
  ...csvRows.map((r) => r.map(q).join(',')),
].join('\n') + '\n';
fs.writeFileSync(path.join(OUT, 'inscriptions.csv'), csv);

// ---------------------------------------------------------------------------
// Graph + betweenness centrality (Brandes, unweighted, normalised like NetworkX)
// ---------------------------------------------------------------------------
const names = Object.keys(PEOPLE);
const idx = new Map(names.map((n, i) => [n, i]));
const adj = names.map(() => new Set());
const edges = [];
for (const [, , a, rel, b] of ROWS) {
  const i = idx.get(a);
  const j = idx.get(b);
  if (!adj[i].has(j)) edges.push({ i, j, rel });
  adj[i].add(j);
  adj[j].add(i);
}
const n = names.length;
const bc = new Array(n).fill(0);
for (let s = 0; s < n; s++) {
  const stack = [];
  const pred = names.map(() => []);
  const sigma = new Array(n).fill(0);
  const dist = new Array(n).fill(-1);
  sigma[s] = 1;
  dist[s] = 0;
  const queue = [s];
  while (queue.length) {
    const v = queue.shift();
    stack.push(v);
    for (const w of adj[v]) {
      if (dist[w] < 0) {
        dist[w] = dist[v] + 1;
        queue.push(w);
      }
      if (dist[w] === dist[v] + 1) {
        sigma[w] += sigma[v];
        pred[w].push(v);
      }
    }
  }
  const delta = new Array(n).fill(0);
  while (stack.length) {
    const w = stack.pop();
    for (const v of pred[w]) delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w]);
    if (w !== s) bc[w] += delta[w];
  }
}
const norm = 1 / ((n - 1) * (n - 2)); // undirected: bc/2 * 2/((n-1)(n-2))
const centrality = bc.map((v) => v * norm);
const ranked = names.map((name, i) => ({ name, c: centrality[i] })).sort((x, y) => y.c - x.c);
fs.writeFileSync(
  path.join(OUT, 'centrality.txt'),
  ['# 媒介中心性（正規化）の上位 8 人。架空のデータ', ...ranked.slice(0, 8).map((r, k) => `${k + 1}\t${r.c.toFixed(3)}\t${r.name}\t${PEOPLE[r.name].join('\t')}`)].join('\n') + '\n'
);

// ---------------------------------------------------------------------------
// Layout (seeded force-directed; communities start on the left / right)
// ---------------------------------------------------------------------------
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const W = 1400;
const H = 860;
const pos = names.map((name) => ({ x: (PEOPLE[name][1] === 'A' ? 0.3 : 0.7) * W + (rand() - 0.5) * 200, y: H / 2 + (rand() - 0.5) * 400 }));
for (let it = 0; it < 900; it++) {
  const t = 1 - it / 900;
  const disp = names.map(() => ({ x: 0, y: 0 }));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = pos[i].x - pos[j].x;
      const dy = pos[i].y - pos[j].y;
      const d2 = Math.max(dx * dx + dy * dy, 25);
      const f = 40000 / d2;
      const d = Math.sqrt(d2);
      disp[i].x += (dx / d) * f;
      disp[i].y += (dy / d) * f;
      disp[j].x -= (dx / d) * f;
      disp[j].y -= (dy / d) * f;
    }
  }
  for (const e of edges) {
    const dx = pos[e.i].x - pos[e.j].x;
    const dy = pos[e.i].y - pos[e.j].y;
    const d = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
    const f = (d - 150) * 0.06;
    disp[e.i].x -= (dx / d) * f;
    disp[e.i].y -= (dy / d) * f;
    disp[e.j].x += (dx / d) * f;
    disp[e.j].y += (dy / d) * f;
  }
  for (let i = 0; i < n; i++) {
    disp[i].x += ((PEOPLE[names[i]][1] === 'A' ? 0.3 : 0.7) * W - pos[i].x) * 0.004;
    disp[i].y += (H / 2 - pos[i].y) * 0.01;
    const len = Math.sqrt(disp[i].x ** 2 + disp[i].y ** 2) || 1;
    const step = Math.min(len, 30 * t + 1);
    pos[i].x = Math.min(W - 150, Math.max(150, pos[i].x + (disp[i].x / len) * step));
    pos[i].y = Math.min(H - 130, Math.max(120, pos[i].y + (disp[i].y / len) * step));
  }
}

// ---------------------------------------------------------------------------
// SVG → PNG
// ---------------------------------------------------------------------------
const COLOR = { A: '#2563eb', B: '#d97706' };
const EDGE = { 夫婦: '#64748b', 親子: '#64748b', 保護者と解放奴隷: '#16a34a', 主人と奴隷: '#16a34a', 同じ組合: '#9333ea', 顕彰: '#94a3b8', 同僚: '#94a3b8' };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const freed = (name) => /^libert/.test(PEOPLE[name][0]);
const maxC = ranked[0].c || 1;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Hiragino Sans, Helvetica, sans-serif">
<rect width="100%" height="100%" fill="#ffffff"/>
<text x="32" y="46" font-size="26" font-weight="700" fill="#111827">架空の碑文データセットに見える人的関係（ネットワーク図）</text>
<text x="32" y="78" font-size="16" fill="#475569">点 = 人物（大きさ = 媒介中心性）、線 = 碑文に記された関係。${ROWS.length} 件の碑文、${n} 人、${edges.length} 本の関係</text>
${edges.map((e) => `<line x1="${pos[e.i].x.toFixed(1)}" y1="${pos[e.i].y.toFixed(1)}" x2="${pos[e.j].x.toFixed(1)}" y2="${pos[e.j].y.toFixed(1)}" stroke="${EDGE[e.rel]}" stroke-width="${e.rel === '同じ組合' ? 3 : 2}" ${e.rel === '顕彰' || e.rel === '同僚' ? 'stroke-dasharray="6 5"' : ''} opacity="0.85"/>`).join('\n')}
${names.map((name, i) => {
  const r = 9 + 26 * Math.sqrt(centrality[i] / maxC);
  const [status, com] = PEOPLE[name];
  return `<circle cx="${pos[i].x.toFixed(1)}" cy="${pos[i].y.toFixed(1)}" r="${r.toFixed(1)}" fill="${COLOR[com]}" fill-opacity="${status === 'servus' ? 0.4 : 1}" stroke="${freed(name) ? '#111827' : '#ffffff'}" stroke-width="${freed(name) ? 4 : 2}"/>
<text x="${pos[i].x.toFixed(1)}" y="${(pos[i].y + r + 17).toFixed(1)}" font-size="14" text-anchor="middle" fill="#111827" paint-order="stroke" stroke="#ffffff" stroke-width="4">${esc(name)}</text>`;
}).join('\n')}
<g transform="translate(32, ${H - 70})" font-size="15" fill="#111827">
  <circle cx="8" cy="0" r="8" fill="${COLOR.A}"/><text x="24" y="5">Aquae Fictae（架空の都市 A）</text>
  <circle cx="268" cy="0" r="8" fill="${COLOR.B}"/><text x="284" y="5">Vicus Imaginarius（架空の村 B）</text>
  <circle cx="548" cy="0" r="8" fill="#e5e7eb" stroke="#111827" stroke-width="4"/><text x="564" y="5">黒い縁 = 解放奴隷</text>
  <line x1="720" y1="0" x2="760" y2="0" stroke="#16a34a" stroke-width="2"/><text x="768" y="5">保護者・主人</text>
  <line x1="880" y1="0" x2="920" y2="0" stroke="#9333ea" stroke-width="3"/><text x="928" y="5">同じ組合</text>
  <line x1="1020" y1="0" x2="1060" y2="0" stroke="#64748b" stroke-width="2"/><text x="1068" y="5">家族</text>
  <line x1="1120" y1="0" x2="1160" y2="0" stroke="#94a3b8" stroke-width="2" stroke-dasharray="6 5"/><text x="1168" y="5">顕彰・同僚</text>
  <text x="0" y="40" font-size="14" fill="#64748b">架空のデータ（HistAct のデモ用）。build_network.py v0.3（commit 4f2a9c1）、NetworkX 3.3、媒介中心性、spring layout seed=42</text>
</g>
</svg>`;

async function main() {
  const { chromium } = require(PW);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0">${svg}</body></html>`);
    await page.screenshot({ path: path.join(OUT, 'network.png'), clip: { x: 0, y: 0, width: W, height: H } });
  } finally {
    await browser.close();
  }
  console.log(`inscriptions.csv ${csvRows.length} rows, ${n} people, ${edges.length} edges`);
  console.log(ranked.slice(0, 5).map((r) => `${r.name} ${r.c.toFixed(3)}`).join('\n'));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
