import { authorizeProjectRead } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import {
  getClassTree,
  isTruthyParam,
  listInstancesByType,
  parsePaging,
  resolveClass,
  subtreeUris,
} from '@/lib/store/queries';
import { curie } from '@/lib/rdf/display';
import { localName } from '@/lib/rdf/terms';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/activities/by-type/{type}[?includeSubclasses=1&limit=100&offset=0]
 *
 * `type` is a class id from the hierarchy API, a prefixed name (hisrepo:Collecting)
 * or a URL-encoded IRI. Only resources of kind "activity" are listed.
 * Multi-valued fields come as `field` (first value) plus `fieldList`.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; type: string }> }) {
  const { id: projectId, type } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const sp = new URL(request.url).searchParams;
  const paging = parsePaging(sp);
  if ('error' in paging) return jsonError(400, paging.error);
  const includeSubclasses = isTruthyParam(sp.get('includeSubclasses'));
  try {
    const tree = await getClassTree(projectId, 'activity');
    const resolved = resolveClass(tree, type);
    if (!resolved) return jsonError(404, `不明なクラスです: ${type}`);
    const typeUris = includeSubclasses ? subtreeUris(tree, resolved.uri) : [resolved.uri];
    const { total, items } = await listInstancesByType(projectId, 'activity', typeUris, { includeSubclasses, ...paging });
    return Response.json({
      projectId,
      type,
      typeId: resolved.node?.id ?? type,
      typeUri: resolved.uri,
      typeLabel: resolved.node?.label ?? localName(resolved.uri),
      typeCurie: curie(resolved.uri),
      includeSubclasses,
      typeUris,
      data: items,
      count: items.length,
      total,
      limit: paging.limit,
      offset: paging.offset,
    });
  } catch (error) {
    console.error('activity instances fetch error:', error);
    return jsonError(500, error instanceof Error ? error.message : 'エラーが発生しました');
  }
}
