/**
 * Smoke test for the Postgres store against a local DB (never Supabase).
 *   DATABASE_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo npx tsx scripts/dev/smoke-store.ts
 */
import assert from 'node:assert/strict';
import { prisma } from '../../src/lib/db';
import { NS, projectGraphUri } from '../../src/lib/rdf/terms';
import { parseTurtle } from '../../src/lib/rdf/turtle';
import { applyValues, stampTimestamps, validateRequired, validateValues } from '../../src/lib/store/form-values';
import { getProfileForClass } from '../../src/lib/store/profiles';
import { getProvNetwork, getResourceDetail, getTimeline, listInstancesByType } from '../../src/lib/store/queries';
import {
  VersionConflictError, createResource, exportProjectTurtle, ingestSubjects, listReferencing,
  listRevisions, restoreResource, softDeleteResource, updateResource,
} from '../../src/lib/store/resources';

if (!process.env.DATABASE_URL?.includes('127.0.0.1')) throw new Error('refusing to run against a non-local DB');
const P = 'zzsmoke';
const C = `${NS.hisrepo}Collecting`;

async function main() {
  await prisma.resourceRevision.deleteMany({ where: { resource: { projectId: P } } });
  await prisma.resource.deleteMany({ where: { projectId: P } });

  await ingestSubjects(P, parseTurtle(`
    @prefix sh: <http://www.w3.org/ns/shacl#> . @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
    <urn:p> a sh:NodeShape ; sh:targetClass <${C}> ; sh:property <urn:p1>, <urn:p2> .
    <urn:p1> a sh:PropertyShape ; sh:path <http://www.w3.org/2000/01/rdf-schema#label> ; sh:name "タイトル" ; sh:minCount 1 ; sh:datatype xsd:string ; sh:order 0 .
    <urn:p2> a sh:PropertyShape ; sh:path <http://www.w3.org/ns/prov#used> ; sh:name "使用" ; sh:nodeKind sh:IRI ; sh:order 1 .
  `), 'tester');
  const profile = await getProfileForClass(P, C);
  assert.equal(profile?.properties.length, 2);

  assert.equal(validateRequired({}, profile!.properties).length, 1);
  const label = `${NS.rdfs}label`, used = `${NS.prov}used`, extra = 'urn:extra';
  const props = stampTimestamps(applyValues({ [extra]: [{ type: 'literal', value: 'keep', 'xml:lang': 'en' }] },
    { [label]: ['収集 "引用符" \\ テスト'], [used]: ['urn:a', 'urn:b'] }, profile!.properties), { created: true });
  const r = await createResource({ projectId: P, uri: `${projectGraphUri(P)}activities/x`, types: [C], props, userId: 'u1' });
  assert.equal(r.kind, 'activity');
  assert.equal(r.props[used].length, 2);

  const r2 = await updateResource({ projectId: P, id: r.id, expectedVersion: 1, types: [C],
    props: applyValues(r.props, { [label]: ['更新後'] }, profile!.properties), userId: 'u2' });
  assert.equal(r2.version, 2);
  assert.equal(r2.label, '更新後');
  assert.equal(r2.props[used].length, 2, 'multi-values survive an edit that does not touch them');
  assert.equal(r2.props[extra][0]['xml:lang' as never], 'en', 'predicates outside the profile survive');
  await assert.rejects(updateResource({ projectId: P, id: r.id, expectedVersion: 1, types: [C], props: r.props, userId: 'u3' }), VersionConflictError);

  assert.equal((await listReferencing(P, 'urn:a')).length, 1);
  const { turtle } = await exportProjectTurtle(P);
  assert.match(turtle, /更新後/);
  assert.match(turtle, /\\"引用符\\"|更新後/);
  assert.equal(parseTurtle(turtle).length, 4, 'export parses back');

  await softDeleteResource({ projectId: P, id: r.id, userId: 'u2' });
  const revs = await listRevisions(P, r.id);
  assert.deepEqual(revs.map((x) => [x.version, x.deleted]), [[2, true], [1, false]]);
  assert.doesNotMatch((await exportProjectTurtle(P)).turtle, /更新後/);

  const restored = await restoreResource({ projectId: P, id: r.id, toVersion: 1, userId: 'u4' });
  assert.equal(restored.label, '収集 "引用符" \\ テスト');
  assert.equal(restored.deletedAt, null);
  assert.equal((await listRevisions(P, r.id)).length, 3);

  // Roll-back with `keep`: a file attached after the target version stays attached, the text goes back.
  const media = 'http://schema.org/associatedMedia';
  const r4 = await updateResource({ projectId: P, id: r.id, expectedVersion: restored.version, types: [C],
    props: { ...applyValues(restored.props, { [label]: ['添付後'] }, profile!.properties), [media]: [{ type: 'uri', value: 'urn:file1' }] }, userId: 'u5' });
  const keptBack = await restoreResource({ projectId: P, id: r.id, toVersion: 1, expectedVersion: r4.version, userId: 'u5', keep: [media] });
  assert.equal(keptBack.label, '収集 "引用符" \\ テスト', 'text is rolled back');
  assert.deepEqual(keptBack.props[media], [{ type: 'uri', value: 'urn:file1' }], 'attachments added later are kept');
  const plainBack = await restoreResource({ projectId: P, id: r.id, toVersion: r4.version, userId: 'u5' });
  assert.equal(plainBack.label, '添付後');
  const dropped = await restoreResource({ projectId: P, id: r.id, toVersion: 1, userId: 'u5' });
  assert.equal(dropped.props[media], undefined, 'without keep the snapshot is restored as it was');

  const typed = applyValues({}, { 'urn:lang': [{ value: 'Collecting', lang: 'en' }], 'urn:date': [{ value: '2019-07', datatype: 'http://www.w3.org/2001/XMLSchema#gYearMonth' }], 'urn:link': [{ value: 'urn:x', type: 'uri' }] }, []);
  assert.deepEqual(typed['urn:lang'][0], { type: 'literal', value: 'Collecting', 'xml:lang': 'en' });
  assert.equal(typed['urn:date'][0].type === 'literal' && typed['urn:date'][0].datatype, 'http://www.w3.org/2001/XMLSchema#gYearMonth');
  assert.equal(typed['urn:link'][0].type, 'uri');
  assert.equal(validateValues({ 'urn:link': [{ value: 'not an iri', type: 'uri' }] }, []).length, 1);

  // Historical dates (src/lib/dates): plain strings are normalized, the written text is kept alongside.
  const started = `${NS.prov}startedAtTime`, ended = `${NS.prov}endedAtTime`;
  const startedText = `${NS.hisrepo}startedAtTimeText`, endedText = `${NS.hisrepo}endedAtTimeText`;
  const XSD = NS.xsd, EDTF = 'http://id.loc.gov/datatypes/edtf/EDTF';
  const dateShapes = [{ path: started, name: '開始日', datatype: `${XSD}dateTime`, maxCount: 1 }, { path: ended, name: '終了日', datatype: `${XSD}dateTime`, maxCount: 1 }] as unknown as typeof profile.properties;
  assert.deepEqual(validateValues({ [started]: ['天保5年'], [ended]: ['2026/9/10'] }, dateShapes), []);
  assert.equal(validateValues({ [started]: ['あした'] }, dateShapes).length, 1, 'unreadable date is rejected');
  assert.equal(validateValues({ [started]: [{ value: '天保5年', datatype: EDTF }] }, dateShapes).length, 1, 'EDTF lexical is checked');
  assert.deepEqual(validateValues({ [started]: [{ value: '1830/1844', datatype: EDTF }] }, dateShapes), []);
  const dated = applyValues({}, { [started]: ['天保5年'], [ended]: ['2026/9/10'] }, dateShapes);
  assert.deepEqual(dated[started], [{ type: 'literal', value: '1834', datatype: `${XSD}gYear` }]);
  assert.deepEqual(dated[startedText], [{ type: 'literal', value: '天保5年' }]);
  assert.deepEqual(dated[ended], [{ type: 'literal', value: '2026-09-10', datatype: `${XSD}date` }]);
  assert.equal(dated[endedText], undefined, 'a Western date needs no written text');
  const approx = applyValues(dated, { [started]: ['1834年頃'] }, dateShapes);
  assert.deepEqual(approx[started], [{ type: 'literal', value: '1834~', datatype: EDTF }]);
  assert.deepEqual(approx[startedText], [{ type: 'literal', value: '1834年頃' }]);
  const retyped = applyValues(approx, { [started]: [{ value: '1834~', datatype: EDTF }] }, dateShapes);
  assert.deepEqual(retyped[startedText], [{ type: 'literal', value: '1834年頃' }], 're-sending the stored typed value keeps its text');
  const western = applyValues(approx, { [started]: ['1834'] }, dateShapes);
  assert.equal(western[startedText], undefined, 'replacing the date drops the old text');
  const period = applyValues({}, { [started]: ['天保年間'] }, []);
  assert.deepEqual(period[started], [{ type: 'literal', value: '1830/1844', datatype: EDTF }], 'known date predicates work without a profile (CLI)');
  const own = applyValues({}, { [started]: [{ value: '1834', datatype: `${XSD}gYear` }], [startedText]: ['天保五年'] }, []);
  assert.deepEqual(own[startedText], [{ type: 'literal', value: '天保五年' }], 'an explicitly sent text wins');
  const dr = await createResource({ projectId: P, uri: `${projectGraphUri(P)}activities/d`, types: [C], props: stampTimestamps(dated, { created: true }), userId: 'u1' });
  assert.equal(dr.startedAt, '1834');
  assert.match((await exportProjectTurtle(P)).turtle, /天保5年/);

  // Ancient dates (C-03): 前44年 sorts before 後14年 in the by-type list and the timeline.
  const I = `${NS.hisrepo}Interpreting`;
  const ancient: Array<[string, string]> = [['後14年', 'aug'], ['前44年', 'caesar'], ['前27年〜後14年', 'principate'], ['前100年', 'marius'], ['2世紀中頃', 'antonine']];
  for (const [when, name] of ancient) {
    await createResource({ projectId: P, uri: `${projectGraphUri(P)}activities/${name}`, types: [I], props: stampTimestamps(applyValues({}, { [label]: [name], [started]: [when] }, []), { created: true }), userId: 'u1' });
  }
  const listed = await listInstancesByType(P, 'activity', [I], { includeSubclasses: false, limit: 3, offset: 1 });
  assert.equal(listed.total, 5);
  assert.deepEqual(listed.items.map((i) => i.label), ['caesar', 'principate', 'aug'], 'by-type list pages in time order (100 BC, 44 BC, 27 BC–AD 14, AD 14, …)');
  const timeline = (await getTimeline(P)).filter((a) => a.types.includes(I)).map((a) => a.label);
  assert.deepEqual(timeline, ['marius', 'caesar', 'principate', 'aug', 'antonine']);
  const antonine = await prisma.resource.findFirst({ where: { projectId: P, uri: `${projectGraphUri(P)}activities/antonine` } });
  assert.equal(antonine?.startedAt, '0134~/0166~');
  assert.deepEqual((antonine?.props as Record<string, Array<{ value: string }>>)[startedText], [{ type: 'literal', value: '2世紀中頃' }]);

  // C-02: an output named only in the activity's できた成果 (prov:generated) is shown as generated by it,
  // but nothing is written to the output and the export has only what was stored.
  const generated = `${NS.prov}generated`, wasGeneratedBy = `${NS.prov}wasGeneratedBy`;
  const figureUri = `${projectGraphUri(P)}entities/figure`;
  const figure = await createResource({ projectId: P, uri: figureUri, types: [`${NS.schema}ImageObject`], props: stampTimestamps({ [label]: [{ type: 'literal', value: 'figure' }] }, { created: true }), userId: 'u1' });
  const analysisUri = `${projectGraphUri(P)}activities/analysis`;
  await createResource({ projectId: P, uri: analysisUri, types: [C], props: stampTimestamps({ [label]: [{ type: 'literal', value: 'analysis' }], [generated]: [{ type: 'uri', value: figureUri }] }, { created: true }), userId: 'u1' });
  const fig = (await getResourceDetail(P, { resourceId: figure.id }))!;
  assert.equal(fig.properties.some((x) => x.predicate === wasGeneratedBy), false, 'nothing stored on the output');
  assert.deepEqual(fig.inferredProperties.map((x) => [x.predicate, x.value, x.inverseOf]), [[wasGeneratedBy, analysisUri, generated]]);
  assert.equal((await prisma.resource.findUnique({ where: { id: figure.id } }))?.version, 1, 'the output record is not touched');
  const entityList = await listInstancesByType(P, 'entity', [`${NS.schema}ImageObject`], { includeSubclasses: false, limit: 10, offset: 0 });
  assert.deepEqual((entityList.items[0].wasGeneratedByList as Array<{ value: string; inferred?: boolean }>).map((v) => [v.value, v.inferred]), [[analysisUri, true]]);
  const net = await getProvNetwork(P, { center: figureUri, depth: 1, maxNodes: 50 });
  assert.deepEqual(net.edges.map((e) => [e.source, e.predicate, e.target, e.stated]), [[figureUri, wasGeneratedBy, analysisUri, [generated]]]);
  const exported = parseTurtle((await exportProjectTurtle(P)).turtle);
  const figSubject = exported.find((x) => x.uri === figureUri)!;
  assert.equal(figSubject.props[wasGeneratedBy], undefined, 'the export does not add the inverse triple');
  // Once the output states it too, it is a stored value, not an inferred one.
  await updateResource({ projectId: P, id: figure.id, expectedVersion: 1, types: figure.types, props: { ...figure.props, [wasGeneratedBy]: [{ type: 'uri', value: analysisUri }] }, userId: 'u1' });
  const both = (await getResourceDetail(P, { resourceId: figure.id }))!;
  assert.deepEqual(both.inferredProperties, []);
  assert.deepEqual((await getProvNetwork(P, { center: figureUri, depth: 1, maxNodes: 50 })).edges[0].stated.sort(), [generated, wasGeneratedBy].sort());
  const act = (await getResourceDetail(P, { uri: analysisUri }))!;
  assert.equal(act.related?.generated[0].direction, 'both');

  console.log('smoke-store: all assertions passed');
}
main().finally(() => prisma.$disconnect());
