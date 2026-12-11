/**
 * Rewrite a class or property IRI in stored records after an ontology rename
 * (e.g. hisrepo:Colligating → hisrepo:Synthesizing). Dry run by default.
 *
 *   DATABASE_URL=… npx tsx scripts/ontology/rename-iri.ts --from hisrepo:Colligating --to hisrepo:Synthesizing --project zzexample
 *   DATABASE_URL=… npx tsx scripts/ontology/rename-iri.ts --from … --to … --all-projects
 *   … --apply            actually write (otherwise only counts are shown)
 *   … --user <id>        user recorded in the revisions (default: ontology-rename)
 *   … --allow-remote     required when DATABASE_URL is not 127.0.0.1 / localhost
 *
 * What is rewritten in each record (resources.types / resources.props):
 *   - rdf:type values                         (a record of the old class)
 *   - predicate keys                          (values stored under the old property; merged with
 *                                              values already under the new one, duplicates dropped)
 *   - IRI values                              (links to the old term: sh:targetClass, sh:class, sh:path,
 *                                              rdfs:subClassOf, schema:additionalType …)
 * Each change goes through updateResource(): the version is checked, the previous
 * content is kept as a revision (restorable from the history screen), the kind is
 * re-derived and dcterms:modified is stamped.
 *
 * Not rewritten: a record whose own IRI is the old term (a project's own rdfs:Class
 * declaration) — declare the new term instead. The public triple store (Dydra)
 * follows at its next sync. See docs/ontology/README.md.
 */
import { prisma } from '../../src/lib/db';
import { termKey, type Props, type RdfTerm } from '../../src/lib/rdf/terms';
import { expandCurie } from '../../src/lib/rdf/display';
import { stampTimestamps } from '../../src/lib/store/form-values';
import { VersionConflictError, updateResource } from '../../src/lib/store/resources';
import { CLASS_BY_IRI, PROPERTY_BY_IRI } from '../../src/lib/ontology';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(name);

function iriOf(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} を指定してください（例: ${name} hisrepo:Colligating）`);
  const iri = expandCurie(value) ?? value.replace(/^<|>$/g, '');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(iri)) throw new Error(`${name}: IRI か接頭辞付きの名前にしてください（${value}）`);
  return iri;
}

export type RenameChange = { types: number; predicates: number; values: number };

/** The record with `from` replaced by `to`; null when nothing changes. */
export function renameInRecord(types: string[], props: Props, from: string, to: string): { types: string[]; props: Props; change: RenameChange } | null {
  const change: RenameChange = { types: 0, predicates: 0, values: 0 };
  const nextTypes = [...new Set(types.map((t) => (t === from ? (change.types++, to) : t)))];
  const next: Props = {};
  const put = (predicate: string, terms: RdfTerm[]) => {
    const seen = new Set((next[predicate] ?? []).map(termKey));
    next[predicate] = [...(next[predicate] ?? []), ...terms.filter((t) => !seen.has(termKey(t)) && seen.add(termKey(t)))];
  };
  for (const [predicate, terms] of Object.entries(props)) {
    const key = predicate === from ? (change.predicates++, to) : predicate;
    put(key, terms.map((t) => (t.type === 'uri' && t.value === from ? (change.values++, { type: 'uri' as const, value: to }) : t)));
  }
  return change.types || change.predicates || change.values ? { types: nextTypes, props: next, change } : null;
}

async function main() {
  const from = iriOf(arg('--from'), '--from');
  const to = iriOf(arg('--to'), '--to');
  if (from === to) throw new Error('--from と --to が同じです');
  const projects = process.argv.flatMap((a, i) => (process.argv[i - 1] === '--project' ? [a] : []));
  if (!projects.length && !has('--all-projects')) throw new Error('--project <id>（複数可）か --all-projects を指定してください');
  const apply = has('--apply');
  const userId = arg('--user') ?? 'ontology-rename';

  const url = process.env.DATABASE_URL ?? '';
  const host = /@([^:/]+)/.exec(url)?.[1] ?? '(unknown)';
  if (!url) throw new Error('DATABASE_URL を指定してください');
  if (!['127.0.0.1', 'localhost'].includes(host) && !has('--allow-remote')) {
    throw new Error(`DATABASE_URL の接続先が ${host} です。ローカル以外に対して実行するときは --allow-remote を付けてください`);
  }

  console.log(`${apply ? '書き換え' : '確認のみ（--apply で書き換え）'}: <${from}> → <${to}>  （DB: ${host}）`);
  if (!CLASS_BY_IRI.has(to) && !PROPERTY_BY_IRI.has(to)) {
    console.log(`  注意: <${to}> は組み込みのオントロジー（src/lib/ontology/generated.ts）にありません。`);
    console.log('        先に npm run ontology:update / ontology:build を済ませないと、記録の種類（作業・史料・人）の判定や画面の名前が付きません');
  }
  const needle = `%${JSON.stringify(from).slice(1, -1)}%`;
  const rows = await prisma.$queryRaw<Array<{ id: string; project_id: string; uri: string }>>`
    SELECT id, project_id, uri FROM resources
    WHERE deleted_at IS NULL
      AND (${projects.length === 0} OR project_id = ANY(${projects}::text[]))
      AND (${from} = ANY(types) OR props::text LIKE ${needle} OR uri = ${from})
    ORDER BY project_id, uri`;

  const totals: RenameChange & { records: number; conflicts: number } = { types: 0, predicates: 0, values: 0, records: 0, conflicts: 0 };
  for (const row of rows) {
    const r = await prisma.resource.findUniqueOrThrow({ where: { id: row.id } });
    if (r.uri === from) console.log(`  注意: ${r.projectId} に <${from}> そのものを主語とする記録があります（プロジェクトの語彙の宣言）。これは書き換えません`);
    const renamed = renameInRecord(r.types, r.props as Props, from, to);
    if (!renamed) continue;
    totals.records++;
    totals.types += renamed.change.types;
    totals.predicates += renamed.change.predicates;
    totals.values += renamed.change.values;
    const what = [
      renamed.change.types && '型',
      renamed.change.predicates && '属性',
      renamed.change.values && `リンク ${renamed.change.values} 個`,
    ].filter(Boolean).join('・');
    console.log(`  ${r.projectId} ${r.uri}（${what}）`);
    if (!apply) continue;
    try {
      await updateResource({
        projectId: r.projectId,
        id: r.id,
        expectedVersion: r.version,
        types: renamed.types,
        props: stampTimestamps(renamed.props, { created: false }),
        userId,
      });
    } catch (e) {
      if (!(e instanceof VersionConflictError)) throw e;
      totals.conflicts++;
      console.log('    同時に編集されたため飛ばしました。もう一度実行してください');
    }
  }
  console.log(
    `\n${totals.records} 件の記録（型 ${totals.types}、属性 ${totals.predicates}、リンク ${totals.values}）${apply ? 'を書き換えました' : 'が対象です'}` +
      (totals.conflicts ? `。${totals.conflicts} 件は同時編集のため飛ばしました` : '')
  );
}

if (require.main === module) {
  main()
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
