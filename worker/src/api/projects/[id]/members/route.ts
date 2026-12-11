/**
 * GET /api/projects/:id/members?page=1&per_page=50
 *
 * Contributors of the project, from GakuNin RDM (authoritative). Requires a
 * browser session. Also refreshes the caller's cached permissions.
 *
 * 200 { data: Array<{ userId, fullName, permission, bibliographic, index }>, links: { next, prev }, meta: { page, perPage, total } }
 */
import { authenticate, authFailureResponse, requireAccessToken } from '@/lib/auth-helper';
import { createRdmClient } from '@/lib/rdm/client';
import { pageLinks, parsePaging, rdmRouteError } from '@/lib/rdm/projects';
import { refreshFromRdm } from '@/lib/store/access';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const token = requireAccessToken(auth.user);
  if (!token.ok) return token.response;
  const { id: projectId } = await params;
  const url = new URL(request.url);
  const { page, perPage } = parsePaging(url, 50);
  try {
    const rdm = await createRdmClient({ accessToken: token.accessToken }).listContributors(projectId, { page, perPage });
    refreshFromRdm(projectId, { ...auth.user, accessToken: token.accessToken }).catch((err) =>
      console.error('Failed to refresh membership cache:', err)
    );
    return Response.json({
      data: rdm.data.map((c) => ({
        // contributor ids are "<nodeId>-<userId>"
        userId: c.embeds?.users?.data?.id ?? c.id.split('-').pop() ?? c.id,
        fullName: c.embeds?.users?.data?.attributes?.full_name ?? c.attributes.unregistered_contributor ?? null,
        permission: c.attributes.permission,
        bibliographic: c.attributes.bibliographic,
        index: c.attributes.index ?? null,
      })),
      links: pageLinks(url, page, perPage, Boolean(rdm.links?.next)),
      meta: { page, perPage, total: rdm.links?.meta?.total ?? rdm.meta?.total ?? null },
    });
  } catch (err) {
    return rdmRouteError(err, 'メンバー一覧の取得');
  }
}
