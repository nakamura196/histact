/**
 * Turtle / N-Triples parsing (n3). Writing lives in serialize.ts (no
 * dependencies), re-exported here for existing imports. Importing this module
 * pulls in n3: server code that only writes RDF should import serialize.ts.
 */
import { Parser, type Quad, type Term } from 'n3';
import { sha256Hex } from '@/lib/sha256';
import { RDF_TYPE, literal, type RdfTerm } from '@/lib/rdf/terms';
import type { ParsedSubject } from '@/lib/rdf/serialize';

export { EXPORT_PREFIXES, countTriples, serializeTurtle, type ParsedSubject } from '@/lib/rdf/serialize';

function toTerm(t: Term, bnodeLabel: (id: string) => string): RdfTerm {
  switch (t.termType) {
    case 'NamedNode':
      return { type: 'uri', value: t.value };
    case 'BlankNode':
      return { type: 'bnode', value: bnodeLabel(t.value) };
    case 'Literal':
      return literal(t.value, t.datatype?.value, t.language || null);
    default:
      throw new Error(`Unsupported term type in object position: ${t.termType}`);
  }
}

/**
 * Stable blank node labels derived from content, so importing the same data
 * twice maps each blank node to the same label and the merge adds nothing.
 *
 * label = hash(outgoing triples of the node, with nested blank nodes replaced
 * by their own outgoing-content hash) + hash(who points to it). The referrer
 * part keeps two identical-looking nodes under different parents distinct
 * (e.g. two property shapes with the same sh:path in different profiles).
 */
function contentLabels(quads: Quad[]): Map<string, string> {
  const out = new Map<string, Quad[]>();
  const incoming = new Map<string, Quad[]>();
  for (const q of quads) {
    if (q.subject.termType === 'BlankNode') {
      const list = out.get(q.subject.value) ?? [];
      list.push(q);
      out.set(q.subject.value, list);
    }
    if (q.object.termType === 'BlankNode') {
      const list = incoming.get(q.object.value) ?? [];
      list.push(q);
      incoming.set(q.object.value, list);
    }
  }
  const sha = (text: string) => sha256Hex(text).slice(0, 24);
  const termText = (t: Term, nested: (id: string) => string) =>
    t.termType === 'BlankNode'
      ? `_:${nested(t.value)}`
      : t.termType === 'Literal'
        ? `"${t.value}"@${t.language}^^${t.language ? '' : t.datatype.value}`
        : `<${t.value}>`;

  const shallow = new Map<string, string>();
  const shallowHash = (id: string, stack: Set<string> = new Set()): string => {
    const cached = shallow.get(id);
    if (cached) return cached;
    if (stack.has(id)) return 'cycle';
    stack.add(id);
    const lines = (out.get(id) ?? []).map((q) => `${q.predicate.value} ${termText(q.object, (n) => shallowHash(n, stack))}`);
    stack.delete(id);
    const h = sha(lines.sort().join('\n'));
    shallow.set(id, h);
    return h;
  };

  const labels = new Map<string, string>();
  const used = new Map<string, number>();
  const ids = new Set([...out.keys(), ...incoming.keys()]);
  for (const id of [...ids].sort((a, b) => shallowHash(a).localeCompare(shallowHash(b)))) {
    const refs = (incoming.get(id) ?? [])
      .map((q) => `${termText(q.subject, (n) => shallowHash(n))} ${q.predicate.value}`)
      .sort()
      .join('\n');
    const base = `h${sha(`${shallowHash(id)}|${refs}`)}`;
    // Truly indistinguishable nodes (same content, same referrers) still get distinct labels.
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    labels.set(id, n === 0 ? `_:${base}` : `_:${base}_${n}`);
  }
  return labels;
}

/** Parse Turtle / N-Triples into one entry per subject. */
export function parseTurtle(text: string, baseIRI?: string): ParsedSubject[] {
  const quads: Quad[] = new Parser({ baseIRI }).parse(text);
  const labels = contentLabels(quads);
  const bnodeLabel = (id: string) => labels.get(id) ?? `_:${id}`;

  const subjects = new Map<string, ParsedSubject>();
  for (const q of quads) {
    const s = q.subject.termType === 'BlankNode' ? bnodeLabel(q.subject.value) : q.subject.value;
    let entry = subjects.get(s);
    if (!entry) {
      entry = { uri: s, types: [], props: {} };
      subjects.set(s, entry);
    }
    const p = q.predicate.value;
    if (p === RDF_TYPE && q.object.termType === 'NamedNode') {
      if (!entry.types.includes(q.object.value)) entry.types.push(q.object.value);
      continue;
    }
    (entry.props[p] ??= []).push(toTerm(q.object, bnodeLabel));
  }
  return [...subjects.values()];
}
