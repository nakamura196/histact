/**
 * The dependency-free RDF writers (src/lib/rdf/serialize.ts) and SHA-256
 * (src/lib/sha256.ts) against n3 and node:crypto. No database.
 *
 *   npx tsx scripts/dev/test-rdf-serialize.ts
 *
 * - sha256Hex equals node:crypto for ASCII, Japanese, emoji and block-boundary lengths
 * - Turtle / N-Triples written by serialize.ts parse back (n3) to the same triples
 *   for the demo data, the SHACL shapes, the ontology and hand-made edge cases
 * - JSON-LD output is valid JSON with one node per subject
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseTurtle } from '../../src/lib/rdf/turtle';
import { countTriples, serializeRdf, type ParsedSubject } from '../../src/lib/rdf/serialize';
import { termKey } from '../../src/lib/rdf/terms';
import { sha256Hex } from '../../src/lib/sha256';

let checks = 0;

// --- sha256 ---------------------------------------------------------------
const samples = ['', 'a', 'abc', '天保5年', '😀𠮷', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(63), 'x'.repeat(64), 'あ'.repeat(1000)];
for (let i = 0; i < 200; i++) samples.push(Array.from({ length: i * 3 }, (_, j) => String.fromCharCode(32 + ((i * 7 + j * 13) % 20000))).join(''));
for (const s of samples) {
  assert.equal(sha256Hex(s), createHash('sha256').update(s).digest('hex'), `sha256 of ${JSON.stringify(s.slice(0, 20))}`);
  checks++;
}

// --- round trips -----------------------------------------------------------
const tripleSet = (subjects: ParsedSubject[]) => {
  const out = new Set<string>();
  for (const s of subjects) {
    for (const t of s.types) out.add(`${s.uri} a ${t}`);
    for (const [p, values] of Object.entries(s.props)) for (const v of values) out.add(`${s.uri} ${p} ${termKey(v)}`);
  }
  return out;
};
// Blank node labels are re-derived from content on every parse, so compare after one normalising round.
function roundTrip(name: string, subjects: ParsedSubject[]) {
  for (const format of ['turtle', 'ntriples'] as const) {
    const text = serializeRdf(format, subjects, 'https://example.org/g/');
    const back = parseTurtle(text);
    const a = tripleSet(subjects);
    const b = tripleSet(back);
    assert.equal(b.size, a.size, `${name} ${format}: triple count`);
    for (const t of a) assert.ok(b.has(t), `${name} ${format}: missing ${t.slice(0, 200)}`);
    checks++;
  }
  const json = JSON.parse(serializeRdf('jsonld', subjects, 'https://example.org/g/'));
  assert.equal(json['@graph'].length, subjects.length, `${name} jsonld nodes`);
  checks++;
  return countTriples(subjects);
}

for (const file of ['scripts/demo/demo-data.ttl', 'scripts/output/shacl/all-shapes.ttl', 'ontology/HisRePO.ttl', 'ontology/histact-overlay.ttl']) {
  // Parse once so blank node labels are the content-derived ones (stable across parses).
  const subjects = parseTurtle(readFileSync(file, 'utf8'), 'https://example.org/g/');
  const n = roundTrip(file, subjects);
  console.log(`ok ${file}: ${subjects.length} subjects, ${n} triples`);
}

roundTrip('edge cases', [
  {
    uri: 'https://example.org/史料/a.b(c)~d?q=1&r=2#frag',
    types: ['http://www.w3.org/ns/prov#Activity', 'https://example.org/Type.With.Dots'],
    props: {
      'http://www.w3.org/2000/01/rdf-schema#label': [
        { type: 'literal', value: 'line1\nline2\r\t"quoted" \\ back' },
        { type: 'literal', value: '天保5年', 'xml:lang': 'ja' },
        { type: 'literal', value: '\u0001ctrl\u007f' },
      ],
      'http://www.w3.org/ns/prov#startedAtTime': [{ type: 'literal', value: '1834', datatype: 'http://www.w3.org/2001/XMLSchema#gYear' }],
      'https://example.org/p#x.y': [{ type: 'uri', value: 'https://example.org/o' }],
      'http://schema.org/1st': [{ type: 'literal', value: '😀𠮷' }],
    },
  },
  { uri: 'https://example.org/empty-local/', types: ['http://schema.org/'], props: {} },
]);

console.log(`test-rdf-serialize: ${checks} checks passed`);
