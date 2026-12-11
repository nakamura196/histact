/**
 * Screenshots of use case A for docs/manual/README.md, taken from the finished story data
 * (run after `node scripts/manual/record-video.cjs story`).
 *
 *   node scripts/manual/capture-story.cjs
 */
const { execFileSync } = require('child_process');
const path = require('path');
const { P, IMG, launch, go, scrollTo, shot } = require('./lib.cjs');

const SHOTS = [
  ['story-1-problematizing', '先行研究の検討と問いの設定', 'この作業で使った史料・データ', 330],
  ['story-2-collecting', '架空市立歴史資料館での人別改帳・年貢関係文書の調査', 'この作業で使った史料・データ', 330],
  ['story-3-editing', '翻刻: A村 宗門人別改帳（天保3年）', 'この作業で使った史料・データ', 330],
  ['story-4-knowledge', '天保3年のA村は82戸・412人', '記録の内容', 130],
  ['story-5-colligating', '人口減少の要因の検討', 'この作業で使った史料・データ', 250],
  ['story-6-narrating', '論文草稿の執筆', 'この作業で使った史料・データ', 330],
  ['story-7-source', 'A村 宗門人別改帳（天保3年）', '記録の内容', 130],
];

(async () => {
  const { browser, page } = await launch();
  for (const [name, title, anchor, offset] of SHOTS) {
    await go(page, `${P}/search?q=${encodeURIComponent(title)}`, 2500);
    const esc = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await page.getByRole('link', { name: new RegExp(`^${esc}`) }).first().click();
    await page.waitForTimeout(3000);
    await scrollTo(page, page.getByText(anchor, { exact: true }).first(), offset);
    await shot(page, name);
  }
  await browser.close();
  try {
    execFileSync('pngquant', ['--force', '--ext', '.png', '--skip-if-larger', '--quality', '60-85', ...SHOTS.map(([n]) => path.join(IMG, `${n}.png`))]);
  } catch (e) {
    if (e.status !== 98 && e.status !== 99) throw e; // 98/99: some images kept as they were
  }
})();
