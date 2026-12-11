import { prisma } from '@/lib/db';
import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { assertCanRead, isValidProjectId } from '@/lib/store/access';
import { jsonError } from '@/lib/store/http';
import { parseSearchParams, searchResources } from '@/lib/store/search';

export const dynamic = 'force-dynamic';

/** Upper bound of projects searched at once (each is permission-checked). */
const MAX_PROJECTS = 100;

/**
 * GET /api/search?q=&kind=&type=&project=&limit=&offset=
 *
 * Same as /api/projects/{id}/search, across the projects the caller may read.
 * Candidates are the caller's cached memberships (project_members rows,
 * refreshed whenever the user opens the project list or a project in the
 * browser); each one is then checked with assertCanRead, so a membership
 * revoked on GakuNin RDM (session) or not re-verified for 30 days (API key)
 * drops out. Optional `project` (repeatable) narrows the set, and may also name
 * a public project the caller is not a member of. Projects that fail the check
 * are silently left out (never an error), so the result never reveals them.
 *
 * Auth: session or `Authorization: Bearer <API key>`. 401 without auth.
 *
 * 200 { query, total, limit, offset, tookMs, projects: [{ id, title }], data: SearchHit[], facets }
 */
export async function GET(request: Request) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const sp = new URL(request.url).searchParams;
  const parsed = parseSearchParams(sp);
  if (!parsed.ok) return jsonError(400, parsed.error);

  const t0 = performance.now();
  const requested = sp.getAll('project').filter(Boolean);
  const only = [...new Set(requested.filter(isValidProjectId))];
  const members = requested.length ? [] : await prisma.projectMember.findMany({
    // RDM permissions are read ⊂ write ⊂ admin; an empty list means access was revoked.
    where: { userId: user.id, NOT: { permissions: { isEmpty: true } } },
    select: { projectId: true },
    orderBy: { projectId: 'asc' },
  });
  const candidates = requested.length ? only : members.map((m) => m.projectId);
  const checks = await Promise.all(candidates.slice(0, MAX_PROJECTS).map(async (id) => ((await assertCanRead(user, id, { strict: true })).ok ? id : null)));
  const readable = checks.filter((id): id is string => id !== null);
  const titles = await prisma.project.findMany({ where: { id: { in: readable } }, select: { id: true, title: true } });
  const titleOf = new Map(titles.map((p) => [p.id, p.title]));
  const result = await searchResources({ ...parsed.value, projectIds: readable });

  return Response.json({
    query: { q: parsed.value.q, kind: parsed.value.kind ?? null, type: parsed.value.type ?? null },
    total: result.total,
    limit: parsed.value.limit,
    offset: parsed.value.offset,
    tookMs: Math.round(performance.now() - t0),
    projects: readable.map((id) => ({ id, title: titleOf.get(id) ?? null })),
    data: result.hits,
    facets: result.facets,
    loose: result.loose ?? false,
  });
}
