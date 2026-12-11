/**
 * Who may read / write a project.
 *
 * GakuNin RDM is authoritative for membership. Browser sessions carry the
 * user's RDM token, so every write re-checks RDM and refreshes the
 * project_members cache (one-way: RDM -> Postgres). API keys have no RDM
 * token; they may write only if the same user's "write" permission was
 * verified via a browser session within API_KEY_PERMISSION_TTL_MS.
 *
 * If RDM answers 403/404 for a session user, the cached membership is deleted
 * so that API keys lose access as soon as the browser notices the revocation.
 *
 * Reads follow the same source of truth: only people who can see the project
 * in RDM may read its HistAct data, and public RDM projects are readable by
 * anyone (see assertCanRead and docs/design/architecture.md).
 */
import { prisma, runInBackground } from '@/lib/db';
import type { AuthenticatedUser } from '@/lib/auth-helper';

/** Browser login or an RDM token: permissions can be asked of RDM right now (same as liveRdmToken in auth-helper). */
const liveToken = (user: AuthenticatedUser | null | undefined) =>
  user?.accessToken && (user.authMethod === 'session' || user.authMethod === 'rdm_token') ? user.accessToken : null;
import { ensureProject } from '@/lib/store/resources';
import type { Prisma } from '@prisma/client';
import { createRdmClient, RdmError, rdmErrorBody, type RdmClientOptions } from '@/lib/rdm/client';
import type { OSFNode } from '@/types/osf';

export const API_KEY_PERMISSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** How long a session-verified membership lets an API key *read* a private project. */
export const API_KEY_READ_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const PROJECT_ID_RE = /^[a-z0-9]{3,20}$/i;

export type AccessResult = { ok: true } | { ok: false; response: Response };

const deny = (status: number, error: string, code: string): AccessResult => ({
  ok: false,
  response: Response.json({ error, code }, { status }),
});

export function isValidProjectId(projectId: string) {
  return PROJECT_ID_RE.test(projectId);
}

/** Store what RDM said about a node for this user (title + permissions). */
export async function cacheNodeForUser(node: OSFNode, userId: string, now = new Date()): Promise<string[]> {
  const permissions: string[] = node.attributes?.current_user_permissions ?? [];
  const title = node.attributes?.title;
  await ensureProject(node.id);
  await prisma.$transaction([
    prisma.project.update({ where: { id: node.id }, data: { title: title ?? undefined, rdmSyncedAt: now, rdmNode: sharedNode(node) } }),
    prisma.projectMember.upsert({
      where: { projectId_userId: { projectId: node.id, userId } },
      create: { projectId: node.id, userId, permissions, verifiedAt: now },
      update: { permissions, verifiedAt: now },
    }),
  ]);
  rememberPublic(node.id, node.attributes?.public === true);
  if (permissions.length === 0) forgetReadDecisions(node.id, userId);
  return permissions;
}

/** The node without the per-user fields, as stored in projects.rdm_node. */
function sharedNode(node: OSFNode): Prisma.InputJsonValue {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { current_user_permissions, current_user_can_comment, ...attributes } = node.attributes ?? ({} as OSFNode['attributes']);
  return JSON.parse(JSON.stringify({ ...node, attributes })) as Prisma.InputJsonValue;
}

/** RDM says the user can no longer see the project: drop the cached membership. */
export async function forgetMembership(projectId: string, userId: string) {
  forgetReadDecisions(projectId, userId);
  await prisma.projectMember.deleteMany({ where: { projectId, userId } });
}

/**
 * Fetch the node from RDM with the user's token and cache title + permissions.
 * Returns the permissions, or null if RDM says the user cannot see the node
 * (401/403/404). Throws on RDM outages (5xx / timeout / network).
 */
export async function refreshFromRdm(
  projectId: string,
  user: AuthenticatedUser & { accessToken: string },
  deps: Pick<RdmClientOptions, 'fetch' | 'timeoutMs'> = {}
): Promise<string[] | null> {
  try {
    const node = await createRdmClient({ ...deps, accessToken: user.accessToken }).getNode(projectId);
    return await cacheNodeForUser(node, user.id);
  } catch (err) {
    if (err instanceof RdmError && (err.code === 'forbidden' || err.code === 'not_found')) {
      await forgetMembership(projectId, user.id);
      return null;
    }
    if (err instanceof RdmError && (err.code === 'token_expired' || err.code === 'bad_request')) return null;
    throw err;
  }
}

export async function assertCanWrite(user: AuthenticatedUser, projectId: string): Promise<AccessResult> {
  if (!isValidProjectId(projectId)) return deny(400, 'projectId が不正です', 'invalid_project_id');

  const token = liveToken(user);
  if (token) {
    try {
      const node = await createRdmClient({ accessToken: token }).getNode(projectId);
      const permissions = await cacheNodeForUser(node, user.id);
      if (!permissions.includes('write')) return deny(403, 'このプロジェクトへの書き込み権限がありません', 'write_forbidden');
      return { ok: true };
    } catch (err) {
      return rdmFailure(err, projectId, user.id);
    }
  }

  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: user.id } },
  });
  if (!member || !member.permissions.includes('write')) {
    return deny(
      403,
      'このプロジェクトへの書き込み権限が確認できません。一度ブラウザでログインしてプロジェクトを開いてください',
      'write_unverified'
    );
  }
  if (Date.now() - member.verifiedAt.getTime() > API_KEY_PERMISSION_TTL_MS) {
    return deny(403, '権限の確認期限が切れています。ブラウザでログインしてプロジェクトを開き直してください', 'write_verification_expired');
  }
  return { ok: true };
}

async function rdmFailure(err: unknown, projectId: string, userId: string): Promise<AccessResult> {
  if (err instanceof RdmError) {
    if (err.code === 'forbidden' || err.code === 'not_found') {
      await forgetMembership(projectId, userId);
      return deny(403, 'このプロジェクトにアクセスする権限がありません', 'access_forbidden');
    }
    if (err.code === 'token_expired') return { ok: false, response: Response.json(rdmErrorBody(err), { status: 401 }) };
  }
  console.error('RDM permission check failed:', err instanceof Error ? err.message : err);
  return deny(502, 'GakuNin RDM に権限を確認できませんでした。時間をおいて再度お試しください', 'rdm_unavailable');
}

// ---------------------------------------------------------------------------
// Read access
// ---------------------------------------------------------------------------

/**
 * Pluggable pieces of the read policy (tests inject them).
 * Public-ness is asked from RDM anonymously and memoised in-process for
 * PUBLIC_CACHE_TTL_MS; it is deliberately not stored in Postgres, because a
 * stale "public" would keep a project that became private readable.
 */
export type ReadPolicy = {
  /** true = public on RDM, false = private, null = unknown (RDM unreachable). */
  isPublic?: (projectId: string) => Promise<boolean | null>;
  /** Max age of a cached membership for API-key reads. */
  apiKeyReadTtlMs?: number;
  /** Used by the default isPublic / session check (tests inject a mock). */
  rdm?: Pick<RdmClientOptions, 'fetch' | 'timeoutMs'>;
  now?: () => number;
  /** Skip the short-lived decision cache (tests). */
  noCache?: boolean;
  /**
   * Ask RDM before answering once the membership is older than
   * READ_DECISION_TTL_MS (the pre-2026-12-10 behaviour). Cross-project search
   * uses it, because there a leftover membership row is the only thing that
   * nominates a project.
   */
  strict?: boolean;
  /** Where the background re-check runs (tests capture it to await it). */
  background?: (label: string, task: () => Promise<unknown>) => void;
};

/** How long an anonymous "is this project public?" answer is reused. */
export const PUBLIC_CACHE_TTL_MS = 60 * 1000;
/**
 * How long a positive read decision for a signed-in caller is reused without
 * asking RDM again. A page load fires ~10 API requests; without this each one
 * would be an RDM round trip. Trade-off: a revoked member can keep reading for
 * up to this long (writes are always checked live).
 */
export const READ_DECISION_TTL_MS = 60 * 1000;
/**
 * A session caller whose membership was verified within RDM_SERVE_CACHED_MS
 * is answered from the DB at once; if the check is older than
 * RDM_REFRESH_AFTER_MS, RDM is asked again after the response. A revocation
 * on RDM is therefore noticed by the first request after RDM_REFRESH_AFTER_MS
 * and enforced from the one after it. Measured on Workers (2026-12-10): the
 * live RDM check cost 20-30 ms CPU and 1.5-2 s per request.
 */
export const RDM_REFRESH_AFTER_MS = 5 * 60 * 1000;
export const RDM_SERVE_CACHED_MS = 24 * 60 * 60 * 1000;

const refreshing = new Set<string>(); // userId:projectId, one background re-check at a time per isolate

/** Re-check the membership on RDM after the response (deduplicated per isolate). */
export function refreshInBackground(
  projectId: string,
  user: AuthenticatedUser & { accessToken: string },
  options: { rdm?: ReadPolicy['rdm']; background?: ReadPolicy['background'] } = {}
) {
  const key = `${user.id}:${projectId}`;
  if (refreshing.has(key)) return;
  refreshing.add(key);
  (options.background ?? runInBackground)('rdm membership refresh', () =>
    refreshFromRdm(projectId, user, options.rdm).finally(() => refreshing.delete(key))
  );
}

const publicCache = new Map<string, { value: boolean; node: OSFNode | null; at: number }>();
const readDecisions = new Map<string, number>(); // key -> expiresAt
const MAX_CACHE_ENTRIES = 5_000;

function prune<V>(map: Map<string, V>) {
  if (map.size <= MAX_CACHE_ENTRIES) return;
  // Maps iterate in insertion order: drop the oldest half.
  let n = map.size / 2;
  for (const key of map.keys()) {
    if (n-- <= 0) break;
    map.delete(key);
  }
}

function rememberPublic(projectId: string, value: boolean, node: OSFNode | null = null) {
  const prev = publicCache.get(projectId);
  // Keep an anonymously fetched node (safe to show to anyone) unless public-ness changed.
  publicCache.set(projectId, { value, node: node ?? (prev?.value === value ? prev.node : null), at: Date.now() });
  prune(publicCache);
}

const decisionKey = (user: AuthenticatedUser, projectId: string) => `${user.authMethod}:${user.id}:${projectId}`;

function forgetReadDecisions(projectId: string, userId: string) {
  readDecisions.delete(`session:${userId}:${projectId}`);
  readDecisions.delete(`apikey:${userId}:${projectId}`);
  readDecisions.delete(`rdm_token:${userId}:${projectId}`);
}

/** Test hook: clears the public-ness memo and the read decision cache. */
export function clearPublicCache() {
  publicCache.clear();
  readDecisions.clear();
}

async function defaultIsPublic(projectId: string, rdm: ReadPolicy['rdm'] = {}): Promise<boolean | null> {
  const hit = publicCache.get(projectId);
  if (hit && Date.now() - hit.at < PUBLIC_CACHE_TTL_MS) return hit.value;
  try {
    const node = await createRdmClient({ timeoutMs: 5_000, ...rdm }).getNode(projectId);
    const pub = node.attributes?.public === true;
    rememberPublic(projectId, pub, pub ? node : null);
    return pub;
  } catch (err) {
    if (err instanceof RdmError && ['token_expired', 'forbidden', 'not_found'].includes(err.code)) {
      rememberPublic(projectId, false);
      return false;
    }
    return null;
  }
}

/** Public on GakuNin RDM? (anonymous RDM request, memoised). null = RDM unreachable. */
export function isProjectPublic(projectId: string): Promise<boolean | null> {
  return isValidProjectId(projectId) ? defaultIsPublic(projectId) : Promise.resolve(false);
}

/**
 * RDM node of a public project as an anonymous visitor sees it (memoised).
 * null when the project is not public or RDM is unreachable.
 */
export async function getPublicNode(projectId: string, rdm: ReadPolicy['rdm'] = {}): Promise<OSFNode | null> {
  if (!isValidProjectId(projectId)) return null;
  const hit = publicCache.get(projectId);
  if (hit && Date.now() - hit.at < PUBLIC_CACHE_TTL_MS && (!hit.value || hit.node)) return hit.value ? hit.node : null;
  publicCache.delete(projectId);
  return (await defaultIsPublic(projectId, rdm)) ? (publicCache.get(projectId)?.node ?? null) : null;
}

/**
 * Read access to a project's HistAct data. Only people who can see the
 * project in GakuNin RDM may read it; public RDM projects are readable by anyone.
 *
 * - session:   a positive decision from the last READ_DECISION_TTL_MS, or a
 *              membership verified against RDM within RDM_SERVE_CACHED_MS, is
 *              reused (older than RDM_REFRESH_AFTER_MS: RDM is re-checked in the
 *              background; policy.strict keeps the old 60 s limit);
 *              otherwise RDM is asked live (RDM returns the node iff the user
 *              may see it, which covers public projects too). On an RDM outage
 *              the cached membership (same TTL as API keys) is used.
 * - API key:   cached membership (any permission) verified within
 *              apiKeyReadTtlMs, or a public project.
 * - anonymous: public projects only.
 *
 * Denials: 401 `unauthorized` (anonymous, private), 401 `token_expired`
 * (session whose RDM token expired, private), 403 `access_forbidden`
 * (signed in without access), 502 `rdm_unavailable`.
 */
export async function assertCanRead(
  user: AuthenticatedUser | null,
  projectId: string,
  policy: ReadPolicy = {}
): Promise<AccessResult> {
  if (!isValidProjectId(projectId)) return deny(400, 'projectId が不正です', 'invalid_project_id');
  const now = policy.now ?? Date.now;
  const isPublic = policy.isPublic ?? ((id: string) => defaultIsPublic(id, policy.rdm));
  const useCache = !policy.noCache;
  const granted = (): AccessResult => {
    if (user && useCache) {
      readDecisions.set(decisionKey(user, projectId), now() + READ_DECISION_TTL_MS);
      prune(readDecisions);
    }
    return { ok: true };
  };

  if (user && useCache) {
    const until = readDecisions.get(decisionKey(user, projectId));
    if (until && until > now()) return { ok: true };
  }

  let tokenExpired = false;
  let rdmDown = false;
  const token = liveToken(user);
  if (user && token) {
    const member = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: user.id } },
    });
    const age = member ? now() - member.verifiedAt.getTime() : Infinity;
    // Verified against RDM moments ago (e.g. by the project list or another request): no second round trip.
    if (useCache && member && member.permissions.length > 0 && age <= READ_DECISION_TTL_MS) {
      return granted();
    }
    // Verified recently enough: answer from the DB, re-check RDM after the response.
    if (useCache && !policy.strict && member && member.permissions.length > 0 && age <= RDM_SERVE_CACHED_MS) {
      if (age > RDM_REFRESH_AFTER_MS) {
        refreshInBackground(projectId, { ...user, accessToken: token }, { rdm: policy.rdm, background: policy.background });
      }
      return granted();
    }
    try {
      const node = await createRdmClient({ ...policy.rdm, accessToken: token }).getNode(projectId);
      await cacheNodeForUser(node, user.id);
      return granted();
    } catch (err) {
      if (err instanceof RdmError && err.code === 'token_expired') {
        tokenExpired = true; // still readable if the project is public
      } else if (err instanceof RdmError && ['upstream', 'timeout', 'network'].includes(err.code)) {
        console.warn(`RDM read check failed (${err.code}), using cached membership`);
        rdmDown = true;
      } else {
        return rdmFailure(err, projectId, user.id);
      }
    }
  }

  if (user && (user.authMethod === 'apikey' || rdmDown)) {
    const member = await prisma.projectMember.findUnique({
      where: { projectId_userId: { projectId, userId: user.id } },
    });
    const ttl = policy.apiKeyReadTtlMs ?? API_KEY_READ_TTL_MS;
    if (member && member.permissions.length > 0 && now() - member.verifiedAt.getTime() <= ttl) {
      // Do not cache a decision taken from the fallback path while RDM is down.
      return rdmDown ? { ok: true } : granted();
    }
  }

  const pub = await isPublic(projectId);
  if (pub === true) return granted();
  if (pub === null) {
    return deny(502, 'GakuNin RDM に公開状態を確認できませんでした。時間をおいて再度お試しください', 'rdm_unavailable');
  }
  if (tokenExpired) {
    return deny(401, 'GakuNin RDM のログインの有効期限が切れました。再ログインしてください', 'token_expired');
  }
  if (!user) {
    return {
      ok: false,
      response: Response.json(
        { error: 'このプロジェクトは非公開です。ログインするか API キーを指定してください', code: 'unauthorized' },
        { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="histact"' } }
      ),
    };
  }
  return deny(
    403,
    user.authMethod === 'apikey'
      ? 'このプロジェクトの閲覧権限が確認できません。一度ブラウザでログインしてプロジェクトを開いてください（確認から 30 日間、API キーで読めます）'
      : 'このプロジェクトを見る権限がありません',
    'access_forbidden'
  );
}
