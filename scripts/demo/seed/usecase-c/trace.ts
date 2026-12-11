/**
 * Machine-readability check of use case C: read an exported Turtle file with n3 and walk
 * the PROV chain back from every hisrepo:HistoricalDescription, the way a SPARQL property path
 *   ?desc (prov:wasDerivedFrom|prov:wasGeneratedBy|^prov:generated|prov:used)+ ?x
 * would, reporting the datasets, scripts (with version and repository) and software agents reached.
 * Uses only PROV-O / schema.org terms (no HistAct-specific ones), so any RDF consumer can do the same.
 *
 * 使い方: npx tsx scripts/demo/seed/usecase-c/trace.ts <export.ttl>
 * 終了コード: 0 = すべての叙述からデータセットとスクリプトまでたどれた / 1 = たどれない叙述がある
 */
import { readFileSync } from 'node:fs';
import { Parser, Store, type Term } from 'n3';

const PROV = 'http://www.w3.org/ns/prov#';
const SCHEMA = 'http://schema.org/';
const HISREPO = 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

const file = process.argv[2];
if (!file) {
  console.error('usage: trace.ts <export.ttl>');
  process.exit(2);
}
const store = new Store(new Parser().parse(readFileSync(file, 'utf8')));
const objects = (s: string, p: string) => store.getObjects(s, p, null);
const types = (s: string) => objects(s, RDF_TYPE).map((t) => t.value);
const first = (s: string, p: string) => objects(s, p)[0]?.value;
const label = (s: string) => first(s, RDFS_LABEL) ?? s;
const nodeOf = (t: Term) => (t.termType === 'NamedNode' ? t.value : null);

/** One step back in provenance: derived-from entities, the generating activity, an activity's inputs. */
const BACK = [`${PROV}wasDerivedFrom`, `${PROV}wasGeneratedBy`, `${PROV}used`];

let failed = 0;
const descriptions = store.getSubjects(RDF_TYPE, `${HISREPO}HistoricalDescription`, null).map((t) => t.value);
if (!descriptions.length) {
  console.log('  叙述が見つかりません');
  process.exit(1);
}
for (const desc of descriptions) {
  const depth = new Map<string, number>([[desc, 0]]);
  const queue = [desc];
  while (queue.length) {
    const x = queue.shift()!;
    // prov:generated is the inverse of prov:wasGeneratedBy (PROV-O owl:inverseOf); records made
    // from an activity's できた成果 field carry only the activity's prov:generated.
    for (const a of store.getSubjects(`${PROV}generated`, x, null)) {
      if (a.termType === 'NamedNode' && !depth.has(a.value)) {
        depth.set(a.value, depth.get(x)! + 1);
        queue.push(a.value);
      }
    }
    for (const p of BACK) {
      for (const o of objects(x, p)) {
        const y = nodeOf(o);
        if (y && !depth.has(y)) {
          depth.set(y, depth.get(x)! + 1);
          queue.push(y);
        }
      }
    }
  }
  const reached = [...depth.keys()];
  const datasets = reached.filter((x) => types(x).includes(`${SCHEMA}Dataset`));
  const scripts = reached.filter((x) => types(x).includes(`${SCHEMA}SoftwareSourceCode`));
  const figures = reached.filter((x) => types(x).includes(`${SCHEMA}ImageObject`));
  const software = [...new Set(reached.flatMap((x) => objects(x, `${PROV}wasAssociatedWith`).map((t) => t.value)))].filter((a) => types(a).includes(`${PROV}SoftwareAgent`));
  console.log(`  叙述「${label(desc)}」から ${reached.length - 1} 件をたどれた`);
  for (const f of figures) console.log(`    図: ${label(f)}（${depth.get(f)} 段、画像 ${objects(f, `${SCHEMA}associatedMedia`).length} 件）`);
  for (const d of datasets) console.log(`    データセット: ${label(d)}（版 ${first(d, `${SCHEMA}version`) ?? '記録なし'}、${depth.get(d)} 段）`);
  for (const s of scripts) {
    console.log(`    スクリプト: ${label(s)}（版 ${first(s, `${SCHEMA}version`) ?? '記録なし'}、${first(s, `${SCHEMA}codeRepository`) ?? '置き場所の記録なし'}、${depth.get(s)} 段）`);
  }
  for (const a of software) console.log(`    ソフトウェア・AI: ${label(a)}（版 ${first(a, `${SCHEMA}softwareVersion`) ?? '記録なし'}）`);
  if (!datasets.length || !scripts.length) {
    failed++;
    console.log('    → データセットかスクリプトまでたどれません');
  }
}
process.exit(failed ? 1 : 0);
