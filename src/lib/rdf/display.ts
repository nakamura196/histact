/**
 * Display helpers for IRIs: prefixed names and built-in Japanese labels for
 * the PROV / HisRePO / schema.org terms the app knows about.
 *
 * Client-safe (no database imports), so browse pages can use it too.
 */
import { NS, localName } from '@/lib/rdf/terms';
import { CLASS_TERMS, PREDICATE_TERMS } from '@/lib/ui/glossary';

export const PREFIXES: Record<string, string> = {
  prov: NS.prov,
  hisrepo: NS.hisrepo,
  rdf: NS.rdf,
  rdfs: NS.rdfs,
  schema: NS.schema,
  dcterms: NS.dcterms,
  dc: NS.dc,
  foaf: NS.foaf,
  xsd: NS.xsd,
  owl: NS.owl,
  skos: NS.skos,
  sh: NS.sh,
};

/** `http://www.w3.org/ns/prov#used` -> `prov:used`; unknown namespaces -> null. */
export function curie(uri: string): string | null {
  for (const [prefix, ns] of Object.entries(PREFIXES)) {
    if (uri.startsWith(ns) && uri.length > ns.length) return `${prefix}:${uri.slice(ns.length)}`;
  }
  return null;
}

/** `prov:used` -> full IRI; anything else -> null. */
export function expandCurie(value: string): string | null {
  const m = /^([a-zA-Z][\w-]*):([^/].*)$/.exec(value);
  if (!m || !PREFIXES[m[1]]) return null;
  return PREFIXES[m[1]] + m[2];
}

/** Short, human-readable form of an IRI (prefixed name if possible). */
export function shortIri(uri: string): string {
  return curie(uri) ?? localName(uri);
}

/**
 * Path segment identifying a class in browse URLs
 * (/activity-hierarchy/<segment>). The read API accepts a local name, a
 * prefixed name or a full IRI.
 */
export function classSegment(uri: string): string {
  return curie(uri) ?? encodeURIComponent(uri);
}

/** Japanese labels, derived from the single glossary (src/lib/ui/glossary.ts). */
export const CLASS_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(CLASS_TERMS).map(([uri, t]) => [uri, t.ja])
);

export const PREDICATE_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(PREDICATE_TERMS).map(([uri, t]) => [uri, t.ja])
);
