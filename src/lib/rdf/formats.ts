/**
 * Export formats and the database read behind them. Writing is in
 * serialize.ts (no dependencies), parsing in parse.ts (n3; browser and CLI).
 */
import { prisma } from '@/lib/db';
import type { Props } from '@/lib/rdf/terms';
import { RDF_FORMATS, isRdfFormat, serializeRdf, type ParsedSubject, type RdfFormat } from '@/lib/rdf/serialize';

export type ExportFormat = RdfFormat;
export const EXPORT_FORMATS = RDF_FORMATS;
export const isExportFormat = isRdfFormat;

/** Same rows and order as exportProjectTurtle(), as parsed subjects. */
export async function loadProjectSubjects(projectId: string): Promise<ParsedSubject[]> {
  const rows = await prisma.resource.findMany({
    where: { projectId, deletedAt: null },
    orderBy: [{ kind: 'asc' }, { uri: 'asc' }],
    select: { uri: true, types: true, props: true },
  });
  return rows.map((r) => ({ uri: r.uri, types: r.types, props: r.props as Props }));
}

export const serializeNTriples = (subjects: ParsedSubject[]): Promise<string> => Promise.resolve(serializeRdf('ntriples', subjects, ''));
export const serializeJsonLd = (subjects: ParsedSubject[], graphUri: string): string => serializeRdf('jsonld', subjects, graphUri);

/** One page of the project's live resources, ordered by IRI (keyset paging: pass the last uri as `after`). */
export type SubjectRow = ParsedSubject & { kind: string };
export const SUBJECT_PAGE = { default: 500, max: 1000 } as const;

export async function loadSubjectsPage(
  projectId: string,
  opts: { after?: string | null; limit?: number } = {}
): Promise<{ subjects: SubjectRow[]; next: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? SUBJECT_PAGE.default, 1), SUBJECT_PAGE.max);
  const rows = await prisma.resource.findMany({
    where: { projectId, deletedAt: null, ...(opts.after ? { uri: { gt: opts.after } } : {}) },
    orderBy: { uri: 'asc' },
    take: limit,
    select: { uri: true, kind: true, types: true, props: true },
  });
  return {
    subjects: rows.map((r) => ({ uri: r.uri, kind: r.kind, types: r.types, props: r.props as Props })),
    next: rows.length === limit ? rows[rows.length - 1].uri : null,
  };
}

/** Live resources, research records and triples of a project, counted in SQL (no rows reach JS). */
export async function countProjectRdf(projectId: string): Promise<{ subjects: number; records: number; triples: number }> {
  const [row] = await prisma.$queryRaw<Array<{ subjects: number; records: number; triples: number }>>`
    SELECT count(*)::int AS subjects,
           (count(*) FILTER (WHERE kind::text IN ('activity', 'entity', 'agent')))::int AS records,
           (coalesce(sum(cardinality(types)), 0)
             + coalesce(sum((SELECT coalesce(sum(jsonb_array_length(v)), 0) FROM jsonb_each(props) AS e(k, v) WHERE jsonb_typeof(v) = 'array')), 0))::int AS triples
      FROM resources
     WHERE project_id = ${projectId} AND deleted_at IS NULL`;
  return row ?? { subjects: 0, records: 0, triples: 0 };
}
