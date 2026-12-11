import { authorizeProjectRead } from '@/lib/auth-helper';
import { projectGraphUri } from '@/lib/rdf/terms';
import { jsonError } from '@/lib/store/http';
import { getClassTree, isTruthyParam } from '@/lib/store/queries';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/entities/hierarchy[?hideEmpty=1]
 *
 * Class tree for entitys: built-in PROV / HisRePO classes merged with the
 * project's own rdfs:subClassOf statements, plus any class used by an
 * instance. `entityTypes` is a depth-first list; `parent` is the parent node `id`,
 * `count` counts direct instances and `totalCount` includes subclasses.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  try {
    const tree = await getClassTree(projectId, 'entity');
    const hideEmpty = isTruthyParam(new URL(request.url).searchParams.get('hideEmpty'));
    const nodes = hideEmpty ? tree.nodes.filter((n) => n.totalCount > 0 || n.parent === null) : tree.nodes;
    return Response.json({
      projectId,
      graphUri: projectGraphUri(projectId),
      kind: 'entity',
      root: tree.root,
      total: tree.nodes[0]?.totalCount ?? 0,
      entityTypes: nodes,
    });
  } catch (error) {
    console.error('entity hierarchy error:', error);
    return jsonError(500, error instanceof Error ? error.message : 'エラーが発生しました');
  }
}
