import { authorizeProjectRead } from '@/lib/auth-helper';
import { SUBJECT_PAGE, loadSubjectsPage } from '@/lib/rdf/formats';
import { projectGraphUri } from '@/lib/rdf/terms';
import { jsonError } from '@/lib/store/http';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/rdf/subjects[?after=<uri>][&limit=500]
 *
 * The project's live resources as parsed RDF, one page at a time, ordered by IRI.
 * Pass `next` back as `after` until it is null. Clients write Turtle / N-Triples /
 * JSON-LD / CSV from these pages themselves (src/lib/rdf/serialize.ts, csv.ts), so a
 * large project never has to be serialized in one API request.
 *
 * 200 { projectId, graphUri, subjects: Array<{ uri, kind, types, props }>, next: string | null }
 * Read access as GET …/rdf/export.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  if (!/^[a-z0-9]{3,20}$/i.test(projectId)) return jsonError(400, 'projectId が不正です');

  const sp = new URL(request.url).searchParams;
  const limitParam = sp.get('limit');
  const limit = limitParam ? Number(limitParam) : SUBJECT_PAGE.default;
  if (!Number.isInteger(limit) || limit < 1 || limit > SUBJECT_PAGE.max) {
    return jsonError(400, `limit は 1〜${SUBJECT_PAGE.max} の整数です`);
  }
  const page = await loadSubjectsPage(projectId, { after: sp.get('after'), limit });
  return Response.json({ projectId, graphUri: projectGraphUri(projectId), ...page });
}
