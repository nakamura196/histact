/**
 * GET /api/projects/:id/storage — storage providers of the RDM project
 * (proxied from GakuNin RDM; files are never copied into HistAct).
 * Requires a browser session (API keys carry no RDM token → 403 rdm_token_required).
 */
import { authenticate, authFailureResponse, requireAccessToken } from '@/lib/auth-helper';
import { createRdmClient } from '@/lib/rdm/client';
import { rdmRouteError } from '@/lib/rdm/projects';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const token = requireAccessToken(auth.user);
  if (!token.ok) return token.response;
  const { id: projectId } = await params;
  try {
    return Response.json(await createRdmClient({ accessToken: token.accessToken }).listStorageProviders(projectId));
  } catch (err) {
    return rdmRouteError(err, 'ストレージ一覧の取得');
  }
}
