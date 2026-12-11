import { authorizeProjectRead } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import { getResourceDetail } from '@/lib/store/queries';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/activities/instance?uri=<IRI> | ?resourceId=<uuid>
 *
 * Outgoing properties (with predicate / object labels), incoming relations,
 * and for activities `related.generated|used|influenced`, gathered from both
 * directions (prov:generated on the activity and prov:wasGeneratedBy on the
 * entity, prov:influenced and prov:wasInfluencedBy).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const sp = new URL(request.url).searchParams;
  const uri = sp.get('uri');
  const resourceId = sp.get('resourceId');
  if (!uri && !resourceId) return jsonError(400, 'uri または resourceId を指定してください');
  try {
    const detail = await getResourceDetail(projectId, { uri, resourceId });
    if (!detail) return jsonError(404, 'リソースが見つかりません');
    return Response.json(detail);
  } catch (error) {
    console.error('activities/instance detail fetch error:', error);
    return jsonError(500, error instanceof Error ? error.message : 'エラーが発生しました');
  }
}
