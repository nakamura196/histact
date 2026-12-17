/**
 * Postgres-backed cross-project comparison query (no triple store).
 *
 * Fetches research resources (`activity`, `entity`, `agent`) across the caller's
 * readable projects and delegates matching + provenance tracing to
 * `src/lib/cross-project/match.ts`.
 */
import { prisma } from '@/lib/db';
import type { Props } from '@/lib/rdf/terms';
import {
  compareAcrossProjects,
  type CrossProjectCategory,
  type CrossProjectCompareOptions,
  type CrossProjectCompareResult,
  type CrossProjectResourceRow,
  type ProjectInfo,
} from '@/lib/cross-project/match';

export const CROSS_PROJECT_CATEGORIES: readonly CrossProjectCategory[] = [
  'software',
  'source',
  'cited',
  'place',
  'agent',
  'activity',
  'other',
] as const;

export async function getCrossProjectComparison(
  projects: ProjectInfo[],
  opts: CrossProjectCompareOptions = {}
): Promise<CrossProjectCompareResult> {
  if (projects.length === 0) {
    return { projects: [], totalGroups: 0, countsByCategory: {}, groups: [] };
  }
  const projectIds = projects.map((p) => p.id);
  const rows = await prisma.resource.findMany({
    where: {
      projectId: { in: projectIds },
      deletedAt: null,
      kind: { in: ['activity', 'entity', 'agent'] },
    },
    select: {
      id: true,
      projectId: true,
      uri: true,
      kind: true,
      types: true,
      label: true,
      props: true,
    },
    orderBy: [{ projectId: 'asc' }, { uri: 'asc' }],
  });

  const typedRows: CrossProjectResourceRow[] = rows.map((r) => ({
    id: r.id,
    projectId: r.projectId,
    uri: r.uri,
    kind: r.kind,
    types: r.types,
    label: r.label,
    props: (r.props ?? {}) as Props,
  }));

  return compareAcrossProjects(projects, typedRows, opts);
}
