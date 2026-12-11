/**
 * GET /api/projects/:id
 *
 * Readable by whoever may read the project (assertCanRead): anyone for a
 * project that is public on GakuNin RDM, otherwise its RDM members.
 *
 * - Browser session: if this user's membership was verified against RDM
 *   within RDM_SERVE_CACHED_MS and the node is cached, the cached node is
 *   returned at once (`source: "cache"`, `stale: false`); when the check is
 *   older than RDM_REFRESH_AFTER_MS, RDM is asked again after the response
 *   (refreshInBackground), so a change on RDM shows up from the next request.
 *   Otherwise it fetches the node from GakuNin RDM and refreshes the cache
 *   (node + this user's permissions). Opening a project in the browser is what
 *   (re-)enables API-key writes for the next 7 days.
 *   RDM outage (5xx / timeout) -> cached data with `stale: true`.
 * - API key: cached data only (`source: "cache"`); 403 if the user has no
 *   membership verified within 30 days and the project is not public.
 * - Anonymous: public projects only, with the node RDM shows to anonymous
 *   visitors (`permissions: []`).
 *
 * 200 {
 *   data: OSFNode,                     // RDM node (minimal stand-in when source=cache)
 *   cached: { title, rdmSyncedAt },
 *   permissions: string[],             // [] = read-only (not a member)
 *   membership: { permissions, verifiedAt, apiKeyCanWrite, apiKeyWriteExpiresAt } | null,
 *   resourceCount, resourcesByKind,
 *   source: "rdm" | "cache", stale: boolean, warning?: { error, code }
 * }
 * 400 invalid id · 401 unauthorized (private, not signed in) / token_expired / session_expired / invalid_api_key
 * 403 access_forbidden (signed in, cannot see the project) · 404 not on RDM
 */
import { prisma } from '@/lib/db';
import { authenticate, authFailureResponse, liveRdmToken } from '@/lib/auth-helper';
import {
  assertCanRead,
  cacheNodeForUser,
  forgetMembership,
  getPublicNode,
  isValidProjectId,
  RDM_REFRESH_AFTER_MS,
  RDM_SERVE_CACHED_MS,
  refreshInBackground,
} from '@/lib/store/access';
import { createRdmClient, RdmError, rdmErrorBody } from '@/lib/rdm/client';
import { membershipInfo, nodeFromCache, rdmRouteError, resourceCounts } from '@/lib/rdm/projects';
import type { OSFNode } from '@/types/osf';

export const dynamic = 'force-dynamic';


export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request);
  if (auth.failure === 'invalid_api_key' || auth.failure === 'invalid_rdm_token' || auth.failure === 'rdm_unavailable') return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId } = await params;
  if (!isValidProjectId(projectId)) {
    return Response.json({ error: 'projectId が不正です', code: 'invalid_project_id' }, { status: 400 });
  }

  try {
    let node: OSFNode | null = null;
    let warning: object | undefined;
    let checked = false;

    const token = liveRdmToken(user);
    if (user && token) {
      const cached = await cachedMemberView(projectId, user.id);
      if (cached) {
        const age = Date.now() - cached.member.verifiedAt.getTime();
        if (age > RDM_REFRESH_AFTER_MS) {
          refreshInBackground(projectId, { ...user, accessToken: token });
        }
        const c = (await resourceCounts([projectId]))[projectId];
        return Response.json({
          data: cached.node,
          cached: { title: cached.project.title, rdmSyncedAt: cached.project.rdmSyncedAt?.toISOString() ?? null },
          permissions: cached.member.permissions,
          membership: membershipInfo(cached.member),
          resourceCount: c.total,
          resourcesByKind: c.byKind,
          source: 'cache',
          stale: false,
        });
      }
      try {
        // Same effect as refreshFromRdm(), but keeps the node for the response.
        node = await createRdmClient({ accessToken: token }).getNode(projectId);
        await cacheNodeForUser(node, user.id);
        checked = true;
      } catch (err) {
        if (!(err instanceof RdmError)) throw err;
        if (err.code === 'forbidden' || err.code === 'not_found') {
          await forgetMembership(projectId, user.id);
          if (err.code === 'forbidden') {
            return Response.json({ error: 'このプロジェクトを見る権限がありません', code: 'access_forbidden' }, { status: 403 });
          }
          return Response.json(rdmErrorBody(err), { status: err.status });
        }
        if (['upstream', 'timeout', 'network'].includes(err.code)) warning = rdmErrorBody(err);
        // token_expired: fall through — a public project stays readable.
      }
    }

    if (!checked) {
      // RDM is down: do not ask it again, decide from the cached membership (as for API keys).
      const caller = warning && user ? { ...user, authMethod: 'apikey' as const, accessToken: undefined } : user;
      const access = await assertCanRead(caller, projectId);
      if (!access.ok) {
        if (warning && access.response.status === 403) return Response.json(warning, { status: 502 });
        if (auth.failure === 'session_expired' && access.response.status === 401) return authFailureResponse('session_expired');
        return access.response;
      }
    }

    const [project, member, counts] = await Promise.all([
      prisma.project.findUnique({ where: { id: projectId }, select: { id: true, title: true, rdmSyncedAt: true } }),
      user ? prisma.projectMember.findUnique({ where: { projectId_userId: { projectId, userId: user.id } } }) : null,
      resourceCounts([projectId]),
    ]);
    const isMember = !!member && member.permissions.length > 0;
    if (!node && !isMember && !warning) node = await getPublicNode(projectId);

    const c = counts[projectId];
    const fallback = nodeFromCache(project ?? { id: projectId, title: null }, member?.permissions);
    return Response.json({
      data: node ?? fallback,
      cached: { title: project?.title ?? null, rdmSyncedAt: project?.rdmSyncedAt?.toISOString() ?? null },
      permissions: node?.attributes?.current_user_permissions ?? member?.permissions ?? [],
      membership: member && isMember ? membershipInfo(member) : null,
      resourceCount: c.total,
      resourcesByKind: c.byKind,
      source: node ? 'rdm' : 'cache',
      stale: !node && !!liveRdmToken(user),
      ...(warning ? { warning } : {}),
    });
  } catch (err) {
    return rdmRouteError(err, 'プロジェクト詳細の取得');
  }
}

/**
 * The cached node as this member last saw it on RDM, or null when the cache
 * cannot answer (not a member, never cached, or checked too long ago).
 */
async function cachedMemberView(projectId: string, userId: string) {
  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    include: { project: { select: { title: true, rdmSyncedAt: true, rdmNode: true } } },
  });
  if (!member || member.permissions.length === 0 || !member.project.rdmNode) return null;
  if (Date.now() - member.verifiedAt.getTime() > RDM_SERVE_CACHED_MS) return null;
  const stored = member.project.rdmNode as unknown as OSFNode;
  const node: OSFNode = {
    ...stored,
    attributes: { ...stored.attributes, current_user_permissions: member.permissions, current_user_can_comment: true },
  };
  const { project, ...rest } = member;
  return { node, member: rest, project };
}
