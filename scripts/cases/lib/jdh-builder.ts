/**
 * Pure builder and validator for Journal of Digital History (JDH) case studies.
 *
 * Converts a case directory (`case.json` + `references.json`) into HistAct RDF
 * subjects (`{ uri, types, props }`) with deterministic UUIDs and full provenance
 * (`dcterms:source` + `hisrepo:sourceLocator`). No DB or network access.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHistoricalDate } from '../../../src/lib/dates';
import { NS, projectGraphUri, type Props, type RdfTerm } from '../../../src/lib/rdf/terms';

export type CaseSlug =
  | 'jdh-inscriptions-as-data'
  | 'jdh-jinpingmei'
  | 'jdh-shell-companies-luxembourg'
  | 'jdh-senate';

export const JDH_CASE_SLUGS: readonly CaseSlug[] = [
  'jdh-inscriptions-as-data',
  'jdh-jinpingmei',
  'jdh-shell-companies-luxembourg',
  'jdh-senate',
] as const;

export type CaseValue = string | { date: string } | { uri: string };

export type CaseRecord = {
  id: string;
  kind: 'activity' | 'entity' | 'agent';
  type: string;
  label: string;
  description?: string;
  props?: Record<string, CaseValue | CaseValue[]>;
  citing?: string[];
  citingFromCells?: [number, number];
  source: string;
};

/** Union shape covering all four JDH references.json exports (cite2c / text-parsed). */
export type CaseReference = {
  key: string;
  cells?: number[];
  sections?: string[];
  type?: string | null;
  title?: string | null;
  text?: string | null;
  rest?: string | null;
  citation?: string | null;
  citeText?: string | null;
  authors?: string[];
  authorsAreEditors?: boolean;
  year?: string | number | null;
  yearSuffix?: string | null;
  container?: string | null;
  volume?: string | number | null;
  issue?: string | number | null;
  page?: string | null;
  publisher?: string | null;
  doi?: string | null;
  isbn?: string | null;
  url?: string | null;
  missingMetadata?: boolean;
  inCitationManagerMetadata?: boolean;
};

export type CaseFile = {
  project: { id: string; title: string };
  article?: {
    doi?: string | null;
    landingPage?: string | null;
    notebookRepository?: string | null;
    notebookPath?: string | null;
    commit?: string | null;
  };
  records: CaseRecord[];
};

export type BuiltSubject = {
  uri: string;
  types: string[];
  props: Props;
};

export type BuiltCase = {
  projectId: string;
  projectTitle: string;
  graphUri: string;
  curatedCount: number;
  referenceCount: number;
  citingLinkCount: number;
  subjects: BuiltSubject[];
  countsByType: Record<string, number>;
};

const ANY_URI = `${NS.xsd}anyURI`;
const URL_PREDICATES = new Set([`${NS.schema}url`, `${NS.schema}codeRepository`, `${NS.schema}sameAs`]);
const SEGMENT = { activity: 'activities', entity: 'entities', agent: 'agents' } as const;
const PREFIX: Record<string, string> = {
  prov: NS.prov,
  schema: NS.schema,
  hisrepo: NS.hisrepo,
  rdfs: NS.rdfs,
  dcterms: NS.dcterms,
  cito: 'http://purl.org/spar/cito/',
};
const ARTICLE_ID = 'article';
const SOURCE = `${NS.dcterms}source`;
const LOCATOR = `${NS.hisrepo}sourceLocator`;

function expand(curie: string): string {
  const m = /^([a-z]+):(.+)$/.exec(curie);
  if (!m || !PREFIX[m[1]]) throw new Error(`unknown prefix: ${curie}`);
  return PREFIX[m[1]] + m[2];
}

function stableUuid(scope: string, name: string): string {
  const h = createHash('sha1').update(`histact-case:${scope}:${name}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

const lit = (value: string, datatype?: string): RdfTerm =>
  datatype ? { type: 'literal', value, datatype } : { type: 'literal', value };

function add(props: Props, predicate: string, t: RdfTerm) {
  (props[predicate] ??= []).push(t);
}

/** Load `case.json` and `references.json` from a case directory. */
export function loadJdhCaseDir(caseDir: string): { caseFile: CaseFile; refs: CaseReference[] } {
  const caseFile = JSON.parse(readFileSync(join(caseDir, 'case.json'), 'utf8')) as CaseFile;
  const refs = JSON.parse(readFileSync(join(caseDir, 'references.json'), 'utf8')) as CaseReference[];
  return { caseFile, refs };
}

function referenceLabel(r: CaseReference): string {
  const candidate = r.title ?? r.rest ?? r.text ?? r.citation ?? r.citeText ?? r.key;
  const cleaned = candidate.replace(/\s+/g, ' ').trim();
  return cleaned || r.key;
}

function referenceYear(r: CaseReference): string | null {
  if (r.year === null || r.year === undefined) return null;
  const raw = String(r.year).trim();
  if (!raw) return null;
  // Strip trailing letter disambiguators like "2020a" for date parsing
  const m = /^(\d{4})[a-z]?$/i.exec(raw);
  return m ? m[1] : raw;
}

/**
 * Convert a JDH case study into HistAct subjects (`{ uri, types, props }`).
 * Validates every internal `@record` and `@ref:key` link and every date literal.
 */
export function buildJdhCase(
  caseFile: CaseFile,
  refs: CaseReference[],
  projectIdOverride?: string
): BuiltCase {
  const projectId = projectIdOverride ?? caseFile.project.id;
  if (!/^[a-z0-9]+$/.test(projectId)) {
    throw new Error(`invalid project id: ${projectId}`);
  }
  // Keep original UUID scope for zzjdh001 so existing URLs stay stable.
  const uuidScope = projectId === 'zzjdh001' ? 'jdh001' : projectId;
  const base = projectGraphUri(projectId);

  const uriOfRecord = new Map<string, string>();
  for (const r of caseFile.records) {
    if (uriOfRecord.has(r.id)) throw new Error(`duplicate record id in case.json: ${r.id}`);
    uriOfRecord.set(r.id, `${base}${SEGMENT[r.kind]}/${stableUuid(uuidScope, r.id)}`);
  }

  const uriOfRef = new Map<string, string>();
  for (const r of refs) {
    if (uriOfRef.has(r.key)) throw new Error(`duplicate reference key in references.json: ${r.key}`);
    uriOfRef.set(r.key, `${base}entities/${stableUuid(uuidScope, `ref:${r.key}`)}`);
  }

  const articleUriStr = uriOfRecord.get(ARTICLE_ID) ?? null;
  const articleTerm: RdfTerm | null = articleUriStr ? { type: 'uri', value: articleUriStr } : null;

  function term(predicate: string, v: CaseValue, where: string): RdfTerm {
    if (typeof v === 'object' && 'date' in v) {
      const parsed = parseHistoricalDate(v.date);
      if (!parsed?.ok) throw new Error(`${where}: cannot read date "${v.date}"`);
      return lit(parsed.value, parsed.datatype);
    }
    if (typeof v === 'object' && 'uri' in v) {
      return URL_PREDICATES.has(predicate) ? lit(v.uri, ANY_URI) : { type: 'uri', value: v.uri };
    }
    if (v.startsWith('@ref:')) {
      const u = uriOfRef.get(v.slice(5));
      if (!u) throw new Error(`${where}: unknown reference ${v}`);
      return { type: 'uri', value: u };
    }
    if (v.startsWith('@')) {
      const u = uriOfRecord.get(v.slice(1));
      if (!u) throw new Error(`${where}: unknown record ${v}`);
      return { type: 'uri', value: u };
    }
    return URL_PREDICATES.has(predicate) ? lit(v, ANY_URI) : lit(v);
  }

  function refsCitedIn([from, to]: [number, number]): string[] {
    return refs
      .filter((r) => (r.cells ?? []).some((c) => c >= from && c <= to))
      .map((r) => r.key);
  }

  const recordSubjects: BuiltSubject[] = caseFile.records.map((r) => {
    const props: Props = {};
    add(props, `${NS.rdfs}label`, lit(r.label));
    if (r.description) add(props, `${NS.schema}description`, lit(r.description));
    if (articleTerm && r.id !== ARTICLE_ID) add(props, SOURCE, articleTerm);
    if (r.source) add(props, LOCATOR, lit(r.source));

    for (const [curie, raw] of Object.entries(r.props ?? {})) {
      const p = expand(curie);
      for (const v of Array.isArray(raw) ? raw : [raw]) {
        add(props, p, term(p, v, `${r.id} ${curie}`));
      }
    }

    const cited = new Set([
      ...(r.citing ?? []).map((c) => c.replace(/^@ref:/, '')),
      ...(r.citingFromCells ? refsCitedIn(r.citingFromCells) : []),
    ]);
    for (const key of cited) {
      add(props, `${NS.hisrepo}citing`, term(`${NS.hisrepo}citing`, `@ref:${key}`, r.id));
    }

    return { uri: uriOfRecord.get(r.id)!, types: [expand(r.type)], props };
  });

  const referenceSubjects: BuiltSubject[] = refs.map((r) => {
    const props: Props = {};
    add(props, `${NS.rdfs}label`, lit(referenceLabel(r)));
    for (const a of r.authors ?? []) {
      if (a.trim()) add(props, `${NS.schema}author`, lit(a.trim()));
    }
    const yearStr = referenceYear(r);
    if (yearStr) {
      const parsed = parseHistoricalDate(yearStr);
      if (parsed?.ok) {
        add(props, `${NS.schema}datePublished`, lit(parsed.value, parsed.datatype));
      }
    }
    const textFields: Array<[string, string | number | null | undefined]> = [
      ['isPartOf', r.container],
      ['volumeNumber', r.volume],
      ['issueNumber', r.issue],
      ['pagination', r.page],
      ['publisher', r.publisher],
      ['isbn', r.isbn],
    ];
    for (const [p, v] of textFields) {
      if (v !== null && v !== undefined && String(v).trim()) {
        add(props, `${NS.schema}${p}`, lit(String(v).trim()));
      }
    }
    if (r.doi && r.doi.trim()) {
      const normalizedDoi = r.doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
      add(props, `${NS.schema}sameAs`, lit(`https://doi.org/${normalizedDoi}`, ANY_URI));
    }
    if (r.url && r.url.trim()) {
      add(props, `${NS.schema}url`, lit(r.url.trim(), ANY_URI));
    }

    const cells = r.cells ?? [];
    const sections = r.sections ?? [];
    const note = [
      cells.length > 0 ? `Cited in the article notebook, cells ${cells.join(', ')}${sections.length ? ` (${sections.join('; ')})` : ''}.` : null,
      r.authorsAreEditors ? 'The names above are editors.' : null,
      r.citation ?? r.text ?? null,
      `Bibliographic key: ${r.key}${r.type ? `, type ${r.type}` : ''}.`,
    ].filter(Boolean);
    add(props, `${NS.schema}description`, lit(note.join(' ')));
    if (articleTerm) add(props, SOURCE, articleTerm);
    if (cells.length > 0) {
      add(props, LOCATOR, lit(`notebook cells ${cells.join(', ')}`));
    }

    return { uri: uriOfRef.get(r.key)!, types: [`${NS.hisrepo}SecondarySource`], props };
  });

  const subjects = [...recordSubjects, ...referenceSubjects];
  const citingLinkCount = subjects.reduce((n, s) => n + (s.props[`${NS.hisrepo}citing`]?.length ?? 0), 0);
  const byType = new Map<string, number>();
  for (const s of subjects) {
    const t = s.types[0]
      .replace(NS.hisrepo, 'hisrepo:')
      .replace(NS.prov, 'prov:')
      .replace(NS.schema, 'schema:');
    byType.set(t, (byType.get(t) ?? 0) + 1);
  }
  const countsByType = Object.fromEntries([...byType].sort((a, b) => b[1] - a[1]));

  return {
    projectId,
    projectTitle: caseFile.project.title,
    graphUri: base,
    curatedCount: caseFile.records.length,
    referenceCount: refs.length,
    citingLinkCount,
    subjects,
    countsByType,
  };
}
