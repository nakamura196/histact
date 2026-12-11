import { authorizeProjectRead } from '@/lib/auth-helper';
import { listPredicates } from '@/lib/store/classes';
import { expandCurie } from '@/lib/store/profile-input';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/profiles/predicates[?domain=<classIri>]
 * Predicates to offer in the profile editor: the project's rdf:Property /
 * owl:*Property declarations (with rdfs:label, rdfs:comment, domain, range and
 * a suggested datatype / sh:class), common PROV / schema.org terms, and paths
 * already used by profiles. With `domain`, properties declaring another
 * rdfs:domain are left out.
 * → { data: PredicateInfo[], count }
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const domain = new URL(request.url).searchParams.get('domain');
  const data = await listPredicates(projectId, domain ? expandCurie(domain) : null);
  return Response.json({ data, count: data.length });
}
