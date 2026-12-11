/**
 * POST /api/projects/:id/attachments  { fileId }
 *   Register a GakuNin RDM file as a schema:MediaObject resource (found again by
 *   its RDM page URL, so repeated calls return the same resource: 201 created / 200 existing).
 *   Looks the file up in RDM → browser session required, or an API key + the caller's own RDM token in X-RDM-Access-Token
 *   (without it: 403 rdm_token_required).
 *   Linking a record to the file is a normal resources PUT of schema:associatedMedia.
 *
 * GET /api/projects/:id/attachments?resourceId=<record id>
 *   Files a record points at with schema:associatedMedia (no RDM call).
 */
import { normalizeRdmFileId } from '@/lib/attachments/model';
import { authenticate, authFailureResponse, resolveRdmAccessToken, authorizeProjectRead } from '@/lib/auth-helper';
import { createRdmClient } from '@/lib/rdm/client';
import { rdmRouteError } from '@/lib/rdm/projects';
import { assertCanWrite, isValidProjectId } from '@/lib/store/access';
import { attachRdmFile, listAttachments, rdmFileNodeId, type RdmFileLike } from '@/lib/store/attachments';
import { jsonError, serializeResource } from '@/lib/store/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  if (!isValidProjectId(projectId)) return jsonError(400, 'projectId が不正です');
  const resourceId = new URL(request.url).searchParams.get('resourceId');
  if (!resourceId) return jsonError(400, 'resourceId（ファイルを添付した記録の ID）を指定してください');
  const data = await listAttachments(projectId, resourceId);
  if (!data) return jsonError(404, 'リソースが見つかりません');
  return Response.json({ data, count: data.length });
}

export async function POST(request: Request, { params }: Params) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const token = await resolveRdmAccessToken(request, auth.user);
  if (!token.ok) return token.response;
  const { id: projectId } = await params;
  const access = await assertCanWrite(auth.user, projectId);
  if (!access.ok) return access.response;

  const body = await request.json().catch(() => null);
  const fileId = normalizeRdmFileId(body?.fileId);
  if (!fileId) return jsonError(400, 'fileId（GakuNin RDM のファイル ID）を指定してください', { code: 'bad_request' });

  let file: RdmFileLike;
  try {
    file = (await createRdmClient({ accessToken: token.accessToken }).getFile(fileId)) as RdmFileLike;
  } catch (err) {
    return rdmRouteError(err, 'ファイル情報の取得');
  }
  if (file.attributes?.kind !== 'file') return jsonError(400, 'フォルダは添付できません。ファイルを選んでください', { code: 'not_a_file' });
  const nodeId = rdmFileNodeId(file);
  if (nodeId && nodeId !== projectId) {
    return jsonError(400, 'このファイルは別の GakuNin RDM プロジェクトのものです', { code: 'other_project' });
  }

  const { resource, created } = await attachRdmFile({ projectId, file, userId: auth.user.id });
  return Response.json({ resource: serializeResource(resource), created }, { status: created ? 201 : 200 });
}
