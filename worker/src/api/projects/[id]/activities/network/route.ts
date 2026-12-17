import { authorizeProjectRead } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import { getProvNetwork, isTruthyParam } from '@/lib/store/queries';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/activities/network[?uri=<IRI>&depth=1&maxNodes=300]
 *
 * PROV graph between activities, entities and agents of the project
 * (used, wasGeneratedBy/generated, wasAssociatedWith, wasDerivedFrom,
 * wasInfluencedBy/influenced, wasInformedBy, hadMember, ...). Inverse
 * predicates are normalised so each relation appears once. With `uri`, only
 * the neighbourhood within `depth` hops (1–5) is returned; without it, every
 * resource that has at least one edge. Depth 5 reaches from a historical description
 * back to the dataset and script of a digital-history analysis (docs/design/architecture.md §4).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const sp = new URL(request.url).searchParams;
  const depth = Number(sp.get('depth') ?? 1);
  const maxNodes = Number(sp.get('maxNodes') ?? 300);
  if (!Number.isInteger(depth) || depth < 1 || depth > 5) return jsonError(400, 'depth は 1〜5 の整数で指定してください');
  if (!Number.isInteger(maxNodes) || maxNodes < 1 || maxNodes > 2000) {
    return jsonError(400, 'maxNodes は 1〜2000 の整数で指定してください');
  }
  const includeCitations = isTruthyParam(sp.get('includeCitations'));
  try {
    const network = await getProvNetwork(projectId, { center: sp.get('uri'), depth, maxNodes, includeCitations });
    return Response.json({ projectId, depth, ...network });
  } catch (error) {
    console.error('Network API error:', error);
    return jsonError(500, error instanceof Error ? error.message : 'エラーが発生しました');
  }
}
