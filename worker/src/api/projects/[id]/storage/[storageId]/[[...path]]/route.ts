/**
 * GET /api/projects/:id/storage/:storageId            — root of a storage provider
 * GET /api/projects/:id/storage/:storageId?fid=<id>   — children of folder <id>
 *
 * `storageId` is "<projectId>:<provider>" or just "<provider>" (e.g. osfstorage).
 * Proxied from GakuNin RDM; requires a browser session.
 */
import { authenticate, authFailureResponse, requireAccessToken } from '@/lib/auth-helper';
import { createRdmClient } from '@/lib/rdm/client';
import { rdmRouteError } from '@/lib/rdm/projects';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; storageId: string; path?: string[] }> }
) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const token = requireAccessToken(auth.user);
  if (!token.ok) return token.response;
  const { id: projectId, storageId } = await params;
  const folderId = new URL(request.url).searchParams.get('fid');
  const rdm = createRdmClient({ accessToken: token.accessToken });
  try {
    const data = folderId
      ? await rdm.listFolder(folderId)
      : await rdm.listStorageRoot(projectId, providerOf(storageId));
    return Response.json(data);
  } catch (err) {
    return rdmRouteError(err, 'ファイル/フォルダの取得');
  }
}

function providerOf(storageId: string) {
  return storageId.includes(':') ? storageId.split(':')[1] : storageId;
}
