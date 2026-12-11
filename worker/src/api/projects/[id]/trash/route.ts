import type { ResourceKind } from '@prisma/client';
import { authorizeProjectRead } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import { RECORD_KINDS, listDeletedRecords } from '@/lib/store/trash';

export const dynamic = 'force-dynamic';

const int = (raw: string | null, fallback: number, min: number, max: number) => {
  const n = raw === null || raw === '' ? fallback : Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback;
};

/**
 * GET /api/projects/{id}/trash?limit=50&offset=0[&kind=activity|entity|agent][&all=1]
 *
 * 削除した記録: soft-deleted research records, newest deletion first.
 * `all=1` also lists deleted settings (profiles, vocabulary).
 * → 200 { data: [{ id, uri, kind, types, displayLabel, version, deletedAt, deletedBy, deletedVersion, uriTaken }], count }
 * Restore one with POST /api/projects/{id}/resources/{resourceId}/restore { version }.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const sp = new URL(request.url).searchParams;
  const kind = sp.get('kind');
  if (kind && !(RECORD_KINDS as string[]).includes(kind)) return jsonError(400, `kind は ${RECORD_KINDS.join(' / ')} のいずれかです`);
  const result = await listDeletedRecords(projectId, {
    limit: int(sp.get('limit'), 50, 1, 200),
    offset: int(sp.get('offset'), 0, 0, 1_000_000),
    kind: (kind as ResourceKind | null) ?? undefined,
    all: ['1', 'true'].includes(sp.get('all') ?? ''),
  });
  return Response.json(result);
}
