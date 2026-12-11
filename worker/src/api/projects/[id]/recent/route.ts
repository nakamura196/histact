import { authorizeProjectRead } from '@/lib/auth-helper';
import { recentActions } from '@/lib/store/trash';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/recent?limit=10[&all=1]
 *
 * 最近の操作 on research records (activity / entity / agent), newest first.
 * `all=1` also includes settings (profiles, vocabulary).
 * 200 {
 *   actions: [{ id, uri, kind, types, displayLabel,
 *               action: "created"|"updated"|"deleted"|"restored", at, userId,
 *               version,          // version after this action (created = 1)
 *               currentVersion, deletedNow,
 *               canRestore }]     // true on the delete that left the record deleted
 * }
 * `limit` 1–100 (default 10).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const sp = new URL(request.url).searchParams;
  const raw = Number(sp.get('limit') ?? 10);
  const limit = Number.isFinite(raw) ? Math.min(100, Math.max(1, Math.trunc(raw))) : 10;
  const actions = await recentActions(projectId, { limit, all: ['1', 'true'].includes(sp.get('all') ?? '') });
  return Response.json({ actions });
}
