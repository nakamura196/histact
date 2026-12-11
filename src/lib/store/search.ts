/**
 * Read-only queries over the resources table for search, the project
 * dashboard (stats / data quality) and the "recent edits" feed.
 *
 * Everything here is plain SQL over `resources.props` (SPARQL-JSON terms), so
 * it works without extensions. See the report in feat/search-dashboard for an
 * optional pg_trgm index that makes the ILIKE scans index-backed.
 */
import { Prisma, type ResourceKind } from '@prisma/client';
import { prisma } from '@/lib/db';
import { NS, localName, type Props } from '@/lib/rdf/terms';
import { datePredicateOfText } from '@/lib/dates';
import { KANA_TABLE, LONG_VOWEL, LONG_VOWEL_ROWS, foldForSearch, foldKana, foldWidthCase, hasKana, kanaSearchRegex } from '@/lib/search/fold';

export { foldForSearch } from '@/lib/search/fold';

export const RESOURCE_KINDS: ResourceKind[] = ['activity', 'entity', 'agent', 'profile', 'schema', 'other'];
/** Kinds that carry research content (as opposed to profiles / vocabularies). */
export const CONTENT_KINDS: ResourceKind[] = ['activity', 'entity', 'agent'];

// ---------------------------------------------------------------------------
// Presentation helpers
// ---------------------------------------------------------------------------

const PREFIXES = Object.entries(NS).sort((a, b) => b[1].length - a[1].length);

/** `http://schema.org/description` -> `schema:description` (falls back to the IRI). */
export function compactIri(iri: string): string {
  for (const [prefix, ns] of PREFIXES) {
    if (iri.startsWith(ns) && iri.length > ns.length) return `${prefix}:${iri.slice(ns.length)}`;
  }
  return iri;
}

const LABEL_PREDICATES = [
  `${NS.rdfs}label`,
  `${NS.schema}name`,
  `${NS.dcterms}title`,
  `${NS.dc}title`,
  `${NS.skos}prefLabel`,
  `${NS.foaf}name`,
  `${NS.sh}name`,
];

/**
 * Human-readable name of a resource. Many imported resources have no
 * rdfs:label, so fall back to a title-ish property, then the description,
 * then the IRI's local name.
 */
export function displayLabel(r: { label: string | null; uri: string; props: Props }): string {
  if (r.label?.trim()) return r.label.trim();
  for (const p of LABEL_PREDICATES) {
    const v = r.props[p]?.find((t) => t.type === 'literal' && t.value.trim())?.value;
    if (v) return v.trim();
  }
  const desc = r.props[`${NS.schema}description`]?.[0]?.value ?? r.props[`${NS.dcterms}description`]?.[0]?.value;
  if (desc?.trim()) return truncate(desc.trim().replace(/\s+/g, ' '), 60);
  return localName(r.uri);
}

const truncate = (s: string, n: number) => (Array.from(s).length > n ? Array.from(s).slice(0, n).join('') + '…' : s);

export type Snippet = { before: string; match: string; after: string };

/**
 * SQL for foldForSearch (src/lib/search/fold.ts): `lower(normalize(x, NFKC))`, plus, when
 * `kana`, the kana table (translate) and the long-vowel rule (one regexp per vowel row;
 * the lookbehind sees the text before that pass, like foldKana's `before`). The kana step
 * maps one character to one, so it is skipped for queries without kana (same result, cheaper).
 * The tables are our own constants (kana only), inlined as literals.
 */
export function searchFoldSql(expr: Prisma.Sql, kana: boolean): Prisma.Sql {
  const base = Prisma.sql`lower(normalize(${expr}, NFKC))`;
  if (!kana) return base;
  let out = Prisma.sql`translate(${base}, ${Prisma.raw(`'${KANA_TABLE.from}'`)}, ${Prisma.raw(`'${KANA_TABLE.to}'`)})`;
  for (const row of LONG_VOWEL_ROWS) {
    out = Prisma.sql`regexp_replace(${out}, ${Prisma.raw(`'(?<=[${row.kana}])${LONG_VOWEL}'`)}, ${Prisma.raw(`'${row.vowel}'`)}, 'g')`;
  }
  return out;
}

/** Predicates whose values are readings of the name (よみ). */
export const READING_PREDICATES = [`${NS.schema}alternateName`];
/** A literal written in kana by its language tag (ja-Hrkt, ja-Hira, ja-Kana). */
const READING_LANG = /-(hrkt|hira|kana)(-|$)/i;
export const isReadingMatch = (predicate: string, lang: string | null | undefined): boolean =>
  READING_PREDICATES.includes(predicate) || Boolean(lang && READING_LANG.test(lang));

/** Half-width voiced marks and combining marks belong to the preceding character. */
const JOINS_PREVIOUS = /^[\u0300-\u036f\u3099\u309a\uff9e\uff9f]$/;

/** Folded text plus, for each folded UTF-16 unit, the offset of its source in `text` (last entry = text.length). */
function foldWithOffsets(text: string): { folded: string; offsets: number[] } {
  let folded = '';
  const offsets: number[] = [];
  let i = 0;
  let prev = '';
  while (i < text.length) {
    const start = i;
    i += text.codePointAt(i)! > 0xffff ? 2 : 1;
    while (i < text.length && JOINS_PREVIOUS.test(text[i])) i++;
    const wide = foldWidthCase(text.slice(start, i));
    const piece = foldKana(wide, prev);
    if (wide) prev = wide.slice(-1);
    folded += piece;
    for (let k = 0; k < piece.length; k++) offsets.push(start);
  }
  offsets.push(text.length);
  return { folded, offsets };
}

/** Cut a window around the first occurrence of `q` in `text` (case- and width-insensitive). */
export function makeSnippet(text: string, q: string, radius = 40): Snippet {
  const flat = text.replace(/\s+/g, ' ');
  const needle = foldForSearch(q);
  const { folded, offsets } = foldWithOffsets(flat);
  const at = needle ? folded.indexOf(needle) : -1;
  if (at < 0) return { before: '', match: '', after: truncate(flat, radius * 2) };
  const idx = offsets[at];
  // End after the source character that produced the last matched unit (offsets ends with flat.length).
  const lastSource = offsets[at + needle.length - 1];
  let j = at + needle.length;
  while (offsets[j] <= lastSource) j++;
  const endIdx = offsets[j];
  const start = Math.max(0, idx - radius);
  const end = Math.min(flat.length, endIdx + radius);
  return {
    before: (start > 0 ? '…' : '') + flat.slice(start, idx),
    match: flat.slice(idx, endIdx),
    after: flat.slice(endIdx, end) + (end < flat.length ? '…' : ''),
  };
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export type SearchOptions = {
  projectIds: string[];
  /** Search text; matched after NFKC folding (see foldForSearch). */
  q: string;
  /** One kind, or several (e.g. CONTENT_KINDS for research records only). */
  kind?: ResourceKind | ResourceKind[];
  type?: string;
  limit: number;
  offset: number;
};

export type SearchHit = {
  id: string;
  projectId: string;
  uri: string;
  kind: ResourceKind;
  types: string[];
  typeLabels: string[];
  label: string | null;
  displayLabel: string;
  updatedAt: string;
  /** Why the resource matched, strongest first. `reading`: a よみ value matched (see isReadingMatch). */
  matchedBy: Array<'uri' | 'localName' | 'label' | 'reading' | 'literal'>;
  /**
   * `predicateLabel`: prefixed name (for developers). `fieldName`: the project's own
   * name for the field (sh:name of a form setting), when there is one. `datePredicate`:
   * for the written text of a date (hisrepo:startedAtTimeText), the date field it belongs to.
   * `reading`: the value is a reading (よみ), so the screen says 「よみに一致」.
   */
  matches: Array<{ predicate: string; predicateLabel: string; fieldName: string | null; datePredicate: string | null; reading: boolean; snippet: Snippet }>;
};

export type SearchResult = {
  /**
   * True when nothing matched the words as typed and the result is from the looser
   * search: the characters in order with anything between (人別帳 → 人別改帳).
   */
  loose?: boolean;
  total: number;
  hits: SearchHit[];
  facets: {
    kind: Partial<Record<ResourceKind, number>>;
    type: Array<{ type: string; typeLabel: string; count: number }>;
  };
};

type HitRow = {
  id: string;
  project_id: string;
  uri: string;
  kind: ResourceKind;
  types: string[];
  label: string | null;
  props: Props;
  updated_at: Date;
  hits: Array<{ p: string; v: string; l: string | null }> | null;
};

/** Literal values per resource that are reported back as snippets. */
const MAX_MATCHES_PER_HIT = 3;

/**
 * Case-, width- and kana-insensitive (see foldForSearch) substring search over `label`, the
 * subject IRI's local name (after the last `/` or `#`) and every literal
 * object in `props`, plus exact match on the full subject IRI.
 *
 * `props::text ILIKE` is used only as a cheap prefilter (jsonb text escapes
 * `"` and `\`, so it is skipped for queries containing them); the actual match
 * is decided per literal value so a hit on a predicate IRI or datatype never
 * counts.
 */
export async function searchResources(opts: SearchOptions): Promise<SearchResult> {
  const exact = await searchWith(opts, false);
  const chars = [...foldForSearch(opts.q)].filter((c) => c.trim());
  // Nothing found: try once more allowing other characters between them (人別帳 → 人別改帳), for short queries.
  if (exact.total === 0 && chars.length >= 2 && chars.length <= 12) {
    const loose = await searchWith(opts, true);
    if (loose.total > 0) return { ...loose, loose: true };
  }
  return exact;
}

async function searchWith(opts: SearchOptions, loose: boolean): Promise<SearchResult> {
  const { projectIds } = opts;
  const q = opts.q;
  if (projectIds.length === 0) return { total: 0, hits: [], facets: { kind: {}, type: [] } };
  const folded = foldForSearch(q);
  // An empty q lists everything matching kind / type (browse mode).
  const pattern = !q ? '%' : loose ? `%${[...folded].filter((c) => c.trim()).map(escapeLike).join('%')}%` : `%${escapeLike(folded)}%`;
  const looseRe = loose ? new RegExp([...folded].filter((c) => c.trim()).map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')) : null;
  const contains = (text: string) => (looseRe ? looseRe.test(foldForSearch(text)) : foldForSearch(text).includes(folded));
  const kana = hasKana(q);
  const fold = (expr: Prisma.Sql) => searchFoldSql(expr, kana);
  // Kana queries: the kana step is costly (about 6x on 20,000 records), so a regular expression
  // over the width/case-folded text (a superset, see kanaSearchRegex) picks the candidates first.
  const kanaRe = kana && q ? kanaSearchRegex(folded, loose) : null;
  const wide = (expr: Prisma.Sql) => searchFoldSql(expr, false);
  const like = (expr: Prisma.Sql) =>
    kanaRe ? Prisma.sql`(${wide(expr)} ~ ${kanaRe} AND ${fold(expr)} LIKE ${pattern})` : Prisma.sql`${fold(expr)} LIKE ${pattern}`;
  const prefilter = !q
    ? Prisma.sql`FALSE`
    : /["\\]/.test(q)
      ? Prisma.sql`TRUE`
      : kanaRe
        ? Prisma.sql`${wide(Prisma.sql`r.props::text`)} ~ ${kanaRe}`
        : Prisma.sql`${fold(Prisma.sql`r.props::text`)} LIKE ${pattern}`;

  const matched = Prisma.sql`
    FROM resources r
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('p', x.key, 'v', x.val, 'l', x.lang)) AS hits
      FROM (
        SELECT p.key, t->>'value' AS val, t->>'xml:lang' AS lang
        FROM jsonb_each(CASE WHEN ${prefilter} THEN r.props ELSE '{}'::jsonb END) p,
             jsonb_array_elements(CASE WHEN jsonb_typeof(p.value) = 'array' THEN p.value ELSE '[]'::jsonb END) t
        WHERE t->>'type' = 'literal' AND ${like(Prisma.sql`t->>'value'`)}
        LIMIT ${MAX_MATCHES_PER_HIT}
      ) x
    ) m ON TRUE
    WHERE r.project_id = ANY(${projectIds}::text[])
      AND r.deleted_at IS NULL
      AND (${q} = '' OR r.uri = ${q} OR ${like(Prisma.sql`r.label`)}
           OR lower(regexp_replace(r.uri, '^.*[/#]', '')) LIKE ${pattern} OR m.hits IS NOT NULL)`;

  const kinds = opts.kind === undefined ? [] : Array.isArray(opts.kind) ? opts.kind : [opts.kind];
  const kindFilter = kinds.length ? Prisma.sql`AND r.kind::text = ANY(${kinds}::text[])` : Prisma.empty;
  const typeFilter = opts.type ? Prisma.sql`AND r.types @> ARRAY[${opts.type}]::text[]` : Prisma.empty;

  const [rows, kindFacets, typeFacets] = await Promise.all([
    prisma.$queryRaw<HitRow[]>`
      SELECT r.id, r.project_id, r.uri, r.kind, r.types, r.label, r.props, r.updated_at, m.hits
      ${matched} ${kindFilter} ${typeFilter}
      ORDER BY CASE WHEN r.uri = ${q} THEN 0
                    WHEN ${like(Prisma.sql`r.label`)} AND ${fold(Prisma.sql`r.label`)} = ${folded} THEN 1
                    WHEN ${like(Prisma.sql`r.label`)} THEN 2
                    WHEN ${q} <> '' AND EXISTS (
                      SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.props -> ${READING_PREDICATES[0]}) = 'array'
                                                              THEN r.props -> ${READING_PREDICATES[0]} ELSE '[]'::jsonb END) y
                      WHERE ${like(Prisma.sql`y->>'value'`)}) THEN 2
                    WHEN lower(regexp_replace(r.uri, '^.*[/#]', '')) LIKE ${pattern} THEN 3
                    ELSE 4 END,
               r.updated_at DESC, r.uri
      LIMIT ${opts.limit} OFFSET ${opts.offset}`,
    // Facets ignore the filter they describe, so the UI can show what switching would yield.
    // The kind facet (which honours the type filter) also yields the total.
    prisma.$queryRaw<Array<{ kind: ResourceKind; n: bigint }>>`
      SELECT r.kind, COUNT(*)::bigint AS n ${matched} ${typeFilter} GROUP BY r.kind`,
    prisma.$queryRaw<Array<{ t: string; n: bigint }>>`
      SELECT t, COUNT(*)::bigint AS n
      FROM (SELECT r.types ${matched} ${kindFilter}) s, unnest(s.types) AS t
      GROUP BY t ORDER BY n DESC, t`,
  ]);

  const fieldNames = await profileFieldNames(
    projectIds,
    rows.flatMap((r) => (r.hits ?? []).map((h) => datePredicateOfText(h.p) ?? h.p))
  );

  const hits: SearchHit[] = rows.map((r) => {
    const props = (r.props ?? {}) as Props;
    const matchedBy: SearchHit['matchedBy'] = [];
    if (q && r.uri === q) matchedBy.push('uri');
    if (q && r.label && contains(r.label)) matchedBy.push('label');
    if (q && r.uri !== q && localName(r.uri).toLowerCase().includes(folded)) matchedBy.push('localName');
    if (r.hits?.some((h) => isReadingMatch(h.p, h.l))) matchedBy.push('reading');
    if (r.hits?.some((h) => !isReadingMatch(h.p, h.l))) matchedBy.push('literal');
    return {
      id: r.id,
      projectId: r.project_id,
      uri: r.uri,
      kind: r.kind,
      types: r.types,
      typeLabels: r.types.map(localName),
      label: r.label,
      displayLabel: displayLabel({ label: r.label, uri: r.uri, props }),
      updatedAt: r.updated_at.toISOString(),
      matchedBy,
      matches: (r.hits ?? []).map((h) => {
        const datePredicate = datePredicateOfText(h.p);
        return {
          predicate: h.p,
          predicateLabel: compactIri(h.p),
          fieldName: fieldNames.get(`${r.project_id}|${datePredicate ?? h.p}`) ?? null,
          datePredicate,
          reading: isReadingMatch(h.p, h.l),
          snippet: makeSnippet(h.v, q),
        };
      }),
    };
  });

  return {
    total: kinds.length
      ? kindFacets.filter((f) => kinds.includes(f.kind)).reduce((sum, f) => sum + Number(f.n), 0)
      : kindFacets.reduce((sum, f) => sum + Number(f.n), 0),
    hits,
    facets: {
      kind: Object.fromEntries(kindFacets.map((f) => [f.kind, Number(f.n)])),
      type: typeFacets.map((f) => ({ type: f.t, typeLabel: localName(f.t), count: Number(f.n) })),
    },
  };
}

/** sh:name of the form-setting fields for these predicates, keyed `projectId|predicate` (Japanese name first). */
async function profileFieldNames(projectIds: string[], predicates: string[]): Promise<Map<string, string>> {
  const wanted = [...new Set(predicates)];
  const out = new Map<string, string>();
  if (!wanted.length) return out;
  const SH = NS.sh;
  const rows = await prisma.$queryRaw<Array<{ project_id: string; path: string; names: Array<{ value: string; 'xml:lang'?: string }> | null }>>`
    SELECT project_id, props -> ${`${SH}path`} -> 0 ->> 'value' AS path, props -> ${`${SH}name`} AS names
    FROM resources
    WHERE project_id = ANY(${projectIds}::text[]) AND deleted_at IS NULL AND kind = 'profile'
      AND props -> ${`${SH}path`} -> 0 ->> 'value' = ANY(${wanted}::text[])`;
  for (const r of rows) {
    const names = r.names ?? [];
    const name = (names.find((n) => !n['xml:lang'] || n['xml:lang'].startsWith('ja')) ?? names[0])?.value?.trim();
    const key = `${r.project_id}|${r.path}`;
    if (name && !out.has(key)) out.set(key, name);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Stats / data quality
// ---------------------------------------------------------------------------

export type QualityItem = {
  id: string;
  uri: string;
  kind: ResourceKind;
  displayLabel: string;
  typeLabels: string[];
  detail?: Record<string, string | boolean | null>;
};

// ---------------------------------------------------------------------------
// Recent edits
// ---------------------------------------------------------------------------

export async function recentChanges(projectId: string, limit: number) {
  const [resources, revisions] = await Promise.all([
    prisma.resource.findMany({
      where: { projectId, deletedAt: null },
      orderBy: [{ updatedAt: 'desc' }, { uri: 'asc' }],
      take: limit,
      select: {
        id: true, uri: true, kind: true, types: true, label: true, props: true, version: true,
        createdAt: true, updatedAt: true, createdBy: true, updatedBy: true,
      },
    }),
    prisma.resourceRevision.findMany({
      where: { resource: { projectId } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: {
        version: true, deleted: true, userId: true, createdAt: true, types: true,
        resource: { select: { id: true, uri: true, kind: true, label: true, props: true, version: true, deletedAt: true } },
      },
    }),
  ]);

  return {
    resources: resources.map((r) => ({
      id: r.id,
      uri: r.uri,
      kind: r.kind,
      types: r.types,
      typeLabels: r.types.map(localName),
      displayLabel: displayLabel({ label: r.label, uri: r.uri, props: r.props as Props }),
      version: r.version,
      action: r.version === 1 ? ('created' as const) : ('updated' as const),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      createdBy: r.createdBy,
      updatedBy: r.updatedBy,
    })),
    revisions: revisions.map((v) => ({
      resourceId: v.resource.id,
      uri: v.resource.uri,
      kind: v.resource.kind,
      displayLabel: displayLabel({ label: v.resource.label, uri: v.resource.uri, props: v.resource.props as Props }),
      types: v.types,
      typeLabels: v.types.map(localName),
      /** Version that was replaced by this change. */
      replacedVersion: v.version,
      action: v.deleted ? ('deleted' as const) : ('updated' as const),
      userId: v.userId,
      createdAt: v.createdAt.toISOString(),
      resourceDeleted: v.resource.deletedAt !== null,
      currentVersion: v.resource.version,
    })),
  };
}

// ---------------------------------------------------------------------------
// Query-string parsing shared by /api/projects/[id]/search and /api/search
// ---------------------------------------------------------------------------

export const SEARCH_MAX_QUERY_LENGTH = 200;
export const SEARCH_MAX_LIMIT = 100;

export function intParam(raw: string | null, fallback: number, min: number, max: number): number {
  const n = raw === null || raw === '' ? fallback : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/**
 * `kind` accepts one kind or a comma-separated list (`kind=activity,entity,agent`
 * = research records only). `q` is NFKC-normalised (full-width → half-width).
 */
export function parseSearchParams(
  sp: URLSearchParams
): { ok: true; value: Omit<SearchOptions, 'projectIds'> } | { ok: false; error: string } {
  const q = (sp.get('q') ?? '').normalize('NFKC').trim();
  if (q.length > SEARCH_MAX_QUERY_LENGTH) return { ok: false, error: `q は ${SEARCH_MAX_QUERY_LENGTH} 文字以内で指定してください` };
  const kinds = (sp.get('kind') ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const bad = kinds.find((k) => !RESOURCE_KINDS.includes(k as ResourceKind));
  if (bad) return { ok: false, error: `kind は ${RESOURCE_KINDS.join(' / ')} のいずれか（カンマ区切りで複数可）です` };
  if (!q && !kinds.length && !sp.get('type')) return { ok: false, error: 'q（検索語）、kind、type のいずれかを指定してください' };
  const unique = [...new Set(kinds)] as ResourceKind[];
  return {
    ok: true,
    value: {
      q,
      kind: unique.length === 0 ? undefined : unique.length === 1 ? unique[0] : unique,
      type: sp.get('type') || undefined,
      limit: intParam(sp.get('limit'), 20, 1, SEARCH_MAX_LIMIT),
      offset: intParam(sp.get('offset'), 0, 0, 100_000),
    },
  };
}
