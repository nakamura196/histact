/**
 * Write docs/manual/video/README.md from the recorded videos (durations, sizes) and the
 * caption scripts in docs/manual/video/scripts/*.json.
 *
 *   node scripts/manual/video-readme.cjs
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '../..');
const VIDEO = path.join(REPO, 'docs/manual/video');
const SCRIPTS = path.join(VIDEO, 'scripts');
const FFPROBE = process.env.FFPROBE ?? '/opt/homebrew/bin/ffprobe';

const load = (name) => JSON.parse(fs.readFileSync(path.join(SCRIPTS, `${name}.json`), 'utf8'));
function meta(output) {
  const file = path.join(VIDEO, output);
  if (!fs.existsSync(file)) return { exists: false };
  const d = Number(execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }));
  return { exists: true, duration: `${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, '0')}`, size: `${(fs.statSync(file).size / 1e6).toFixed(1)} MB` };
}
// The videos are not in the repository (too heavy), so link only to files that exist locally.
const link = (output) => (fs.existsSync(path.join(VIDEO, output)) ? `[${path.basename(output, '.mp4')}](${encodeURI(output)})` : path.basename(output, '.mp4'));
const captions = (script) =>
  script.steps
    .flatMap((s) => [
      ...(s.actions ?? []).filter((a) => a.do === 'title').map((a) => `（タイトル）${a.title.replace(/\n/g, ' ')}`),
      ...(s.caption ? [s.caption.replace(/\n/g, ' ／ ')] : []),
    ])
    .map((c, i) => `${i + 1}. ${c}`)
    .join('\n');

function row(name) {
  const s = load(name);
  const m = meta(s.output);
  return `| ${link(s.output)} | ${m.exists ? m.duration : '（未作成）'} | ${m.exists ? m.size : ''} |`;
}
function details(name) {
  const s = load(name);
  return `<details><summary>${s.title} の字幕</summary>\n\n${captions(s)}\n\n</details>\n`;
}

const features = fs.readdirSync(SCRIPTS).filter((f) => /^feature-\d+\.json$/.test(f)).map((f) => f.slice(0, -5)).sort();
const story = ['story-1', 'story-2', 'story-3', 'story-4', 'story-5', 'story-6', 'story-7'];

const md = `# HistAct 操作動画

すべて **字幕つき**（画面の下に大きな字幕、押す場所に赤い丸が出ます）です。利用例 C だけ、字幕に加えて**音声（ナレーション）**が付いています。ほかは音声なしです。
1280×800、H.264 の MP4。画面はすべて架空のデモプロジェクトです（人名・史料名・機関名は架空）。
マニュアル本文: [../README.md](../README.md)

**動画のファイルはリポジトリに入れていません（重いため）。** 下の台本から \`scripts/manual/\` で作り直せます（このページの末尾）。

動画は 2 つのシリーズに分かれています。

| シリーズ | 向いている方 | 内容 |
|---|---|---|
| **利用例**（\`usecases/\`） | はじめて使う方、研究会で紹介するとき | 1 つの研究を最初から最後まで記録する流れ |
| **機能別**（\`features/\`） | 使い方を確かめたい方（辞書のように） | 1 本 1 機能、1〜2 分 |

---

## 利用例

### 利用例 A　天保期A村の人口変動（7 章）

架空の研究「天保飢饉の前後で、A村の人口はどう変わったか」を、問いを立てるところから論文草稿まで記録し、最後に論文から原本までさかのぼります。
繰り返しの多い部分（2 冊目以降の史料の登録など）は、字幕で断ったうえで、画面の外で登録しています。

| 動画 | 長さ | 大きさ |
|---|---|---|
${row('story-0')}
${story.map(row).join('\n')}

\`0-全体.mp4\` は、はじめのタイトルと 1〜7 章をつないだものです（旧「全体紹介」の代わり）。

${story.map(details).join('\n')}

### 利用例 B　Excel の史料台帳から移行する

研究室で Excel に付けてきた史料台帳（15 件、成立年代は和暦）を取り込み、取り込んだ史料で調査を記録し、CSV に書き出します。
見本の Excel: [usecases/B-Excelの史料台帳から移行する/sample.xlsx](${encodeURI('usecases/B-Excelの史料台帳から移行する/sample.xlsx')})（\`scripts/manual/make-usecase-b-workbook.ts\` で作成）

| 動画 | 長さ | 大きさ |
|---|---|---|
${row('usecase-b')}

${details('usecase-b')}

### 利用例 C　データから図を作り、解釈する（デジタル・ヒストリー）

架空のローマ期碑文のデータセットに分析スクリプトをかけてネットワーク図を作り、その図から歴史的知見を得るまでを記録します。
最後に、知見からデータセット・スクリプトの版・生成 AI の下書きまでさかのぼります。
データセット（生成 AI の下書きを人が照合したもの）とスクリプトの登録は、撮影の前に CLI で済ませています（\`scripts/demo/seed/seed-usecase-c.zsh\` の 1〜5）。
**音声つき**です（ElevenLabs の eleven_v4、中村の声。原稿は台本の各場面の \`narration\`）。

| 動画 | 長さ | 大きさ |
|---|---|---|
${row('usecase-c')}

${details('usecase-c')}

---

## 機能別

研究代表者・開発担当の方向けの 12 は、API キーとコマンドライン（CLI）の紹介です。

| 動画 | 長さ | 大きさ |
|---|---|---|
${features.map(row).join('\n')}

${features.map(details).join('\n')}

---

## 作り直し方

字幕と操作の台本は \`scripts/*.json\` です。字幕を直したら、次で撮り直せます（ローカルのデモ環境が必要。前提は \`scripts/manual/prepare-demo.zsh\` の冒頭）。

\`\`\`zsh
node scripts/manual/record-video.cjs features
node scripts/manual/record-video.cjs story
node scripts/manual/record-video.cjs usecase-b
node scripts/manual/record-video.cjs usecase-c
node scripts/manual/narrate-video.cjs usecase-c   # 音声を付ける（API キーは 1Password から）
node scripts/manual/video-readme.cjs
\`\`\`

- 字幕は 1 文字 0.12 秒（最短 2.5 秒）に、画面の操作にかかる時間を足した長さだけ表示します（操作の前に 6 割、後に 4 割）。
- 録画は Chrome の画面配信（screencast）のコマを、撮った時刻どおりに並べて動画にします。Playwright の録画（画質が 1 Mbit/s 固定で、動画の 0 秒が台本の時計とずれ、焼き込んだ字幕が 0.5〜0.8 秒早く出ていた）は使いません。
- 利用例 A は章ごとにデータを保存しているので、途中の章から撮り直せます（例: \`node scripts/manual/record-video.cjs story --from=story-4\`）。
- 台本に \`viewport\`・\`scale\` を書くと、画面を細かく描いて大きく書き出せます（例: 1280×720 を 3 倍で描き、4K の 3840×2160 にする。下書きは \`HISREPO_VIDEO_SCALE=1\`）。声を Kokoro にするときは \`NARRATE_TTS=kokoro node scripts/manual/narrate-video.cjs <台本>\` です。
`;
fs.writeFileSync(path.join(VIDEO, 'README.md'), md);
console.log('wrote docs/manual/video/README.md');
