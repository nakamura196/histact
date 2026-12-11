/**
 * Sanity checks of the built-in ontology (src/lib/ontology/generated.ts). Pure; no DB.
 *   npx tsx scripts/dev/test-ontology.ts
 *
 * - generated.ts matches ontology/*.ttl (same as npm run ontology:check)
 * - every class and property declared in HisRePO.ttl has a Japanese name
 * - classes used by the standard form settings, the glossary, the kind chooser,
 *   the Excel template and the demo seed profiles exist, and their kinds resolve
 * - date properties pair with their written-text properties
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  CLASS_BY_IRI, KIND_ROOT_CLASS, ONTOLOGY_CLASSES, ONTOLOGY_PROPERTIES, PROPERTY_BY_IRI, TERM,
  browseTreeClasses, chooserGroups, listedPredicates, offeredClasses, treeParentOf,
} from '../../src/lib/ontology';
import { CLASS_TERMS, KIND_GROUPS, PREDICATE_TERMS, classLabel } from '../../src/lib/ui/glossary';
import { STANDARD_PROFILES } from '../../src/lib/profiles/standard/profiles';
import { FIELD_TEMPLATES } from '../../src/lib/profiles/standard/fields';
import { ACTIVITY_CLASSES, AGENT_CLASSES, FILE_CLASSES, PLACE_CLASSES, classify } from '../../src/lib/store/classify';
import { HISREPO_DATE_TEXT_PROPERTIES, KNOWN_DATE_PREDICATES, dateTextPredicate } from '../../src/lib/dates';
import { SOURCE_CLASSES, WORK_CLASSES } from '../../src/lib/excel/workbook';
import { runBuild } from '../ontology/build';
import { renameInRecord } from '../ontology/rename-iri';

let failures = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failures++;
    console.error(`FAIL ${name}\n     ${(e as Error).message.split('\n').join('\n     ')}`);
  }
}

const ROOT = path.resolve(__dirname, '../..');
const kinds = ['activity', 'entity', 'agent'] as const;

check('generated.ts is up to date with ontology/*.ttl', () => {
  const r = runBuild({ check: true, quiet: true });
  assert.deepEqual(r.errors, []);
  assert.equal(r.changed, false, 'run npm run ontology:build');
});

check('every class declared in HisRePO.ttl has a Japanese and English name', () => {
  const missing = ONTOLOGY_CLASSES.filter((c) => c.inHisRePO && (!c.label?.ja || !c.label?.en)).map((c) => c.iri);
  assert.deepEqual(missing, []);
  assert.ok(ONTOLOGY_CLASSES.filter((c) => c.inHisRePO).length >= 20, 'HisRePO.ttl classes were read');
});

check('every property declared in HisRePO.ttl has a Japanese name', () => {
  const missing = ONTOLOGY_PROPERTIES.filter((p) => p.inHisRePO && !p.label?.ja).map((p) => p.iri);
  assert.deepEqual(missing, []);
});

check('kind roots resolve to their kinds', () => {
  for (const k of kinds) assert.equal(CLASS_BY_IRI.get(KIND_ROOT_CLASS[k])?.kind, k);
  assert.equal(CLASS_BY_IRI.get(TERM.hisrepo.Colligating)?.kind, 'activity', 'Colligating ⊂ Interpreting ⊂ prov:Activity');
  assert.equal(CLASS_BY_IRI.get(TERM.hisrepo.PrimarySource)?.kind, 'entity');
  assert.equal(CLASS_BY_IRI.get(TERM.schema.Person)?.kind, 'agent', 'histact:treeParent prov:Agent');
});

check('classes of every HisRePO subclass of prov:Activity are activities', () => {
  for (const c of ONTOLOGY_CLASSES) {
    if (c.parents.includes(TERM.prov.Activity)) assert.equal(c.kind, 'activity', c.iri);
  }
  assert.deepEqual([...ACTIVITY_CLASSES].sort(), ONTOLOGY_CLASSES.filter((c) => c.kind === 'activity').map((c) => c.iri).sort());
});

check('digital history kinds: datasets, scripts and figures are sources & outputs, software is an agent', () => {
  for (const c of [TERM.schema.Dataset, TERM.schema.SoftwareSourceCode, TERM.schema.ImageObject]) {
    assert.equal(CLASS_BY_IRI.get(c)?.kind, 'entity', c);
    assert.equal(classify([c]), 'entity', c);
  }
  assert.equal(CLASS_BY_IRI.get(TERM.prov.SoftwareAgent)?.kind, 'agent');
  const ids = new Set(STANDARD_PROFILES.map((sp) => sp.id));
  for (const id of ['dataset', 'script', 'software', 'figure']) assert.ok(ids.has(id), id);
});

check('standard form settings target known classes of a record kind, with glossary names', () => {
  for (const sp of STANDARD_PROFILES) {
    const c = CLASS_BY_IRI.get(sp.targetClass);
    assert.ok(c, `${sp.id}: ${sp.targetClass} is not in the ontology`);
    assert.ok(c.kind, `${sp.id}: kind of ${sp.targetClass} does not resolve`);
    assert.ok(CLASS_TERMS[sp.targetClass], `${sp.id}: no glossary name`);
    assert.notEqual(classify([sp.targetClass]), 'other');
  }
});

check('field templates use known predicates with glossary names', () => {
  for (const t of FIELD_TEMPLATES) {
    if (!t.path) continue;
    assert.ok(PROPERTY_BY_IRI.get(t.path), `${t.id}: ${t.path} is not in the ontology`);
    assert.ok(PREDICATE_TERMS[t.path], `${t.id}: no glossary name`);
  }
});

check('glossary entries are ontology terms with both languages', () => {
  for (const [iri, t] of Object.entries(CLASS_TERMS)) {
    assert.ok(CLASS_BY_IRI.has(iri), iri);
    assert.ok(t.ja && t.en, iri);
  }
  for (const [iri, t] of Object.entries(PREDICATE_TERMS)) {
    assert.ok(PROPERTY_BY_IRI.has(iri), iri);
    assert.ok(t.ja && t.en, iri);
  }
  assert.equal(classLabel(TERM.hisrepo.Collecting, 'ja'), '史料の調査・収集');
});

check('kind chooser groups and the Excel template list classes of the right kind', () => {
  assert.deepEqual(KIND_GROUPS, chooserGroups());
  for (const k of kinds) {
    assert.ok(KIND_GROUPS[k].length > 0, `no card groups for ${k}`);
    for (const g of KIND_GROUPS[k]) {
      for (const c of g.classes) {
        const cls = CLASS_BY_IRI.get(c);
        assert.ok(cls, c);
        assert.ok(cls.kind === k || cls.kind === null, `${c} (${cls.kind}) in a ${k} card group`);
        assert.ok(CLASS_TERMS[c], `${c}: no glossary name`);
      }
    }
  }
  for (const c of WORK_CLASSES) assert.equal(CLASS_BY_IRI.get(c)?.kind, 'activity', c);
  for (const c of SOURCE_CLASSES) assert.equal(CLASS_BY_IRI.get(c)?.kind, 'entity', c);
});

check('built-in trees: parents are in the same tree, roots first', () => {
  for (const k of kinds) {
    for (const list of [offeredClasses(k), browseTreeClasses(k)]) {
      assert.ok(list.some((c) => c.uri === KIND_ROOT_CLASS[k]), `${k}: root missing`);
      const uris = new Set(list.map((c) => c.uri));
      for (const c of list) {
        if (c.uri === KIND_ROOT_CLASS[k]) assert.equal(c.parent, null);
        else assert.ok(c.parent && uris.has(c.parent), `${k}: parent of ${c.uri} (${c.parent}) is not in the list`);
      }
    }
  }
  assert.equal(treeParentOf(CLASS_BY_IRI.get(TERM.hisrepo.Interpreting)!), TERM.prov.Activity, 'hico:InterpretationAct is not in the activity tree');
});

check('entity groups and agents', () => {
  assert.ok(PLACE_CLASSES.has(TERM.prov.Location));
  assert.ok(FILE_CLASSES.has(TERM.schema.MediaObject));
  assert.ok(AGENT_CLASSES.has(TERM.prov.Person));
  for (const c of [...PLACE_CLASSES, ...FILE_CLASSES]) assert.notEqual(CLASS_BY_IRI.get(c)?.kind, 'activity');
});

check('date properties pair with written-text properties', () => {
  assert.equal(KNOWN_DATE_PREDICATES.size, 10); // + schema:datePublished (2026-11-01)
  for (const p of KNOWN_DATE_PREDICATES) {
    const text = HISREPO_DATE_TEXT_PROPERTIES.get(p);
    assert.ok(text, `${p}: no written-text property`);
    assert.equal(dateTextPredicate(p), text);
    assert.equal(PROPERTY_BY_IRI.get(text)?.dateOf, p);
    assert.equal(text, `${TERM.hisrepo.dateAsWritten.replace(/dateAsWritten$/, '')}${p.split(/[/#]/).pop()}Text`);
  }
});

check('listed predicates have labels and valid suggestions', () => {
  const list = listedPredicates();
  assert.equal(list.length, 38); // + schema:runtimePlatform (2026-09-28), + 9 bibliographic (2026-11-01), + dcterms:source, hisrepo:sourceLocator, cito:supports/qualifies/disputes (2026-12-09)
  for (const p of list) {
    assert.ok(PREDICATE_TERMS[p.uri], p.uri);
    if (p.suggested.class) assert.ok(CLASS_BY_IRI.get(p.suggested.class)?.kind, p.uri);
  }
});

check('demo seed profiles and demo data use known classes', () => {
  const dir = path.join(ROOT, 'scripts/demo/seed');
  const text = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readFileSync(path.join(dir, f), 'utf8')).join('\n')
    + readFileSync(path.join(ROOT, 'scripts/demo/demo-data.ttl'), 'utf8');
  const hisrepo = TERM.hisrepo.Collecting.replace(/Collecting$/, '');
  const used = new Set<string>();
  for (const m of text.matchAll(/hisrepo:([A-Za-z]\w*)/g)) used.add(hisrepo + m[1]);
  for (const m of text.matchAll(/HisRePO\.ttl#([A-Za-z]\w*)/g)) used.add(hisrepo + m[1]);
  const unknown = [...used].filter((iri) => !CLASS_BY_IRI.has(iri) && !PROPERTY_BY_IRI.has(iri));
  assert.deepEqual(unknown, []);
});

check('rename-iri rewrites types, predicate keys and links, merging duplicates', () => {
  const from = TERM.hisrepo.Colligating;
  const to = 'urn:x:New';
  const r = renameInRecord([from, TERM.prov.Activity], {
    [from]: [{ type: 'literal', value: 'a' }],
    [to]: [{ type: 'literal', value: 'a' }, { type: 'literal', value: 'b' }],
    [TERM.rdfs.label]: [{ type: 'literal', value: from }, { type: 'uri', value: from }],
  }, from, to);
  assert.ok(r);
  assert.deepEqual(r.types, [to, TERM.prov.Activity]);
  assert.deepEqual(r.props[to].map((t) => t.value), ['a', 'b']);
  assert.equal(r.props[from], undefined);
  assert.deepEqual(r.props[TERM.rdfs.label], [{ type: 'literal', value: from }, { type: 'uri', value: to }], 'literals are left alone');
  assert.deepEqual(r.change, { types: 1, predicates: 1, values: 1 });
  assert.equal(renameInRecord([TERM.prov.Activity], {}, from, to), null);
});

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall ontology checks passed');
