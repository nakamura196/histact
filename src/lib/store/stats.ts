import type { ResourceKind } from '@prisma/client';
import { prisma } from '@/lib/db';
import { NS, localName, projectGraphUri, type Props } from '@/lib/rdf/terms';
import { DATE_DATATYPES, isValidDateLexical, readingOfLiteral } from '@/lib/dates';
import { FILE_CLASSES, PLACE_CLASSES, entityGroup, type EntityGroup } from '@/lib/store/classify';
import { RESOURCE_KINDS, compactIri, displayLabel, type QualityItem } from '@/lib/store/search';

/**
 * The body of GET /api/projects/{id}/stats (see the route for the response shape).
 *
 * Everything comes from one SQL statement that returns one row of JSON. On
 * Cloudflare Workers (10 ms CPU per request on the free plan) each query costs
 * CPU in Prisma and the driver whatever its size; the earlier version sent ten
 * queries and used about 19 ms (2026-12-10). Only the date check runs in JS,
 * because it uses the same date parser as the editor.
 */
export async function statsReport(projectId: string, sample: number, checkEndDates: boolean) {
  const graph = projectGraphUri(projectId);
  const vocabularyPatterns = VOCABULARY_NAMESPACES.map((ns) => `${escapeLike(ns)}%`);
  const [row] = await prisma.$queryRaw<[StatsRow]>`
    WITH live AS (
      SELECT id, uri, kind, types, label, props, started_at, ended_at, updated_at
      FROM resources WHERE project_id = ${projectId} AND deleted_at IS NULL
    ), research AS (
      SELECT * FROM live WHERE kind IN ('activity', 'entity', 'agent')
    ), missing_label AS (
      SELECT * FROM research WHERE label IS NULL OR btrim(label) = ''
    ), missing_dates AS (
      SELECT * FROM live
      WHERE kind = 'activity' AND (started_at IS NULL OR (${checkEndDates} AND ended_at IS NULL))
    ), triples AS (
      SELECT r.id, r.uri, r.kind, r.types, r.label, r.props->${NAME}->0->>'value' AS name, r.updated_at, p.key AS predicate, t
      FROM research r,
           jsonb_each(r.props) p,
           jsonb_array_elements(CASE WHEN jsonb_typeof(p.value) = 'array' THEN p.value ELSE '[]'::jsonb END) t
    ), ns AS (
      SELECT regexp_replace(uri, '[^/#]*$', '') AS ns
      FROM live WHERE uri NOT LIKE '\\_:%'
      GROUP BY 1 HAVING COUNT(*) >= 2
    ), refs AS (
      SELECT id, predicate, t->>'value' AS target FROM triples
      WHERE NOT (types && ${NOT_CHECKED_CLASSES}::text[])
        AND t->>'type' = 'uri'
        AND t->>'value' <> ${graph}
        AND NOT (t->>'value' LIKE ANY(${vocabularyPatterns}::text[]))
    ), dangling AS (
      SELECT refs.*,
             EXISTS (SELECT 1 FROM resources d
                     WHERE d.project_id = ${projectId} AND d.uri = refs.target AND d.deleted_at IS NOT NULL) AS target_deleted
      FROM refs
      WHERE NOT EXISTS (SELECT 1 FROM live l WHERE l.uri = refs.target)
        AND (starts_with(refs.target, ${graph})
             OR regexp_replace(refs.target, '[^/#]*$', '') IN (SELECT ns FROM ns))
    )
    SELECT
      (SELECT json_build_object('title', title) FROM projects WHERE id = ${projectId}) AS project,
      (SELECT json_agg(k) FROM (SELECT kind, COUNT(*) AS n, MAX(updated_at) AS last FROM live GROUP BY kind) k) AS by_kind,
      (SELECT json_agg(c ORDER BY c.kind, c.n DESC, c.t) FROM (
         SELECT kind, t, COUNT(*) AS n FROM live, unnest(types) AS t GROUP BY kind, t) c) AS by_class,
      (SELECT json_agg(e) FROM (SELECT types, COUNT(*) AS n FROM live WHERE kind = 'entity' GROUP BY types) e) AS entity_types,
      (SELECT COUNT(*) FROM live WHERE kind = 'profile' AND types @> ARRAY[${`${NS.sh}NodeShape`}]) AS profiles,
      (SELECT COUNT(*) FROM missing_label) AS missing_label_count,
      (SELECT json_agg(m) FROM (
         SELECT id, uri, kind, types, label, props FROM missing_label
         ORDER BY kind, updated_at DESC LIMIT ${sample}) m) AS missing_label,
      (SELECT COUNT(*) FROM missing_dates) AS missing_dates_count,
      (SELECT json_agg(m) FROM (
         SELECT id, uri, kind, types, label, props->${NAME}->0->>'value' AS name, started_at, ended_at FROM missing_dates
         ORDER BY updated_at DESC LIMIT ${sample}) m) AS missing_dates,
      (SELECT json_agg(d) FROM (
         SELECT id, uri, kind, types, label, name, predicate, t->>'value' AS value, t->>'datatype' AS datatype
         FROM triples
         WHERE t->>'type' = 'literal'
           AND (predicate = ANY(${TIME_PREDICATES}) OR t->>'datatype' = ANY(${[...DATE_DATATYPES]}))
         ORDER BY updated_at DESC, id, predicate) d) AS date_values,
      (SELECT COUNT(*) FROM dangling) AS dangling_count,
      (SELECT COUNT(DISTINCT id) FROM dangling) AS dangling_resources,
      (SELECT json_agg(b ORDER BY b.kind, b.uri, b.predicate, b.target) FROM (
         SELECT r.id, r.uri, r.kind, r.types, r.label, r.props, d.predicate, d.target, d.target_deleted
         FROM dangling d JOIN live r ON r.id = d.id
         ORDER BY r.kind, r.uri, d.predicate, d.target LIMIT ${sample}) b) AS dangling`;

  const counts = Object.fromEntries(RESOURCE_KINDS.map((k) => [k, 0])) as Record<ResourceKind, number>;
  let lastUpdatedAt: Date | null = null;
  for (const r of row.by_kind ?? []) {
    counts[r.kind] = r.n;
    const last = r.last ? new Date(r.last) : null;
    if (last && (!lastUpdatedAt || last > lastUpdatedAt)) lastUpdatedAt = last;
  }
  const entityGroups: Record<EntityGroup, number> = { source: 0, place: 0, file: 0 };
  for (const r of row.entity_types ?? []) entityGroups[entityGroup(r.types)] += r.n;
  const records = { activity: counts.activity, entity: counts.entity, agent: counts.agent };

  return {
    project: { id: projectId, title: row.project?.title ?? null, exists: row.project !== null },
    total: records.activity + records.entity - entityGroups.file + records.agent,
    byKind: counts,
    byClass: (row.by_class ?? []).map((r) => ({ kind: r.kind, type: r.t, typeLabel: localName(r.t), count: r.n })),
    lastUpdatedAt: lastUpdatedAt?.toISOString() ?? null,
    records,
    entityGroups,
    settings: { profiles: Number(row.profiles), vocabulary: counts.schema },
    quality: {
      missingLabel: { count: Number(row.missing_label_count), items: (row.missing_label ?? []).map((r) => toItem(r)) },
      activitiesMissingDates: {
        count: Number(row.missing_dates_count),
        items: (row.missing_dates ?? []).map((r) =>
          item(r, { missingStartedAt: r.started_at === null, missingEndedAt: checkEndDates && r.ended_at === null })
        ),
      },
      danglingReferences: {
        count: Number(row.dangling_count),
        resources: Number(row.dangling_resources),
        items: (row.dangling ?? []).map((r) =>
          toItem(r, { predicate: compactIri(r.predicate), target: r.target, targetDeleted: r.target_deleted })
        ),
      },
      nonStandardDates: datesNotStandard(row.date_values ?? [], sample),
    },
    options: { checkEndDates },
  };
}

type Base = { id: string; uri: string; kind: ResourceKind; types: string[]; label: string | null };
type StatsRow = {
  project: { title: string | null } | null;
  by_kind: Array<{ kind: ResourceKind; n: number; last: string | null }> | null;
  by_class: Array<{ kind: ResourceKind; t: string; n: number }> | null;
  entity_types: Array<{ types: string[]; n: number }> | null;
  profiles: bigint;
  missing_label_count: bigint;
  missing_label: Array<Base & { props: Props }> | null;
  missing_dates_count: bigint;
  missing_dates: Array<Base & { name: string | null; started_at: string | null; ended_at: string | null }> | null;
  date_values: Array<Base & { name: string | null; predicate: string; value: string | null; datatype: string | null }> | null;
  dangling_count: bigint;
  dangling_resources: bigint;
  dangling: Array<Base & { props: Props; predicate: string; target: string; target_deleted: boolean }> | null;
};

const NAME = `${NS.schema}name`;

/** Items of the quality lists that do not need the full props (only schema:name as a fallback label). */
const item = (r: Base & { name: string | null }, detail: Record<string, string | boolean | null>): QualityItem => ({
  id: r.id,
  uri: r.uri,
  kind: r.kind,
  displayLabel: r.label?.trim() || r.name || localName(r.uri),
  typeLabels: r.types.map(localName),
  detail,
});

const toItem = (r: Base & { props: Props }, detail?: QualityItem['detail']): QualityItem => ({
  id: r.id,
  uri: r.uri,
  kind: r.kind,
  displayLabel: displayLabel({ label: r.label, uri: r.uri, props: r.props ?? {} }),
  typeLabels: r.types.map(localName),
  ...(detail ? { detail } : {}),
});

/**
 * A stored date value is standard when src/lib/dates reads it as its datatype:
 * xsd:gYear / gYearMonth / date / dateTime, or EDTF (1834~, 1830/1844, XXXX).
 * Written texts such as 天保5年 belong in the paired …Text predicate; a date field
 * holding one directly (or an unreadable value) is reported.
 */
function isStandardDate(value: string, datatype: string | null): boolean {
  const v = value.trim();
  if (datatype && DATE_DATATYPES.has(datatype)) return isValidDateLexical(v, datatype);
  // Untyped (or other-typed) values on a date predicate: accept what can be read as a stored form.
  return readingOfLiteral(v, undefined) !== null;
}

/**
 * Predicates checked even when the value has no date datatype. Only the PROV times:
 * schema:dateCreated and the like are often free text by a project's own choice (xsd:string).
 */
const TIME_PREDICATES = [`${NS.prov}startedAtTime`, `${NS.prov}endedAtTime`, `${NS.prov}generatedAtTime`];

/** First non-standard value per record, newest records first (`values` come in that order). */
function datesNotStandard(values: NonNullable<StatsRow['date_values']>, sample: number) {
  const bad = new Map<string, { row: (typeof values)[number]; predicate: string; value: string | null }>();
  for (const v of values) {
    if (!bad.has(v.id) && !isStandardDate(v.value ?? '', v.datatype)) bad.set(v.id, { row: v, predicate: v.predicate, value: v.value });
  }
  return {
    count: bad.size,
    items: [...bad.values()].slice(0, sample).map((b) => item(b.row, { predicate: b.predicate, value: b.value })),
  };
}

/**
 * IRI objects of activity / entity / agent resources that point at a subject
 * this project does not (or no longer) have.
 *
 * External links (e.g. prov:atLocation <https://www.lib.u-tokyo.ac.jp/...>)
 * are legitimate, so only IRIs that look project-local are checked: IRIs
 * under the project graph URI, or under a namespace (IRI minus its last
 * `/` or `#` segment) that at least two resources of this project use.
 *
 * Not reported, because a researcher cannot fix them (N-05): links from attached
 * files and places (their links are written by HistAct or imported), links to
 * the project itself (schema:isPartOf of a file), and links to terms of the
 * shared vocabularies (hisrepo:AsAResult, prov:…, schema:…).
 */
const VOCABULARY_NAMESPACES = [NS.prov, NS.schema, 'https://schema.org/', NS.hisrepo, NS.rdf, NS.rdfs, NS.owl, NS.skos, NS.sh, NS.dcterms, NS.dc, NS.foaf, NS.xsd];
const NOT_CHECKED_CLASSES = [...FILE_CLASSES, ...PLACE_CLASSES];
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
