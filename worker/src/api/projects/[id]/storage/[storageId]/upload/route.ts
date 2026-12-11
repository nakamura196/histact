/**
 * POST /api/projects/:id/storage/:storageId/upload
 *
 * Streaming form (preferred; the body is passed through to RDM without being buffered,
 * which is what the Cloudflare Worker needs for large files):
 *   Content-Type: application/octet-stream, Content-Length: <bytes>
 *   ?name=<file name>  (required)  &folderId=<RDM file id of the destination folder> (optional)
 *
 * Legacy form (multipart/form-data; buffered in memory, kept for existing API users):
 *   file:     the file (required)
 *   folderId: RDM file id of the destination folder (optional; provider root otherwise)
 *
 * Uploads to GakuNin RDM (WaterButler). HistAct keeps only references.
 * Requires a browser session, or an API key with the caller's own RDM token in X-RDM-Access-Token.
 */
import { authenticate, authFailureResponse, resolveRdmAccessToken } from '@/lib/auth-helper';
import { createRdmClient } from '@/lib/rdm/client';
import { rdmRouteError } from '@/lib/rdm/projects';

export const dynamic = 'force-dynamic';

const UPLOAD_TIMEOUT_MS = 5 * 60 * 1000;

export async function POST(request: Request, { params }: { params: Promise<{ id: string; storageId: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const token = await resolveRdmAccessToken(request, auth.user);
  if (!token.ok) return token.response;
  const { id: projectId, storageId } = await params;

  const provider = storageId.includes(':') ? storageId.split(':')[1] : storageId;
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    const url = new URL(request.url);
    const name = url.searchParams.get('name');
    const length = Number(request.headers.get('content-length'));
    if (!name || !request.body) {
      return Response.json({ error: 'name（ファイル名）とファイルの本体を指定してください', code: 'bad_request' }, { status: 400 });
    }
    if (!Number.isFinite(length) || length <= 0) {
      return Response.json({ error: 'Content-Length が必要です', code: 'bad_request' }, { status: 411 });
    }
    const rdm = createRdmClient({ accessToken: token.accessToken, timeoutMs: UPLOAD_TIMEOUT_MS });
    try {
      const target = await rdm.uploadTarget(projectId, provider, url.searchParams.get('folderId') || null);
      return Response.json(await rdm.uploadFile(target, name, request.body, length));
    } catch (err) {
      return rdmRouteError(err, 'ファイルのアップロード');
    }
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: 'multipart/form-data で送信してください', code: 'bad_request' }, { status: 400 });
  }
  const file = formData.get('file');
  const folderId = formData.get('folderId');
  if (!(file instanceof File)) {
    return Response.json({ error: 'ファイルが指定されていません', code: 'bad_request' }, { status: 400 });
  }

  const rdm = createRdmClient({ accessToken: token.accessToken, timeoutMs: UPLOAD_TIMEOUT_MS });
  try {
    const target = await rdm.uploadTarget(projectId, provider, typeof folderId === 'string' && folderId ? folderId : null);
    return Response.json(await rdm.uploadFile(target, file.name, await file.arrayBuffer()));
  } catch (err) {
    return rdmRouteError(err, 'ファイルのアップロード');
  }
}
