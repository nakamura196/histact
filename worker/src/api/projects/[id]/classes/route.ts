import { authorizeProjectRead } from '@/lib/auth-helper';
import { CLASS_KINDS, getClassTree, type ClassKind } from '@/lib/store/classes';
import { jsonError } from '@/lib/store/http';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/classes?kind=activity|entity|agent
 * Class tree built from the project's rdfs:Class / owl:Class declarations,
 * rdfs:subClassOf, the rdf:type values in use, and built-in HisRePO / PROV
 * defaults. `classes` is in depth-first order (use `depth` to indent).
 * → { kind, roots: [iri], classes: [{ uri, label, comment, parents, children,
 *     superClasses, depth, builtIn, declared, instanceCount, totalInstanceCount,
 *     profile: { id, label, count } | null }], count }
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const kind = (new URL(request.url).searchParams.get('kind') ?? 'activity') as ClassKind;
  if (!CLASS_KINDS.includes(kind)) return jsonError(400, `kind は ${CLASS_KINDS.join(' / ')} のいずれかです`);
  const { roots, classes } = await getClassTree(projectId, kind);
  return Response.json({ kind, roots, classes, count: classes.length });
}
