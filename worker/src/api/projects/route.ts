/**
 * GET /api/projects?page=1&per_page=10
 *
 * Projects the caller belongs to.
 *
 * - Browser session: live list from GakuNin RDM (`source: "rdm"`). Each page
 *   refreshes the Postgres cache (project title + this user's permissions).
 *   If RDM is unreachable (5xx / timeout), the cached projects are returned
 *   with `stale: true` and `warning`.
 * - API key: cached projects only (`source: "cache"`), since API keys carry no
 *   RDM token. Open the project list in a browser to refresh the cache.
 *
 * 200 {
 *   data: Array<OSFNode & { histact: { recordCount, resourceCount, resourcesByKind, membership } }>,
 *     recordCount   = research records only (activity + entity + agent) — what the project list shows
 *     resourceCount = every resource, including form settings (profile) and vocabularies (schema)
 *   links: { next: string|null, prev: string|null },   // HistAct URLs
 *   meta: { page, perPage, total: number|null },
 *   source: "rdm" | "cache", stale: boolean, warning?: { error, code }
 * }
 * 401 { error, code: "unauthorized" | "invalid_api_key" | "session_expired" | "token_expired" }
 *
 * POST /api/projects { title, description?, standardProfiles? = true }
 *   Creates a PRIVATE project on GakuNin RDM with the caller's own RDM token (browser session or RDM token as the
 *   bearer; a HistAct API key alone cannot: 403 rdm_token_required), registers it in HistAct and, unless
 *   standardProfiles is false, installs the standard form settings (標準の入力項目).
 *   → 201 { project: { id, title, rdmUrl, histactUrl }, standardProfiles: { created } }
 */
import { authenticate, authFailureResponse, liveRdmToken, requireAccessToken, type AuthenticatedUser } from '@/lib/auth-helper';
import { cacheNodeForUser } from '@/lib/store/access';
import { jsonError } from '@/lib/store/http';
import { installStandardProfiles } from '@/lib/store/profiles';
import { createRdmClient, RdmError, rdmErrorBody } from '@/lib/rdm/client';
import {
  cacheNodesWithCounts, listCachedProjectsWithCounts, pageLinks, membershipInfo, nodeFromCache, parsePaging, rdmRouteError,
  type ResourceCounts,
} from '@/lib/rdm/projects';
import type { OSFNode } from '@/types/osf';

/** Kinds counted as research records (U-20): settings and vocabularies are not the researcher's records. */
const RECORD_KINDS = ['activity', 'entity', 'agent'] as const;

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const url = new URL(request.url);
  const { page, perPage } = parsePaging(url);

  try {
    const token = liveRdmToken(user);
    if (token) {
      try {
        const rdm = await createRdmClient({ accessToken: token }).listMyNodes({ page, perPage });
        const nodes = rdm.data ?? [];
        const now = new Date();
        // One SQL statement: refresh the cache and count the records (CPU on Workers, architecture.md §8.6).
        const counts = await cacheNodesWithCounts(nodes, user.id, now);
        const total = rdm.links?.meta?.total ?? rdm.meta?.total ?? null;
        return Response.json({
          data: nodes.map((n) => decorate(n, counts, { permissions: n.attributes?.current_user_permissions ?? [], verifiedAt: now })),
          links: pageLinks(url, page, perPage, Boolean(rdm.links?.next)),
          meta: { page, perPage, total },
          source: 'rdm',
          stale: false,
        });
      } catch (err) {
        if (!(err instanceof RdmError) || !['upstream', 'timeout', 'network'].includes(err.code)) throw err;
        return Response.json(await fromCache(user, url, page, perPage, { stale: true, warning: rdmErrorBody(err) }));
      }
    }
    return Response.json(await fromCache(user, url, page, perPage, { stale: false }));
  } catch (err) {
    return rdmRouteError(err, 'プロジェクト一覧の取得');
  }
}

async function fromCache(
  user: AuthenticatedUser,
  url: URL,
  page: number,
  perPage: number,
  extra: { stale: boolean; warning?: object }
) {
  const { total, members, counts } = await listCachedProjectsWithCounts(user.id, { page, perPage });
  return {
    data: members.map((m) => {
      const d = decorate(nodeFromCache(m.project, m.permissions), counts, m);
      return { ...d, histact: { ...d.histact, rdmSyncedAt: m.project.rdmSyncedAt?.toISOString() ?? null } };
    }),
    links: pageLinks(url, page, perPage, page * perPage < total),
    meta: { page, perPage, total },
    source: 'cache' as const,
    ...extra,
  };
}

function decorate(
  node: OSFNode,
  counts: Record<string, ResourceCounts>,
  member: { permissions: string[]; verifiedAt: Date }
) {
  const c = counts[node.id] ?? { total: 0, byKind: {}, files: 0 };
  const byKind = c.byKind as Record<string, number>;
  // Attached files are entities in RDF but not research records.
  const recordCount = RECORD_KINDS.reduce((sum, k) => sum + (byKind[k] ?? 0), 0) - c.files;
  return {
    ...node,
    histact: { recordCount, resourceCount: c.total, resourcesByKind: c.byKind, fileCount: c.files, membership: membershipInfo(member) },
  };
}

const TITLE_MAX = 200;
const DESCRIPTION_MAX = 2000;

export async function POST(request: Request) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const token = requireAccessToken(user);
  if (!token.ok) return token.response;

  const body = (await request.json().catch(() => null)) as { title?: unknown; description?: unknown; standardProfiles?: unknown } | null;
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const description = typeof body?.description === 'string' ? body.description.trim() : '';
  if (!title) return jsonError(400, 'title（プロジェクトの名前）を指定してください', { code: 'bad_request' });
  if (title.length > TITLE_MAX) return jsonError(400, `title は ${TITLE_MAX} 文字までです`, { code: 'bad_request' });
  if (description.length > DESCRIPTION_MAX) return jsonError(400, `description は ${DESCRIPTION_MAX} 文字までです`, { code: 'bad_request' });
  if (body?.standardProfiles !== undefined && typeof body.standardProfiles !== 'boolean') {
    return jsonError(400, 'standardProfiles は true か false です', { code: 'bad_request' });
  }

  let node: OSFNode;
  try {
    node = await createRdmClient({ accessToken: token.accessToken }).createNode({ title, description: description || null });
  } catch (err) {
    return rdmRouteError(err, 'GakuNin RDM でのプロジェクトの作成');
  }
  // The creator is admin on RDM; cache it now so the project is usable right away (also via API keys).
  if (!node.attributes?.current_user_permissions?.length) {
    node = { ...node, attributes: { ...node.attributes, current_user_permissions: ['read', 'write', 'admin'] } } as OSFNode;
  }
  await cacheNodeForUser(node, user.id);
  const created = body?.standardProfiles === false ? [] : (await installStandardProfiles(node.id, user.id, { locale: 'ja' })).created;

  const origin = new URL(request.url).origin;
  return Response.json(
    {
      project: {
        id: node.id,
        title: node.attributes?.title ?? title,
        rdmUrl: node.links?.html ?? `https://rdm.nii.ac.jp/${node.id}/`,
        histactUrl: `${origin}/projects/${node.id}`,
      },
      standardProfiles: { created: created.length },
    },
    { status: 201 }
  );
}
