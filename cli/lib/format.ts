/**
 * Prefixed-name expansion/compaction and plain-text table output.
 */
import { NS } from '../../src/lib/rdf/terms';
import { CliError, EXIT } from './client';

const PREFIXES: Record<string, string> = { ...NS };
const PREFIXED_RE = /^([A-Za-z][\w-]*):([^\s/][^\s]*|)$/;

/** `rdfs:label` → full IRI; `<iri>` → iri; other strings unchanged. */
export function expandIri(value: string): string {
  const v = value.trim();
  if (v.startsWith('<') && v.endsWith('>')) return v.slice(1, -1);
  const m = PREFIXED_RE.exec(v);
  if (m && PREFIXES[m[1]] && !v.startsWith(`${m[1]}://`)) return PREFIXES[m[1]] + m[2];
  return v;
}

/** Predicate must end up as an IRI. */
export function expandPredicate(value: string): string {
  const iri = expandIri(value);
  // An unexpanded `foo:bar` is almost always a typo'd prefix, not a real IRI scheme.
  const looksLikeIri = /^(https?|urn|tag|mailto):/i.test(iri) || iri.includes('://');
  if (!looksLikeIri) {
    throw new CliError(`述語を IRI に展開できません / Unknown predicate: ${value}（使える接頭辞: ${Object.keys(PREFIXES).join(', ')}）`, EXIT.usage);
  }
  return iri;
}

/**
 * Value in `--set pred=value`. `<iri>` and known prefixed names become IRIs;
 * a value wrapped in double quotes is always a literal (quotes removed).
 */
export function expandValue(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1);
  return expandIri(value);
}

export function compactIri(iri: string): string {
  let best: [string, string] | null = null;
  for (const [p, ns] of Object.entries(PREFIXES)) {
    if (iri.startsWith(ns) && (!best || ns.length > best[1].length)) best = [p, ns];
  }
  return best ? `${best[0]}:${iri.slice(best[1].length)}` : iri;
}

export const prefixList = () => Object.entries(PREFIXES).map(([p, ns]) => `${p}: <${ns}>`);

const WIDE: Array<[number, number]> = [
  [0x1100, 0x115f], [0x2e80, 0xa4cf], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe30, 0xfe4f], [0xff00, 0xff60], [0xffe0, 0xffe6],
];

function width(s: string): number {
  let w = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    w += WIDE.some(([lo, hi]) => cp >= lo && cp <= hi) ? 2 : 1;
  }
  return w;
}

function truncate(s: string, max: number): string {
  if (width(s) <= max) return s;
  let out = '';
  for (const ch of s) {
    if (width(out + ch) > max - 1) break;
    out += ch;
  }
  return `${out}…`;
}

export function table(headers: string[], rows: Array<Array<string | number | null | undefined>>, maxCol = 60): string {
  const cells = rows.map((r) => r.map((c) => truncate(c === null || c === undefined ? '' : String(c).replace(/\s+/g, ' '), maxCol)));
  const widths = headers.map((h, i) => Math.max(width(h), ...cells.map((r) => width(r[i] ?? ''))));
  const pad = (s: string, i: number) => s + ' '.repeat(Math.max(0, widths[i] - width(s)));
  const lines = [headers.map(pad).join('  ').trimEnd(), widths.map((w) => '-'.repeat(w)).join('  ')];
  for (const r of cells) lines.push(r.map(pad).join('  ').trimEnd());
  return lines.join('\n');
}

type Term = { type: string; value: string; datatype?: string; 'xml:lang'?: string };

export function termToString(t: Term): string {
  if (t.type === 'uri') return `<${compactIri(t.value)}>`;
  if (t.type === 'bnode') return `_:${t.value}`;
  if (t['xml:lang']) return `"${t.value}"@${t['xml:lang']}`;
  if (t.datatype) return `"${t.value}"^^${compactIri(t.datatype)}`;
  return `"${t.value}"`;
}

export function propsLines(props: Record<string, Term[]>): string[] {
  return Object.entries(props)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([p, terms]) => terms.map((t) => `  ${compactIri(p)}  ${termToString(t)}`));
}
