/**
 * RDF writers without dependencies: Turtle, N-Triples and JSON-LD for parsed
 * subjects. Used by the API worker (streamed export, one page of subjects at a
 * time), by the browser (export assembled from paged JSON) and by the CLI, so
 * none of them needs n3 to write RDF. Parsing still uses n3 (src/lib/rdf/parse.ts),
 * which only the browser and the CLI load.
 *
 * Each writer has a "head" (prefixes / opening of the JSON-LD graph), a
 * function for a chunk of subjects and a "tail", so a caller can stream page
 * by page; the one-shot helpers at the bottom join them.
 */
import { NS, RDF_TYPE, XSD_STRING, type Props, type RdfTerm } from './terms';

export type ParsedSubject = { uri: string; types: string[]; props: Props };

export const EXPORT_PREFIXES: Record<string, string> = {
  rdf: NS.rdf,
  rdfs: NS.rdfs,
  xsd: NS.xsd,
  prov: NS.prov,
  schema: NS.schema,
  dcterms: NS.dcterms,
  sh: NS.sh,
  skos: NS.skos,
  hisrepo: NS.hisrepo,
};

export function countTriples(subjects: ParsedSubject[]): number {
  return subjects.reduce((n, s) => n + s.types.length + Object.values(s.props).reduce((m, v) => m + v.length, 0), 0);
}

// ---------------------------------------------------------------------------
// Terms
// ---------------------------------------------------------------------------

const hex4 = (c: number) => c.toString(16).toUpperCase().padStart(4, '0');

/** IRIREF: characters not allowed between < > are written as \uXXXX. */
function iri(value: string): string {
  return `<${value.replace(/[\u0000- <>"{}|^`\\]/g, (c) => `\\u${hex4(c.charCodeAt(0))}`)}>`;
}

/** STRING_LITERAL_QUOTE with ECHAR / UCHAR escapes. */
function quoted(value: string): string {
  return `"${value.replace(/[\\"\u0000-\u001f\u007f]/g, (c) => {
    switch (c) {
      case '\\':
        return '\\\\';
      case '"':
        return '\\"';
      case '\n':
        return '\\n';
      case '\r':
        return '\\r';
      case '\t':
        return '\\t';
      default:
        return `\\u${hex4(c.charCodeAt(0))}`;
    }
  })}"`;
}

/** Blank node label (stored as "_:label"); characters outside PN_CHARS are encoded. */
function bnode(value: string): string {
  const label = value.replace(/^_:/, '').replace(/[^A-Za-z0-9_-]/g, (c) => `_${c.codePointAt(0)!.toString(16)}_`);
  return `_:${/^[A-Za-z0-9_]/.test(label) ? label : `b${label}`}`;
}

// A conservative PN_LOCAL: letters, digits, '_' and '-' (no dots or escapes), not starting with '-'.
const SAFE_LOCAL = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;

function makeNamer(prefixes: Record<string, string>) {
  const entries = Object.entries(prefixes).sort((a, b) => b[1].length - a[1].length);
  return (value: string): string => {
    for (const [p, ns] of entries) {
      if (value.startsWith(ns)) {
        const local = value.slice(ns.length);
        if (SAFE_LOCAL.test(local)) return `${p}:${local}`;
      }
    }
    return iri(value);
  };
}

function subjectText(value: string, name: (v: string) => string): string {
  return value.startsWith('_:') ? bnode(value) : name(value);
}

function objectText(t: RdfTerm, name: (v: string) => string): string {
  if (t.type === 'uri') return name(t.value);
  if (t.type === 'bnode') return bnode(t.value);
  if (t['xml:lang']) return `${quoted(t.value)}@${t['xml:lang']}`;
  if (t.datatype && t.datatype !== XSD_STRING) return `${quoted(t.value)}^^${name(t.datatype)}`;
  return quoted(t.value);
}

// ---------------------------------------------------------------------------
// Turtle
// ---------------------------------------------------------------------------

export function turtleHead(prefixes: Record<string, string> = EXPORT_PREFIXES): string {
  return `${Object.entries(prefixes)
    .map(([p, ns]) => `@prefix ${p}: ${iri(ns)} .`)
    .join('\n')}\n\n`;
}

/** One block per subject: `<s> a T1, T2 ;\n    p o1, o2 .\n` */
export function turtleChunk(subjects: ParsedSubject[], prefixes: Record<string, string> = EXPORT_PREFIXES): string {
  const name = makeNamer(prefixes);
  let out = '';
  for (const s of subjects) {
    const lines: string[] = [];
    if (s.types.length) lines.push(`a ${s.types.map(name).join(', ')}`);
    for (const [p, values] of Object.entries(s.props)) {
      if (!values.length) continue;
      const pred = p === RDF_TYPE ? 'a' : name(p);
      lines.push(`${pred} ${values.map((v) => objectText(v, name)).join(', ')}`);
    }
    if (!lines.length) continue;
    out += `${subjectText(s.uri, name)} ${lines.join(' ;\n    ')} .\n\n`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// N-Triples
// ---------------------------------------------------------------------------

export function nTriplesChunk(subjects: ParsedSubject[]): string {
  const name = iri;
  let out = '';
  for (const s of subjects) {
    const subj = subjectText(s.uri, name);
    for (const t of s.types) out += `${subj} ${iri(RDF_TYPE)} ${iri(t)} .\n`;
    for (const [p, values] of Object.entries(s.props)) {
      for (const v of values) out += `${subj} ${iri(p)} ${objectText(v, name)} .\n`;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// JSON-LD (expanded, no @context, wrapped as a named graph)
//   { "@id": <graphUri>, "@graph": [ { "@id", "@type", <predicate>: [ ... ] } ] }
// ---------------------------------------------------------------------------

function jsonLdNode(s: ParsedSubject): Record<string, unknown> {
  const node: Record<string, unknown> = { '@id': s.uri };
  if (s.types.length) node['@type'] = s.types;
  for (const [p, values] of Object.entries(s.props)) {
    node[p] = values.map((v) => {
      if (v.type !== 'literal') return { '@id': v.value };
      if (v['xml:lang']) return { '@value': v.value, '@language': v['xml:lang'] };
      if (v.datatype) return { '@value': v.value, '@type': v.datatype };
      return { '@value': v.value };
    });
  }
  return node;
}

export const jsonLdHead = (graphUri: string) => `{\n  "@id": ${JSON.stringify(graphUri)},\n  "@graph": [`;
/** `first`: whether this chunk starts the @graph array (no leading comma). */
export const jsonLdChunk = (subjects: ParsedSubject[], first: boolean) =>
  subjects.map((s, i) => `${first && i === 0 ? '' : ','}\n    ${JSON.stringify(jsonLdNode(s))}`).join('');
export const jsonLdTail = () => '\n  ]\n}\n';

// ---------------------------------------------------------------------------
// One-shot helpers
// ---------------------------------------------------------------------------

export type RdfFormat = 'turtle' | 'ntriples' | 'jsonld';

export const RDF_FORMATS: Record<RdfFormat, { mime: string; ext: string; label: string }> = {
  turtle: { mime: 'text/turtle', ext: 'ttl', label: 'Turtle' },
  ntriples: { mime: 'application/n-triples', ext: 'nt', label: 'N-Triples' },
  jsonld: { mime: 'application/ld+json', ext: 'jsonld', label: 'JSON-LD' },
};

export function isRdfFormat(v: string | null | undefined): v is RdfFormat {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(RDF_FORMATS, v);
}

/** Incremental writer: head() once, chunk() per page, tail() once. */
export function rdfWriter(format: RdfFormat, graphUri: string) {
  let first = true;
  return {
    head: () => (format === 'turtle' ? turtleHead() : format === 'jsonld' ? jsonLdHead(graphUri) : ''),
    chunk: (subjects: ParsedSubject[]) => {
      if (format === 'turtle') return turtleChunk(subjects);
      if (format === 'ntriples') return nTriplesChunk(subjects);
      const out = jsonLdChunk(subjects, first);
      if (subjects.length) first = false;
      return out;
    },
    tail: () => (format === 'jsonld' ? jsonLdTail() : ''),
  };
}

export function serializeRdf(format: RdfFormat, subjects: ParsedSubject[], graphUri: string): string {
  const w = rdfWriter(format, graphUri);
  return w.head() + w.chunk(subjects) + w.tail();
}

export function serializeTurtle(subjects: ParsedSubject[]): Promise<string> {
  return Promise.resolve(turtleHead() + turtleChunk(subjects));
}
