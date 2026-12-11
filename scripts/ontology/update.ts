/**
 * npm run ontology:update — take the latest HisRePO.ttl from GitHub, show what changed,
 * rebuild src/lib/ontology/generated.ts and list what in HistAct needs attention.
 *
 * Only reads from the network (raw.githubusercontent.com and the GitHub REST API, no token).
 *
 *   npm run ontology:update                       # fetch main, write ontology/HisRePO.ttl, rebuild
 *   npm run ontology:update -- --dry-run          # show the diff and the attention list, write nothing
 *   npm run ontology:update -- --ref <branch|sha> # another branch or commit of HisRePOnto
 *   npm run ontology:update -- --file <path>      # use a local HisRePO.ttl (e.g. a draft) instead of fetching
 *   npm run ontology:update -- --db               # also count records in the local DB (DATABASE_URL)
 *                                                 # that use removed classes / properties
 *
 * Exit code: 0 when generated.ts was rebuilt (or --dry-run), 1 when the overlay needs fixing first.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runBuild } from './build';
import {
  HISREPO_BASE, HISREPO_FILE, NS, OVERLAY_FILE, ROOT, SOURCE_JSON, buildModel, curie, localName, parseTtl, readInputs, sha256, summarize,
  type TermSummary,
} from './lib';

const REPO = 'HisRePOnto/HisRePOnto';
const FILE_PATH = 'HisRePO.ttl';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(name);

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': 'histact-ontology-update' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

async function latestCommit(ref: string): Promise<{ sha: string; date: string } | null> {
  try {
    const url = `https://api.github.com/repos/${REPO}/commits?path=${encodeURIComponent(FILE_PATH)}&sha=${encodeURIComponent(ref)}&per_page=1`;
    const list = JSON.parse(await fetchText(url)) as Array<{ sha: string; commit: { committer: { date: string } } }>;
    return list[0] ? { sha: list[0].sha, date: list[0].commit.committer.date } : null;
  } catch (e) {
    console.warn(`（コミット情報を取得できませんでした: ${(e as Error).message}）`);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

const same = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const list = (xs: string[]) => (xs.length ? xs.map(curie).join(', ') : '（なし）');

function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

type Diff = {
  added: TermSummary[];
  removed: TermSummary[];
  renamed: Array<{ from: TermSummary; to: TermSummary; why: string }>;
  changed: Array<{ iri: string; what: string[] }>;
  deprecated: TermSummary[];
};

function diff(before: Map<string, TermSummary>, after: Map<string, TermSummary>): Diff {
  let added = [...after.values()].filter((t) => !before.has(t.iri));
  let removed = [...before.values()].filter((t) => !after.has(t.iri));
  const renamed: Diff['renamed'] = [];
  for (const r of removed) {
    const candidates = added.filter((a) => a.category === r.category);
    let best: { to: TermSummary; why: string } | null = null;
    for (const a of candidates) {
      const sameComment = r.comments.length > 0 && same(r.comments, a.comments);
      const sameShape = same(r.parents, a.parents) && same(r.domains, a.domains) && same(r.ranges, a.ranges);
      const near = levenshtein(localName(r.iri).toLowerCase(), localName(a.iri).toLowerCase()) <= 3;
      if (sameComment) best = { to: a, why: '説明文が同じ' };
      else if (!best && sameShape && near) best = { to: a, why: '上位クラス・定義域・値域が同じで名前が近い' };
    }
    if (best) renamed.push({ from: r, ...best });
  }
  const renamedFrom = new Set(renamed.map((x) => x.from.iri));
  const renamedTo = new Set(renamed.map((x) => x.to.iri));
  removed = removed.filter((t) => !renamedFrom.has(t.iri));
  added = added.filter((t) => !renamedTo.has(t.iri));

  const changed: Diff['changed'] = [];
  const deprecated: TermSummary[] = [];
  for (const a of after.values()) {
    const b = before.get(a.iri);
    if (!b) continue;
    const what: string[] = [];
    if (!same(b.parents, a.parents)) what.push(`上位: ${list(b.parents)} → ${list(a.parents)}`);
    if (!same(b.domains, a.domains)) what.push(`定義域: ${list(b.domains)} → ${list(a.domains)}`);
    if (!same(b.ranges, a.ranges)) what.push(`値域: ${list(b.ranges)} → ${list(a.ranges)}`);
    if (!same(b.labels, a.labels)) what.push(`ラベル: ${b.labels.join(' / ') || '（なし）'} → ${a.labels.join(' / ') || '（なし）'}`);
    if (!same(b.comments, a.comments)) what.push('説明文（rdfs:comment）が変わりました');
    if (!same(b.types, a.types)) what.push(`型: ${list(b.types)} → ${list(a.types)}`);
    if (!b.deprecated && a.deprecated) {
      deprecated.push(a);
      what.push(`owl:deprecated になりました${a.replacedBy.length ? `（置き換え先: ${list(a.replacedBy)}）` : ''}`);
    }
    if (what.length) changed.push({ iri: a.iri, what });
  }
  return { added, removed, renamed, changed, deprecated };
}

// ---------------------------------------------------------------------------
// Where HistAct still refers to a term
// ---------------------------------------------------------------------------

const SEARCH_DIRS = ['src', 'scripts/demo', 'cli'];
const SKIP = new Set(['node_modules', '.next', 'generated.ts']);

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (/\.(ts|tsx|json|ttl|zsh)$/.test(name)) out.push(p);
  }
  return out;
}

function codeReferences(iris: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!iris.length) return out;
  const files = SEARCH_DIRS.flatMap((d) => sourceFiles(path.join(ROOT, d)));
  for (const iri of iris) {
    const c = curie(iri); // hisrepo:Collecting
    const local = localName(iri);
    const prefix = c.startsWith('<') ? null : c.split(':')[0];
    const literal = [iri, ...(prefix ? [c, `TERM.${prefix}.${local}`, `\${h}${local}`, `\${H}${local}`, `h('${local}')`] : [])];
    const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\/#]/g, '\\$&');
    const re = new RegExp(`(?:${literal.map(escape).join('|')})(?![A-Za-z0-9_])`);
    for (const f of files) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (re.test(line)) out.set(iri, [...(out.get(iri) ?? []), `${path.relative(ROOT, f)}:${i + 1}`]);
      });
    }
  }
  return out;
}

async function dbUsage(iris: string[]): Promise<Array<{ iri: string; project: string; asType: number; asPredicate: number }>> {
  if (!iris.length) return [];
  if (!process.env.DATABASE_URL) {
    console.warn('（--db: DATABASE_URL が無いので記録の件数は調べません）');
    return [];
  }
  const { prisma } = await import('../../src/lib/db');
  try {
    const rows = await prisma.$queryRaw<Array<{ iri: string; project_id: string; as_type: bigint; as_predicate: bigint }>>`
      SELECT i.iri, r.project_id,
             COUNT(*) FILTER (WHERE i.iri = ANY(r.types)) AS as_type,
             COUNT(*) FILTER (WHERE r.props ? i.iri) AS as_predicate
      FROM unnest(${iris}::text[]) AS i(iri)
      JOIN resources r ON r.deleted_at IS NULL AND (i.iri = ANY(r.types) OR r.props ? i.iri)
      GROUP BY i.iri, r.project_id
      ORDER BY i.iri, r.project_id`;
    return rows.map((r) => ({ iri: r.iri, project: r.project_id, asType: Number(r.as_type), asPredicate: Number(r.as_predicate) }));
  } finally {
    await prisma.$disconnect();
  }
}

// ---------------------------------------------------------------------------

async function main() {
  const dryRun = has('--dry-run');
  const ref = arg('--ref') ?? 'main';
  const localFile = arg('--file');

  let text: string;
  let commit: { sha: string; date: string } | null = null;
  let url: string;
  if (localFile) {
    text = readFileSync(path.resolve(localFile), 'utf8');
    url = path.resolve(localFile);
    console.log(`読み込み: ${localFile}（ローカルのファイル）`);
  } else {
    url = `https://raw.githubusercontent.com/${REPO}/${ref}/${FILE_PATH}`;
    console.log(`取得: ${url}`);
    [text, commit] = await Promise.all([fetchText(url), latestCommit(ref)]);
  }
  const oldText = readFileSync(HISREPO_FILE, 'utf8');
  const newParsed = parseTtl(HISREPO_FILE, text, HISREPO_BASE); // throws on invalid Turtle
  const d = diff(summarize(parseTtl(HISREPO_FILE, oldText, HISREPO_BASE)), summarize(newParsed));

  console.log('\n■ HisRePO.ttl の変更');
  if (sha256(oldText) === sha256(text)) console.log('  ファイルは今の写しと同じです');
  const show = (title: string, xs: string[]) => {
    console.log(`  ${title}（${xs.length}）`);
    for (const x of xs) console.log(`    ${x}`);
  };
  show('追加', d.added.map((t) => `${t.category === 'class' ? 'クラス' : '属性'} ${curie(t.iri)}${t.parents.length ? `  ⊂ ${list(t.parents)}` : ''}`));
  show('削除', d.removed.map((t) => `${t.category === 'class' ? 'クラス' : '属性'} ${curie(t.iri)}`));
  show('改名かもしれないもの', d.renamed.map((r) => `${curie(r.from.iri)} → ${curie(r.to.iri)}（${r.why}）`));
  show('定義の変更', d.changed.map((c) => `${curie(c.iri)}: ${c.what.join(' / ')}`));

  // Build the model against the new file without writing anything yet.
  const inputs = readInputs({ hisrepoText: text });
  const model = buildModel(inputs);
  const overlayText = readFileSync(OVERLAY_FILE, 'utf8');

  console.log('\n■ HistAct 側で対応が要るもの');
  let attention = 0;
  const note = (s: string) => {
    attention++;
    console.log(`  - ${s}`);
  };
  for (const e of model.errors) note(`オーバーレイの修正が必要: ${e}`);
  for (const c of model.classes) if (c.inHisRePO && !c.label?.ja) note(`日本語の名前が無いクラス: ${curie(c.iri)}（ontology/histact-overlay.ttl に skos:prefLabel "…"@ja , "…"@en を追加）`);
  for (const p of model.properties) if (p.inHisRePO && !p.label?.ja) note(`日本語の名前が無い属性: ${curie(p.iri)}（ontology/histact-overlay.ttl に skos:prefLabel を追加）`);
  for (const c of model.classes) {
    if (c.inHisRePO && c.kind === null && c.iri.startsWith(NS.hisrepo) && d.added.some((a) => a.iri === c.iri)) {
      note(`新しいクラス ${curie(c.iri)} は prov:Activity / Entity / Agent のどれの下位でもありません（記録の種類としては「史料・成果物」扱い）`);
    }
  }
  const gone = [...d.removed, ...d.renamed.map((r) => r.from)].map((t) => t.iri);
  const refs = codeReferences([...gone, ...d.deprecated.map((t) => t.iri)]);
  for (const iri of gone) {
    const inOverlay = overlayText.includes(curie(iri)) || overlayText.includes(iri);
    if (inOverlay) note(`${curie(iri)} は HisRePO.ttl から無くなりましたが、オーバーレイに残っています`);
    for (const where of refs.get(iri) ?? []) note(`${curie(iri)} を参照しているコード・デモ: ${where}`);
  }
  for (const t of d.deprecated) for (const where of refs.get(t.iri) ?? []) note(`非推奨になった ${curie(t.iri)} を参照: ${where}`);
  if (d.renamed.length || d.removed.length) {
    console.log('    （既存の記録は消えません。型や属性の IRI を書き換えるなら scripts/ontology/rename-iri.ts を使います。docs/ontology/README.md 参照）');
  }
  if (has('--db')) {
    for (const u of await dbUsage([...gone, ...d.deprecated.map((t) => t.iri)])) {
      note(`ローカル DB: プロジェクト ${u.project} で ${curie(u.iri)} を型として ${u.asType} 件、属性として ${u.asPredicate} 件が使っています`);
    }
  }
  if (!attention) console.log('  ありません');

  if (dryRun) {
    console.log('\n--dry-run のため、ファイルは書き換えていません');
    return;
  }
  const previous = JSON.parse(readFileSync(SOURCE_JSON, 'utf8')) as { commit?: string | null };
  if (sha256(oldText) === sha256(text) && (!commit || commit.sha === previous.commit)) {
    console.log('\n写しは最新です。ファイルは書き換えていません');
    const built = runBuild({ check: true, quiet: true });
    if (!built.ok) console.error('generated.ts が ontology/*.ttl と合っていません。npm run ontology:build を実行してください');
    process.exit(built.ok ? 0 : 1);
  }
  writeFileSync(HISREPO_FILE, text);
  const source = {
    repository: `https://github.com/${REPO}`,
    path: FILE_PATH,
    url,
    commit: commit?.sha ?? null,
    commitDate: commit?.date ?? null,
    fetchedAt: new Date().toISOString().slice(0, 10),
  };
  if (localFile) Object.assign(source, { url: `file:${path.relative(ROOT, path.resolve(localFile))}`, commit: null, commitDate: null });
  writeFileSync(SOURCE_JSON, `${JSON.stringify(source, null, 2)}\n`);
  console.log(`\n書き込み: ${path.relative(ROOT, HISREPO_FILE)}, ${path.relative(ROOT, SOURCE_JSON)}`);

  const built = runBuild({ quiet: true });
  if (!built.ok) {
    console.error('\ngenerated.ts は作り直せませんでした。上の「オーバーレイの修正が必要」を直してから npm run ontology:build を実行してください');
    process.exit(1);
  }
  console.log(`${built.changed ? '作り直しました' : '変更なし'}: src/lib/ontology/generated.ts`);
  console.log('次に: npm run typecheck（消えた語を使っている箇所は型エラーになります） → npx tsx scripts/dev/test-ontology.ts → git diff ontology src/lib/ontology');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
