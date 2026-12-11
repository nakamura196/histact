/**
 * Tests for the field-by-field merge used when a save hits 409 (U-19). Pure; no DB.
 *   npx tsx scripts/dev/test-merge.ts
 */
import assert from 'node:assert/strict';
import { applyChoice, mergeFields, unionValues, unresolvedPaths, type MergeOptions } from '../../src/lib/store/merge-values';
import { buildFields, rowMergeOptions, rowsFromProps, toValues, type FormRows, type Row } from '../../src/components/resources/lib/fields';
import { NS, XSD_DATETIME, literal, type Props } from '../../src/lib/rdf/terms';
import { XSD_GYEAR, dateTextPredicate } from '../../src/lib/dates';
import type { Profile } from '../../src/types/activity';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

// --- generic merge on plain strings ---------------------------------------
const str: MergeOptions<string> = { key: (v) => v.trim(), isEmpty: (v) => !v.trim() };
const paths = ['title', 'desc', 'start', 'tags'];

test('auto-merge both directions, unchanged and converged fields', () => {
  const base = { title: ['A'], desc: ['old'], start: ['1834'], tags: ['x'] };
  const mine = { title: ['A2'], desc: ['old'], start: ['1835'], tags: ['x', 'y'] };
  const theirs = { title: ['A'], desc: ['new'], start: ['1834'], tags: ['x', 'y '] };
  const m = mergeFields(paths, base, mine, theirs, str);
  assert.deepEqual(
    m.map((f) => [f.path, f.status]),
    [['title', 'mine'], ['desc', 'theirs'], ['start', 'mine'], ['tags', 'same']]
  );
  assert.deepEqual(m[0].resolved, ['A2']);
  assert.deepEqual(m[1].resolved, ['new']);
  assert.deepEqual(unresolvedPaths(m, {}), []);
});

test('true conflict needs a choice; mine / theirs / both', () => {
  const [f] = mergeFields(['tags'], { tags: ['x'] }, { tags: ['x', 'y'] }, { tags: ['z', 'x'] }, str);
  assert.equal(f.status, 'conflict');
  assert.equal(f.resolved, null);
  assert.deepEqual(unresolvedPaths([f], {}), ['tags']);
  assert.deepEqual(unresolvedPaths([f], { tags: 'mine' }), []);
  assert.deepEqual(applyChoice(f, undefined, str), null);
  assert.deepEqual(applyChoice(f, 'mine', str), ['x', 'y']);
  assert.deepEqual(applyChoice(f, 'theirs', str), ['z', 'x']);
  assert.deepEqual(applyChoice(f, 'both', str), ['z', 'x', 'y']);
});

test('deleted vs edited is a conflict; deleted vs untouched keeps the deletion', () => {
  const [c] = mergeFields(['desc'], { desc: ['old'] }, { desc: [''] }, { desc: ['new'] }, str);
  assert.equal(c.status, 'conflict');
  const [d] = mergeFields(['desc'], { desc: ['old'] }, { desc: [] }, { desc: ['old'] }, str);
  assert.equal(d.status, 'mine');
  assert.deepEqual(d.resolved, []);
  const [e] = mergeFields(['desc'], { desc: ['old'] }, { desc: ['old'] }, {}, str);
  assert.equal(e.status, 'theirs');
  assert.deepEqual(e.resolved, []);
});

test('empty input rows do not count as a change; union drops empties and duplicates', () => {
  const [f] = mergeFields(['tags'], { tags: ['x'] }, { tags: ['x', ''] }, { tags: ['x'] }, str);
  assert.equal(f.status, 'unchanged');
  assert.deepEqual(unionValues('tags', ['a', ''], ['a ', 'b', ''], str), ['a', 'b']);
});

// --- form rows: typed values ------------------------------------------------
const DESC = `${NS.schema}description`;
const LABEL = `${NS.rdfs}label`;
const START = `${NS.prov}startedAtTime`;
const START_TEXT = dateTextPredicate(START);
const USED = `${NS.prov}used`;
const profile = {
  properties: [
    { path: START, name: '開始日', datatype: XSD_DATETIME, maxCount: 1 },
    { path: USED, name: '使った史料', nodeKind: `${NS.sh}IRI`, maxCount: null },
    { path: `${NS.dcterms}alternative`, name: '別名', datatype: `${NS.rdf}langString`, maxCount: null },
  ],
} as unknown as Profile;
const fields = buildFields(profile, 'activity', 'ja');
const opts = rowMergeOptions(fields);
const ALT = fields[fields.length - 1].path;
const fieldPaths = fields.map((f) => f.path);

const baseProps: Props = {
  [LABEL]: [literal('五人組帳の調査', null, null)],
  [DESC]: [literal('初回', null, null)],
  [START]: [literal('1834', XSD_GYEAR)],
  [USED]: [{ type: 'uri', value: 'https://example.org/s/1' }],
  [ALT]: [literal('Goningumi', null, 'en')],
};
const rows = (props: Props) => rowsFromProps(fields, props, 'ja');
const edit = (r: FormRows, path: string, list: Row[]): FormRows => ({ ...r, [path]: list });
const status = (m: ReturnType<typeof mergeFields<Row>>, path: string) => m.find((f) => f.path === path)!.status;

test('rows: I change title + date, they change description → both kept automatically', () => {
  const base = rows(baseProps);
  let mine = edit(base, LABEL, [{ ...base[LABEL][0], value: '五人組帳の調査（続）' }]);
  mine = edit(mine, START, [{ value: '天保6年' }]);
  const theirs = rows({ ...baseProps, [DESC]: [literal('二回目の所見', null, null)] });
  const m = mergeFields(fieldPaths, base, mine, theirs, opts);
  assert.equal(status(m, LABEL), 'mine');
  assert.equal(status(m, START), 'mine');
  assert.equal(status(m, DESC), 'theirs');
  assert.equal(status(m, USED), 'unchanged');
  const merged = Object.fromEntries(m.map((f) => [f.path, f.resolved!]));
  // Saved against the latest: only my fields differ from it.
  const values = toValues(fields, merged, [LABEL, START]);
  assert.deepEqual(values[LABEL], ['五人組帳の調査（続）']);
  assert.deepEqual(values[START], [{ value: '1835', type: 'literal', datatype: XSD_GYEAR }]);
  assert.ok(Object.values(values).length >= 2);
});

test('rows: date typed differently but meaning the same is not a conflict; era text is part of the value', () => {
  const base = rows({ ...baseProps, [START]: [] });
  const mine = edit(base, START, [{ value: '2026/9/10' }]);
  const theirs = rows({ ...baseProps, [START]: [literal('2026-09-10', `${NS.xsd}date`)] });
  assert.equal(status(mergeFields(fieldPaths, base, mine, theirs, opts), START), 'same');

  // 天保5年 and 1834 have the same value but the written text differs.
  const base2 = rows(baseProps); // 1834 without text
  const theirs2 = rows({ ...baseProps, [START]: [literal('1834', XSD_GYEAR)], [START_TEXT]: [literal('天保5年', null, null)] });
  const mine2 = edit(base2, START, [{ value: '1835' }]);
  const m2 = mergeFields(fieldPaths, base2, mine2, theirs2, opts);
  const f = m2.find((x) => x.path === START)!;
  assert.equal(theirs2[START][0].value, '天保5年');
  assert.equal(f.status, 'conflict');
  assert.deepEqual(applyChoice(f, 'theirs', opts)!.map((r) => r.value), ['天保5年']);
  // Untouched date row with era text vs the same text typed again: same.
  const base3 = theirs2;
  const mine3 = edit(base3, START, [{ value: '天保5年' }]);
  assert.equal(status(mergeFields(fieldPaths, base3, mine3, base3, opts), START), 'unchanged');
});

test('rows: language tags distinguish values; IRIs union keeps both', () => {
  const base = rows(baseProps);
  const mine = edit(base, ALT, [{ ...base[ALT][0], lang: 'ja' }]);
  assert.equal(status(mergeFields(fieldPaths, base, mine, base, opts), ALT), 'mine');

  const mineUsed = edit(base, USED, [...base[USED], { value: 'https://example.org/s/2' }]);
  const theirsUsed = rows({ ...baseProps, [USED]: [{ type: 'uri', value: 'https://example.org/s/1' }, { type: 'uri', value: 'https://example.org/s/3' }] });
  const m = mergeFields(fieldPaths, base, mineUsed, theirsUsed, opts);
  const f = m.find((x) => x.path === USED)!;
  assert.equal(f.status, 'conflict');
  assert.deepEqual(
    applyChoice(f, 'both', opts)!.map((r) => r.value),
    ['https://example.org/s/1', 'https://example.org/s/3', 'https://example.org/s/2']
  );
});

test('rows: clearing a value they edited is a conflict', () => {
  const base = rows(baseProps);
  const mine = edit(base, DESC, [{ value: '' }]);
  const theirs = rows({ ...baseProps, [DESC]: [literal('書き換え', null, null)] });
  const f = mergeFields(fieldPaths, base, mine, theirs, opts).find((x) => x.path === DESC)!;
  assert.equal(f.status, 'conflict');
  assert.deepEqual(applyChoice(f, 'mine', opts)!.filter((r) => r.value).length, 0);
});

console.log(`\n${passed} tests passed`);
