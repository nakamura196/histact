import { DATE_DATATYPES, KNOWN_DATE_PREDICATES, formatDateForDisplay } from '@/lib/dates';
import { formatTimestamp } from '@/lib/dates/timestamp';
import { NS, localName, type RdfTerm } from '@/lib/rdf/terms';
import { DETAIL_SEGMENT } from '@/lib/store/links';
import { PREDICATE_TERMS, classLabel } from '@/lib/ui/glossary';
import type { ApiResource, EditableKind } from './types';

export const KIND_INFO: Record<EditableKind, { segment: string; name: string; ja: string }> = {
  activity: { segment: DETAIL_SEGMENT.activity, name: 'Activity', ja: 'アクティビティ' },
  entity: { segment: DETAIL_SEGMENT.entity, name: 'Entity', ja: 'エンティティ' },
  agent: { segment: DETAIL_SEGMENT.agent, name: 'Agent', ja: 'エージェント' },
};

export function isEditableKind(kind: string): kind is EditableKind {
  return kind === 'activity' || kind === 'entity' || kind === 'agent';
}

const PREFIXES: Array<[string, string]> = [
  [NS.rdf, 'rdf'],
  [NS.rdfs, 'rdfs'],
  [NS.xsd, 'xsd'],
  [NS.owl, 'owl'],
  [NS.prov, 'prov'],
  [NS.schema, 'schema'],
  ['https://schema.org/', 'schema'],
  [NS.dcterms, 'dcterms'],
  [NS.dc, 'dc'],
  [NS.foaf, 'foaf'],
  [NS.sh, 'sh'],
  [NS.skos, 'skos'],
  [NS.hisrepo, 'hisrepo'],
  ['https://hisrepo.ndl.go.jp/ontology#', 'hisrepo-ndl'],
];

/** prov:used style short form; falls back to the full IRI. */
export function compactIri(iri: string): string {
  for (const [ns, prefix] of PREFIXES) {
    if (iri.startsWith(ns) && iri.length > ns.length) return `${prefix}:${iri.slice(ns.length)}`;
  }
  return iri;
}

const DESCRIPTION = `${NS.schema}description`;

/** Human label for a resource: rdfs:label / schema:name, then description, then local name. */
export function resourceLabel(r: Pick<ApiResource, 'label' | 'props' | 'uri'>): string {
  if (r.label) return r.label;
  const desc = r.props[DESCRIPTION]?.[0]?.value ?? r.props[`${NS.dcterms}title`]?.[0]?.value;
  if (desc) return desc.length > 60 ? `${desc.slice(0, 60)}…` : desc;
  return localName(r.uri);
}

/** Server timestamp (ISO with zone) in the viewer's own time zone; partial / zoneless values as stored. One formatter: src/lib/dates/timestamp.ts. */
export function formatDateTime(value: string | null | undefined, locale: string = 'ja'): string {
  if (!value) return '-';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return value;
  return formatTimestamp(value, locale);
}

// ---------------------------------------------------------------------------
// Historical date values (xsd:gYear / gYearMonth / date / dateTime, EDTF)
// ---------------------------------------------------------------------------

/** Predicates whose literal values are dates even without a datatype. */
export const DATE_PREDICATES = new Set([...KNOWN_DATE_PREDICATES, `${NS.dcterms}created`, `${NS.dcterms}modified`]);

export function isDateValue(predicate: string | null | undefined, datatype: string | null | undefined): boolean {
  return (!!datatype && DATE_DATATYPES.has(datatype)) || (!!predicate && DATE_PREDICATES.has(predicate));
}

/**
 * A date value as a historian would write it: 1834年 / 1834年5月 / 1834年頃 /
 * 1830〜1844年 (en: 1834 / May 1834 / c. 1834 / 1830–1844). One implementation:
 * src/lib/dates (formatDateForDisplay).
 */
export const formatDateValue = (value: string | null | undefined, locale: string = 'ja'): string => formatDateForDisplay(value, locale);

export function termLabel(t: RdfTerm): string {
  if (t.type !== 'literal') return t.value;
  const lang = t['xml:lang'] ? ` @${t['xml:lang']}` : '';
  const dt = t.datatype ? ` (${compactIri(t.datatype)})` : '';
  return `${t.value}${lang}${dt}`;
}

/** Predicates maintained by the server on every write. */
export const SYSTEM_PREDICATES = new Set([`${NS.dcterms}created`, `${NS.dcterms}modified`]);

/**
 * On-screen name of a field. Japanese screens prefer the profile's own name (sh:name)
 * so each project keeps its wording; English screens prefer the glossary so the page
 * stays English. Then the server's label, then the local name. Never a CURIE.
 */
export function fieldLabel(predicate: string, locale: string, profileName?: string | null, serverLabel?: string | null): string {
  const glossary = PREDICATE_TERMS[predicate]?.[locale === 'en' ? 'en' : 'ja'];
  const own = profileName && profileName !== compactIri(predicate) ? profileName : null;
  const server = serverLabel && serverLabel !== compactIri(predicate) && serverLabel !== predicate ? serverLabel : null;
  return (locale === 'en' ? (glossary ?? own) : (own ?? glossary)) ?? server ?? localName(predicate);
}

/** On-screen name of a class (記録の種類): glossary, else the project's label, else the local name. */
export function typeLabel(uri: string | null | undefined, locale: string, serverLabel?: string | null): string {
  if (!uri) return serverLabel ?? '';
  return classLabel(uri, locale === 'en' ? 'en' : 'ja', serverLabel && serverLabel !== compactIri(uri) ? serverLabel : null);
}
