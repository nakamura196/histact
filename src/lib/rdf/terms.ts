/**
 * RDF term / namespace helpers shared by the Postgres store, import and export.
 *
 * Terms use the SPARQL 1.1 JSON results shape so the existing UI code, which
 * was written against Dydra responses, can consume them unchanged.
 */

export type RdfTerm =
  | { type: 'uri'; value: string }
  | { type: 'bnode'; value: string }
  | { type: 'literal'; value: string; datatype?: string; 'xml:lang'?: string };

/** predicate IRI -> values. Never contains rdf:type (kept in Resource.types). */
export type Props = Record<string, RdfTerm[]>;

export const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  owl: 'http://www.w3.org/2002/07/owl#',
  prov: 'http://www.w3.org/ns/prov#',
  schema: 'http://schema.org/',
  dcterms: 'http://purl.org/dc/terms/',
  dc: 'http://purl.org/dc/elements/1.1/',
  foaf: 'http://xmlns.com/foaf/0.1/',
  sh: 'http://www.w3.org/ns/shacl#',
  skos: 'http://www.w3.org/2004/02/skos/core#',
  hisrepo: 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#',
} as const;

export const RDF_TYPE = `${NS.rdf}type`;
export const RDFS_LABEL = `${NS.rdfs}label`;
export const XSD_STRING = `${NS.xsd}string`;
export const XSD_DATETIME = `${NS.xsd}dateTime`;

export function projectGraphUri(projectId: string): string {
  return `https://api.rdm.nii.ac.jp/v2/nodes/${projectId}/`;
}

export function localName(uri: string): string {
  return uri.split(/[/#]/).pop() || uri;
}

export function uri(value: string): RdfTerm {
  return { type: 'uri', value };
}

export function literal(value: string, datatype?: string | null, lang?: string | null): RdfTerm {
  if (lang) return { type: 'literal', value, 'xml:lang': lang };
  // xsd:string is the implicit datatype of plain literals in RDF 1.1; drop it
  // so "a" and "a"^^xsd:string compare equal.
  if (datatype && datatype !== XSD_STRING) return { type: 'literal', value, datatype };
  return { type: 'literal', value };
}

export function termKey(t: RdfTerm): string {
  if (t.type === 'literal') {
    return `L|${t.datatype && t.datatype !== XSD_STRING ? t.datatype : ''}|${t['xml:lang'] ?? ''}|${t.value}`;
  }
  return `${t.type === 'uri' ? 'U' : 'B'}|${t.value}`;
}

export function firstValue(props: Props, predicate: string): string | null {
  return props[predicate]?.[0]?.value ?? null;
}

export function uriValues(props: Props, predicate: string): string[] {
  return (props[predicate] ?? []).filter((t) => t.type === 'uri').map((t) => t.value);
}

/**
 * Some SHACL profiles were authored with lowercase PROV local names
 * (prov:startedattime). PROV requires the exact case.
 */
const PROV_TERMS = [
  'startedAtTime', 'endedAtTime', 'wasAssociatedWith', 'atLocation', 'wasGeneratedBy',
  'wasDerivedFrom', 'wasInvalidatedBy', 'wasAttributedTo', 'actedOnBehalfOf', 'wasInfluencedBy',
  'generatedAtTime', 'hadMember', 'used', 'generated',
];

export function normalizeProvUri(value: string): string {
  if (!value.startsWith(NS.prov)) return value;
  const name = value.slice(NS.prov.length).toLowerCase();
  const match = PROV_TERMS.find((t) => t.toLowerCase() === name);
  return match ? NS.prov + match : value;
}
