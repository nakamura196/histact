import { authFailureResponse, authorizeProjectRead } from '@/lib/auth-helper';
import { prisma } from '@/lib/db';
import { NS, firstValue, type Props } from '@/lib/rdf/terms';
import { jsonError } from '@/lib/store/http';

export const dynamic = 'force-dynamic';

const PAGE = 2000;

/**
 * GET /api/projects/{id}/convert/existing[?after=<uri>]
 *
 * Titles of the project's research records, for 「Excel から取り込む」: the browser
 * (and `hisrepo excel convert`) match the names written in the workbook to these
 * records (src/lib/excel/workbook.ts). Paged by IRI, 2000 per page; pass `next`
 * back as `after` until it is null.
 *
 * 200 { records: Array<{ uri, kind: 'activity'|'entity'|'agent', types, label }>, next: string | null }
 * Signed-in callers only (even on public projects), and only those who may read the project.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  if (!/^[a-z0-9]{3,20}$/i.test(projectId)) return jsonError(400, 'projectId が不正です');
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  if (!read.user) return authFailureResponse('missing');

  const after = new URL(request.url).searchParams.get('after');
  const rows = await prisma.resource.findMany({
    where: { projectId, deletedAt: null, kind: { in: ['activity', 'entity', 'agent'] }, ...(after ? { uri: { gt: after } } : {}) },
    orderBy: { uri: 'asc' },
    take: PAGE,
    select: { uri: true, kind: true, types: true, label: true },
  });
  // Records without a stored label: fall back to schema:name (needs props, so only for those rows).
  const unlabeled = rows.filter((r) => !r.label?.trim()).map((r) => r.uri);
  const names = new Map(
    unlabeled.length
      ? (await prisma.resource.findMany({ where: { projectId, uri: { in: unlabeled } }, select: { uri: true, props: true } })).map((r) => [
          r.uri,
          firstValue(r.props as Props, `${NS.schema}name`),
        ])
      : []
  );
  return Response.json({
    records: rows
      .map((r) => ({ uri: r.uri, kind: r.kind, types: r.types, label: r.label?.trim() || names.get(r.uri) || '' }))
      .filter((r) => r.label),
    next: rows.length === PAGE ? rows[rows.length - 1].uri : null,
  });
}
