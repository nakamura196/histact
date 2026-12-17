import { prisma } from '@/lib/db';
import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { assertCanRead, isValidProjectId } from '@/lib/store/access';
import { jsonError } from '@/lib/store/http';
import { intParam, SEARCH_MAX_QUERY_LENGTH } from '@/lib/store/search';
import { CROSS_PROJECT_CATEGORIES, getCrossProjectComparison } from '@/lib/store/cross-project';
import type { CrossProjectCategory } from '@/lib/cross-project/match';

export const dynamic = 'force-dynamic';

/** Upper bound of projects compared at once (each is permission-checked). */
const MAX_PROJECTS = 50;

/**
 * GET /api/cross-project/compare?q=&category=&minProjects=&project=&limit=
 *
 * Compare resources across readable projects in Postgres (no triple store).
 * Groups shared software, sources/datasets, cited works, places, agents, and
 * activities by DOI, canonical external URL, or normalized label, and traces
 * per-project activities and downstream findings (`HistoricalKnowledge` /
 * `HistoricalDescription`) for each occurrence.
 */
export async function GET(request: Request) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const sp = new URL(request.url).searchParams;

  const q = (sp.get('q') ?? '').normalize('NFKC').trim();
  if (q.length > SEARCH_MAX_QUERY_LENGTH) {
    return jsonError(400, `q は ${SEARCH_MAX_QUERY_LENGTH} 文字以内で指定してください`);
  }
  const rawCat = sp.get('category')?.trim() || undefined;
  if (rawCat && !(CROSS_PROJECT_CATEGORIES as readonly string[]).includes(rawCat)) {
    return jsonError(400, `category は ${CROSS_PROJECT_CATEGORIES.join(' / ')} のいずれかで指定してください`);
  }
  const minProjects = intParam(sp.get('minProjects'), 2, 1, MAX_PROJECTS);
  const limit = intParam(sp.get('limit'), 100, 1, 200);

  const t0 = performance.now();
  const requested = sp.getAll('project').filter(Boolean);
  const only = [...new Set(requested.filter(isValidProjectId))];
  const members = requested.length
    ? []
    : await prisma.projectMember.findMany({
        where: { userId: user.id, NOT: { permissions: { isEmpty: true } } },
        select: { projectId: true },
        orderBy: { projectId: 'asc' },
      });
  const candidates = requested.length ? only : members.map((m) => m.projectId);
  const checks = await Promise.all(
    candidates.slice(0, MAX_PROJECTS).map(async (id) => ((await assertCanRead(user, id, { strict: true })).ok ? id : null))
  );
  const readable = checks.filter((id): id is string => id !== null);
  const titles = await prisma.project.findMany({
    where: { id: { in: readable } },
    select: { id: true, title: true },
  });
  const titleOf = new Map(titles.map((p) => [p.id, p.title]));
  const projectInfos = readable.map((id) => ({ id, title: titleOf.get(id) ?? null }));

  const result = await getCrossProjectComparison(projectInfos, {
    q: q || undefined,
    category: rawCat as CrossProjectCategory | undefined,
    minProjects,
    limit,
  });

  return Response.json({
    query: { q, category: rawCat ?? null, minProjects },
    tookMs: Math.round(performance.now() - t0),
    ...result,
  });
}
