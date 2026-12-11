/**
 * コードを変えたのに文書が追いついていない箇所を、変更ファイルの組み合わせから推定して知らせる。
 * 対応表は CONTRIBUTING.md / AGENTS.md の「変更の種類 → 更新すべき文書」。規則を変えたら表もそろえる。
 *
 *   npm run -s docs:check                          # origin/main との差分（コミット済みの分）
 *   npm run -s docs:check -- --base HEAD~3         # 比べる相手を変える
 *   npm run -s docs:check -- --worktree            # まだコミットしていない変更（追跡中のファイル）も含める
 *   DOCS_CHECK_BASE=origin/main npm run -s docs:check
 *
 * 判定は「エラー」「注意」「確認」の 3 段階。終了コードが 1 になるのはエラーがあるときだけ。
 * 規則に当てはまるが文書の更新が本当に不要なときは、範囲内のコミットメッセージに
 * `docs-check: skip <規則ID>`（複数はカンマ区切り）と書くと、その規則は「確認」に下がる。
 *
 * 依存を増やさないため git コマンドの出力だけで判定する。ネットワークには出ない。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

type Level = 'error' | 'warning' | 'info';
type Finding = { rule: string; level: Level; message: string; files: string[]; docs: string[] };
type Change = { status: string; path: string; oldPath?: string };

// ---------------------------------------------------------------- arguments
const args = process.argv.slice(2);
let base = process.env.DOCS_CHECK_BASE || 'origin/main';
let includeWorktree = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--base') base = args[++i] ?? '';
  else if (a.startsWith('--base=')) base = a.slice('--base='.length);
  else if (a === '--worktree') includeWorktree = true;
  else if (a === '-h' || a === '--help') {
    console.log('使い方: npm run -s docs:check -- [--base <ref>] [--worktree]');
    process.exit(0);
  } else {
    console.error(`不明な引数です: ${a}`);
    process.exit(2);
  }
}

function git(...gitArgs: string[]): string {
  return execFileSync('git', gitArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

try {
  git('rev-parse', '--verify', '--quiet', `${base}^{commit}`);
} catch {
  console.error(`比較の基準 "${base}" が見つかりません。git fetch origin を実行するか、--base で指定してください。`);
  process.exit(2);
}
const mergeBase = git('merge-base', base, 'HEAD').trim();
const range = includeWorktree ? [mergeBase] : [mergeBase, 'HEAD'];

// ---------------------------------------------------------------- the diff
const changes: Change[] = git('diff', '--name-status', '-M', ...range)
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [status, a, b] = line.split('\t');
    return status.startsWith('R') ? { status: 'R', path: b, oldPath: a } : { status: status[0], path: a };
  });

if (changes.length === 0) {
  console.log(`文書チェック: ${base} との差分はありません。`);
  process.exit(0);
}

const paths = changes.map((c) => c.path);
const added = new Set(changes.filter((c) => c.status === 'A' || c.status === 'R').map((c) => c.path));
const removed = new Set(changes.filter((c) => c.status === 'D').map((c) => c.path));
const touched = (re: RegExp) => paths.some((p) => re.test(p)) || changes.some((c) => c.oldPath && re.test(c.oldPath));
const matching = (re: RegExp) => paths.filter((p) => re.test(p));

/** Added lines ("+" lines, without the marker) of one file in the range. */
function addedLines(file: string): string[] {
  return git('diff', '-U0', ...range, '--', file)
    .split('\n')
    .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
    .map((l) => l.slice(1));
}
function removedLines(file: string): string[] {
  return git('diff', '-U0', ...range, '--', file)
    .split('\n')
    .filter((l) => l.startsWith('-') && !l.startsWith('---'))
    .map((l) => l.slice(1));
}
function readHead(file: string): string {
  if (includeWorktree) return existsSync(file) ? readFileSync(file, 'utf8') : '';
  try {
    return git('show', `HEAD:${file}`);
  } catch {
    return '';
  }
}
function readBase(file: string): string {
  try {
    return git('show', `${mergeBase}:${file}`);
  } catch {
    return '';
  }
}

const skipped = new Set(
  [...git('log', '--format=%B', `${mergeBase}..HEAD`).matchAll(/docs-check:\s*skip\s+([\w\-, ]+)/gi)]
    .flatMap((m) => m[1].split(/[\s,]+/))
    .filter(Boolean),
);

const findings: Finding[] = [];
function flag(rule: string, level: Level, message: string, files: string[], docs: string[] = []) {
  const downgraded = skipped.has(rule) && level !== 'info';
  findings.push({
    rule,
    level: downgraded ? 'info' : level,
    message: downgraded ? `${message}（コミットメッセージの docs-check: skip により確認に変更）` : message,
    files,
    docs,
  });
}

// ---------------------------------------------------------------- rules
const CODE = /\.(ts|tsx|js|mjs|cjs)$/;

// 1. API routes → OpenAPI, docs/api, CLI
const routeFiles = matching(/^worker\/src\/api\/.+\/route\.ts$/);
const deletedRoutes = [...removed].filter((p) => /^worker\/src\/api\/.+\/route\.ts$/.test(p));
if (routeFiles.length > 0 || deletedRoutes.length > 0) {
  const METHOD = /export\s+(async\s+)?(function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/;
  const newOrGone = [...routeFiles.filter((p) => added.has(p)), ...deletedRoutes];
  const methodChanged = routeFiles.filter(
    (p) => !added.has(p) && [...addedLines(p), ...removedLines(p)].some((l) => METHOD.test(l)),
  );
  const shapeChanged = [...newOrGone, ...methodChanged];
  if (!touched(/^src\/lib\/openapi\//)) {
    if (shapeChanged.length > 0) {
      flag('api-openapi', 'warning', 'API の入口（ルートやメソッド）が増減したのに、OpenAPI の定義が変わっていません。', shapeChanged, ['src/lib/openapi/paths/<module>.ts', 'src/lib/openapi/index.ts']);
    } else {
      flag('api-openapi', 'info', 'API の処理が変わりました。引数・応答・エラーコードが変わったなら OpenAPI の定義も直してください。', routeFiles, ['src/lib/openapi/paths/<module>.ts']);
    }
  }
  if (shapeChanged.length > 0 && !touched(/^docs\/api\//)) {
    flag('api-docs', 'warning', 'API の入口が増減したのに、API の説明書が変わっていません。', shapeChanged, ['docs/api/README.md']);
  }
  if (newOrGone.length > 0 && !touched(/^cli\//)) {
    flag('api-cli', 'info', '新しい（または削除した）API です。利用者が使う操作なら CLI にもコマンドを足してください。', newOrGone, ['cli/hisrepo.ts', 'docs/api/README.md §4']);
  }
}

// 2. OpenAPI changed without the API guide
if (touched(/^src\/lib\/openapi\//) && !touched(/^docs\/api\//)) {
  flag('openapi-docs', 'info', 'OpenAPI の定義が変わりました。利用者向けの説明（例・規則）に影響があれば docs/api も直してください。', matching(/^src\/lib\/openapi\//), ['docs/api/README.md']);
}

// 3. CLI
const cliFiles = matching(/^cli\//).filter((p) => CODE.test(p));
if (cliFiles.length > 0 && !touched(/^docs\/api\//)) {
  flag('cli-docs', 'warning', 'CLI が変わったのに、CLI の説明（docs/api/README.md §4）が変わっていません。', cliFiles, ['docs/api/README.md']);
}

// 4. Prisma schema → migration (+ design doc)
if (touched(/^prisma\/schema\.prisma$/)) {
  const newMigration = [...added].some((p) => /^prisma\/migrations\/[^/]+\/migration\.sql$/.test(p));
  if (!newMigration) {
    flag('prisma-migration', 'error', 'prisma/schema.prisma が変わったのに、新しいマイグレーションがありません（npm run prisma:local -- migrate dev --name <名前>）。', ['prisma/schema.prisma'], ['prisma/migrations/<日時>_<名前>/migration.sql']);
  }
  if (!touched(/^docs\/design\/architecture\.md$/)) {
    flag('prisma-design', 'warning', 'DB の表が変わったのに、設計書の「データの持ち方」（§4）が変わっていません。', ['prisma/schema.prisma'], ['docs/design/architecture.md §4']);
  }
}

// 5. Environment variables
const exampleText = readHead('.env.example');
const ENV_ALLOW = new Set(['NODE_ENV', 'NEXT_RUNTIME', 'CI', 'PORT', 'TZ']);
const mentioned = (name: string) => new RegExp(`\\b${name}\\b`).test(exampleText);
const envMissing = new Map<string, string[]>();
const cliEnvMissing = new Map<string, string[]>();
const apiGuide = readHead('docs/api/README.md');
for (const file of paths.filter((p) => /^(src|cli)\//.test(p) && CODE.test(p) && !removed.has(p))) {
  const before = readBase(file);
  for (const line of addedLines(file)) {
    for (const m of line.matchAll(/process\.env(?:\.([A-Z_][A-Z0-9_]*)|\[['"]([A-Z_][A-Z0-9_]*)['"]\])/g)) {
      const name = m[1] ?? m[2];
      if (ENV_ALLOW.has(name) || name.startsWith('VERCEL') || before.includes(name)) continue;
      if (file.startsWith('cli/')) {
        if (!new RegExp(`\\b${name}\\b`).test(apiGuide)) cliEnvMissing.set(name, [...(cliEnvMissing.get(name) ?? []), file]);
      } else if (!mentioned(name)) {
        envMissing.set(name, [...(envMissing.get(name) ?? []), file]);
      }
    }
  }
}
for (const [name, files] of envMissing) {
  flag('env-example', 'error', `新しい環境変数 ${name} が .env.example にありません（任意の変数ならコメント行で説明を書く）。`, [...new Set(files)], ['.env.example']);
}
for (const [name, files] of cliEnvMissing) {
  flag('env-cli', 'warning', `CLI の新しい環境変数 ${name} が docs/api/README.md に書かれていません。`, [...new Set(files)], ['docs/api/README.md §4']);
}
if (touched(/^\.env\.example$/)) {
  const newKeys = addedLines('.env.example')
    .map((l) => /^([A-Z_][A-Z0-9_]*)=/.exec(l)?.[1])
    .filter((k): k is string => !!k && !removedLines('.env.example').some((r) => r.startsWith(`${k}=`)));
  if (newKeys.length > 0 && !touched(/^docs\/deploy\//)) {
    flag('env-deploy', 'warning', `必須の環境変数（${newKeys.join(', ')}）が増えたのに、配置手順が変わっていません。本番・試験環境で設定し忘れます。`, ['.env.example'], ['docs/deploy/cloudflare.md']);
  }
}

// 6. Screens → messages ja/en parity, manual
const messageFiles = matching(/^src\/messages\/(ja|en)\/[^/]+\.json$/);
for (const area of new Set(messageFiles.map((p) => p.split('/').pop()!))) {
  const keys = (locale: string) => {
    const text = readHead(`src/messages/${locale}/${area}`);
    if (!text) return new Set<string>();
    const out = new Set<string>();
    const walk = (obj: unknown, prefix: string) => {
      if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) walk(v, prefix ? `${prefix}.${k}` : k);
      else out.add(prefix);
    };
    try {
      walk(JSON.parse(text), '');
    } catch {
      flag('messages-json', 'error', `src/messages/${locale}/${area} が JSON として読めません。`, [`src/messages/${locale}/${area}`]);
    }
    return out;
  };
  const ja = keys('ja');
  const en = keys('en');
  const onlyJa = [...ja].filter((k) => !en.has(k));
  const onlyEn = [...en].filter((k) => !ja.has(k));
  if (onlyJa.length + onlyEn.length > 0) {
    const sample = [...onlyJa.map((k) => `ja のみ: ${k}`), ...onlyEn.map((k) => `en のみ: ${k}`)].slice(0, 6).join(' / ');
    flag('messages-parity', 'error', `画面の文言で ja と en のキーがそろっていません（${sample}）。`, [`src/messages/ja/${area}`, `src/messages/en/${area}`]);
  }
}
const uiFiles = matching(/^(src\/messages\/|src\/components\/|web\/src\/pages\/|src\/lib\/ui\/)/).filter((p) => !/\.css$/.test(p));
if (uiFiles.length > 0 && !touched(/^docs\/manual\/README\.md$/)) {
  flag('ui-manual', 'warning', '画面（文言・部品・ページ）が変わったのに、利用者マニュアルが変わっていません。操作や呼び名が変わったなら本文を直し、写真と動画の撮り直しが要るか確認してください。', uiFiles.slice(0, 8).concat(uiFiles.length > 8 ? [`…ほか ${uiFiles.length - 8} 件`] : []), ['docs/manual/README.md', 'docs/manual/img/', 'docs/manual/video/scripts/*.json']);
}
if (touched(/^src\/lib\/ui\/glossary\.ts$/)) {
  flag('glossary', 'info', '用語（glossary）が変わりました。マニュアル・動画の台本・API 説明書で古い呼び名が残っていないか検索してください。', ['src/lib/ui/glossary.ts'], ['docs/manual/README.md', 'docs/manual/video/scripts/', 'docs/api/README.md']);
}
if (touched(/^scripts\/manual\//) && !touched(/^docs\/manual\/README\.md$/)) {
  flag('manual-scripts', 'info', 'マニュアル作成用のスクリプトが変わりました。手順が変わったならマニュアル末尾の「作り直し方」も直してください。', matching(/^scripts\/manual\//), ['docs/manual/README.md「このマニュアルの作り直し方」']);
}

// 7. Ontology
if (touched(/^(ontology\/|src\/lib\/ontology\/)/) && !touched(/^docs\/ontology\//)) {
  flag('ontology-docs', 'warning', 'オントロジー（クラス・語彙）が変わったのに、オントロジーの説明が変わっていません。', matching(/^(ontology\/|src\/lib\/ontology\/)/), ['docs/ontology/README.md']);
}

// 8. Design decisions need a 変更記録 entry
if (touched(/^docs\/design\/architecture\.md$/)) {
  const logged = addedLines('docs/design/architecture.md').some((l) => /^-\s*20\d\d-\d\d-\d\d\s/.test(l));
  if (!logged) {
    flag('design-log', 'warning', '設計書を直したのに「変更記録」に日付つきの行が足されていません。', ['docs/design/architecture.md'], ['docs/design/architecture.md「変更記録」']);
  }
}

// 9. Dependencies
if (touched(/^package\.json$/)) {
  const before = readBase('package.json');
  const beforeDeps = (() => {
    try {
      const j = JSON.parse(before);
      return { ...j.dependencies, ...j.devDependencies } as Record<string, string>;
    } catch {
      return {} as Record<string, string>;
    }
  })();
  const afterDeps = (() => {
    try {
      const j = JSON.parse(readHead('package.json'));
      return { ...j.dependencies, ...j.devDependencies } as Record<string, string>;
    } catch {
      return {} as Record<string, string>;
    }
  })();
  const newDeps = Object.keys(afterDeps).filter((k) => !(k in beforeDeps));
  const changedDeps = Object.keys(afterDeps).filter((k) => k in beforeDeps && beforeDeps[k] !== afterDeps[k]);
  if ((newDeps.length > 0 || changedDeps.length > 0) && !touched(/^package-lock\.json$/)) {
    flag('deps-lock', 'error', '依存を変えたのに package-lock.json が変わっていません。', ['package.json'], ['package-lock.json']);
  }
  const floating = newDeps.filter((k) => /^[~^]/.test(afterDeps[k]));
  if (floating.length > 0) {
    flag('deps-pin', 'warning', `新しい依存が版を固定していません（${floating.map((k) => `${k}@${afterDeps[k]}`).join(', ')}）。--save-exact で入れてください。`, ['package.json']);
  }
  if (newDeps.length > 0) {
    flag('deps-age', 'info', `新しい依存（${newDeps.join(', ')}）。公開から 7 日以上たった版か、npm view <名前> time で確かめてください。`, ['package.json'], ['CONTRIBUTING.md「依存パッケージ」']);
  }
}

// 10. CI / GitHub settings
if (touched(/^\.github\/(workflows\/|dependabot\.yml)/) && !touched(/^docs\/deploy\/github-security\.md$/)) {
  flag('github-docs', 'warning', 'CI や Dependabot の設定が変わったのに、docs/deploy/github-security.md が変わっていません。', matching(/^\.github\/(workflows\/|dependabot\.yml)/), ['docs/deploy/github-security.md']);
}

// 11. New documents should be findable from the index
const newDocs = [...added].filter((p) => /^docs\/.+\.(md|html|pdf)$/.test(p) && !/^docs\/manual\/video\//.test(p) && p !== 'docs/README.md');
if (newDocs.length > 0) {
  const index = readHead('docs/README.md');
  const unlisted = newDocs.filter((p) => {
    const rel = p.slice('docs/'.length);
    const dir = rel.includes('/') ? `${rel.slice(0, rel.indexOf('/'))}/` : null;
    return !index.includes(rel) && !(dir && index.includes(`(./${dir})`)) && !(dir && index.includes(`(${dir})`));
  });
  if (unlisted.length > 0) {
    flag('docs-index', 'warning', '新しい文書が docs/README.md の索引から辿れません。', unlisted, ['docs/README.md']);
  }
}

// 12. This checker and the tables that describe it
if (touched(/^scripts\/dev\/check-docs\.ts$/) && !(touched(/^CONTRIBUTING\.md$/) && touched(/^AGENTS\.md$/))) {
  flag('rules-table', 'warning', '文書チェックの規則を変えました。CONTRIBUTING.md と AGENTS.md の対応表もそろえてください。', ['scripts/dev/check-docs.ts'], ['CONTRIBUTING.md', 'AGENTS.md']);
}

// ---------------------------------------------------------------- report
const LABEL: Record<Level, string> = { error: 'エラー', warning: '注意', info: '確認' };
const order: Level[] = ['error', 'warning', 'info'];
const count = (level: Level) => findings.filter((f) => f.level === level).length;

console.log(`文書チェック: ${base}（${mergeBase.slice(0, 7)}）から${includeWorktree ? '作業ツリー' : ' HEAD '}まで、${changes.length} ファイルの変更`);
if (findings.length === 0) {
  console.log('\n文書の更新漏れは見つかりませんでした。');
  process.exit(0);
}
for (const level of order) {
  const list = findings.filter((f) => f.level === level);
  if (list.length === 0) continue;
  console.log(`\n■ ${LABEL[level]}（${list.length} 件）`);
  for (const f of list) {
    console.log(`\n- [${f.rule}] ${f.message}`);
    console.log(`  変更: ${f.files.join(', ')}`);
    if (f.docs.length > 0) console.log(`  直す文書: ${f.docs.join(', ')}`);
    if (process.env.GITHUB_ACTIONS === 'true' && level !== 'info') {
      const kind = level === 'error' ? 'error' : 'warning';
      const file = f.files[0]?.startsWith('…') ? '' : `file=${f.files[0]},`;
      console.log(`::${kind} ${file}title=docs-check ${f.rule}::${f.message.replace(/\n/g, ' ')}`);
    }
  }
}
console.log(`\nエラー ${count('error')} / 注意 ${count('warning')} / 確認 ${count('info')}`);
console.log('更新が本当に不要なら、コミットメッセージに「docs-check: skip <規則ID>」と書くと確認に下がります。');
process.exit(count('error') > 0 ? 1 : 0);
