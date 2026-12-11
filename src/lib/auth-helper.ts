import { currentSession } from '@/lib/session-scope';
import { hashApiKey, isApiKeyFormat } from '@/lib/api-keys/generator';
import { findApiKeyByHash, touchLastUsed } from '@/lib/api-keys/store';
import { assertCanRead } from '@/lib/store/access';
import { createHash } from 'node:crypto';
import { rememberUserName } from '@/lib/users/store';
import { createRdmClient, RDM_API_BASE, RdmError } from '@/lib/rdm/client';

/**
 * session: browser login (RDM OAuth token). apikey: HistAct API key (no RDM token).
 * rdm_token: a GakuNin RDM personal access token sent as the bearer (notebooks, CLI) — treated like a
 * session: permissions are checked live against RDM. docs/design/architecture.md「ノートブックからの記録」
 */
export type AuthMethod = 'session' | 'apikey' | 'rdm_token';

export type AuthenticatedUser = {
  id: string;
  name: string | null;
  email: string | null;
  authMethod: AuthMethod;
  // Present for session and rdm_token auth — the user's GakuNin RDM token (OAuth or personal).
  accessToken?: string;
  // Only present for API-key auth.
  apiKey?: { id: string; prefix: string; label: string | null };
};

/** Why a request is unauthenticated. */
export type AuthFailure = 'missing' | 'invalid_api_key' | 'session_expired' | 'invalid_rdm_token' | 'rdm_unavailable';

export type AuthResult = { user: AuthenticatedUser; failure?: undefined } | { user: null; failure: AuthFailure };

/**
 * Resolve the caller. An `Authorization: Bearer hisrepo_...` header wins over
 * the session cookie; an unknown key is rejected rather than silently falling
 * back to the cookie, so a CLI with a revoked key gets a clear 401.
 */
export async function authenticate(request: Request): Promise<AuthResult> {
  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (isApiKeyFormat(token)) {
      const record = await findApiKeyByHash(hashApiKey(token));
      if (!record) return { user: null, failure: 'invalid_api_key' };
      touchLastUsed(record.id).catch((err) => {
        console.error('Failed to update lastUsedAt:', err);
      });
      return {
        user: {
          id: record.userId,
          name: record.label,
          email: null,
          authMethod: 'apikey',
          apiKey: { id: record.id, prefix: record.prefix, label: record.label },
        },
      };
    }
    if (token) return authenticateRdmToken(token);
  }

  const session = currentSession();
  if (session?.id) {
    if (session.error || !session.accessToken) return { user: null, failure: 'session_expired' };
    return {
      user: {
        id: session.id,
        name: session.name ?? null,
        email: session.email ?? null,
        authMethod: 'session',
        accessToken: session.accessToken,
      },
    };
  }

  return { user: null, failure: 'missing' };
}

/** The caller's RDM token when permissions can be checked live against RDM (browser login or RDM token). */
export function liveRdmToken(user: AuthenticatedUser | null | undefined): string | null {
  if (!user?.accessToken) return null;
  return user.authMethod === 'session' || user.authMethod === 'rdm_token' ? user.accessToken : null;
}

// Who owns an RDM token, remembered briefly so a notebook's burst of requests asks RDM once.
// Keyed by a hash (the token itself is not kept as a key). Failures are remembered for a shorter time.
const RDM_TOKEN_OK_TTL_MS = 5 * 60 * 1000;
const RDM_TOKEN_BAD_TTL_MS = 60 * 1000;
const rdmTokenOwners = new Map<string, { id: string | null; name: string | null; at: number }>();

async function authenticateRdmToken(token: string): Promise<AuthResult> {
  const key = createHash('sha256').update(token).digest('hex');
  const hit = rdmTokenOwners.get(key);
  const now = Date.now();
  if (hit && now - hit.at < (hit.id ? RDM_TOKEN_OK_TTL_MS : RDM_TOKEN_BAD_TTL_MS)) {
    return hit.id ? { user: rdmTokenUser(hit.id, hit.name, token) } : { user: null, failure: 'invalid_rdm_token' };
  }
  try {
    const me = await createRdmClient({ accessToken: token, timeoutMs: 10_000 }).getJson<{
      data?: { id?: string; attributes?: { full_name?: string } };
    }>(`${RDM_API_BASE}/users/me/`);
    const id = me.data?.id ?? null;
    const name = me.data?.attributes?.full_name ?? null;
    if (rdmTokenOwners.size > 1000) rdmTokenOwners.clear();
    rdmTokenOwners.set(key, { id, name, at: now });
    // Records show "作成者" by name even if this person never signed in with a browser.
    if (id) await rememberUserName(id, name);
    return id ? { user: rdmTokenUser(id, name, token) } : { user: null, failure: 'invalid_rdm_token' };
  } catch (err) {
    if (err instanceof RdmError && (err.upstreamStatus === 401 || err.upstreamStatus === 403)) {
      rdmTokenOwners.set(key, { id: null, name: null, at: now });
      return { user: null, failure: 'invalid_rdm_token' };
    }
    if (err instanceof RdmError) return { user: null, failure: 'rdm_unavailable' };
    throw err;
  }
}

function rdmTokenUser(id: string, name: string | null, token: string): AuthenticatedUser {
  return { id, name, email: null, authMethod: 'rdm_token', accessToken: token };
}

/** Test hook. */
export function clearRdmTokenCache() {
  rdmTokenOwners.clear();
}

export async function getAuthenticatedUser(request: Request): Promise<AuthenticatedUser | null> {
  return (await authenticate(request)).user;
}

const FAILURE_MESSAGES: Record<AuthFailure, string> = {
  missing: '認証が必要です。ブラウザでログインするか、Authorization: Bearer <GakuNin RDM のトークンか API キー> を指定してください',
  invalid_api_key: 'API キーが無効です（失効済みか、値が誤っています）',
  session_expired: 'ログインの有効期限が切れました。再ログインしてください',
  invalid_rdm_token: 'GakuNin RDM のアクセストークンが使えません。期限切れか、取り消されていないか確かめてください',
  rdm_unavailable: 'GakuNin RDM にトークンを確認できませんでした。時間をおいて再度お試しください',
};

/** 401 JSON `{ error, code }`. API routes must never redirect to a login page. */
export function unauthorizedResponse(message?: string, failure: AuthFailure = 'missing') {
  return Response.json(
    { error: message ?? FAILURE_MESSAGES[failure], code: failure === 'missing' ? 'unauthorized' : failure },
    { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="histact"' } }
  );
}

export function authFailureResponse(failure: AuthFailure) {
  return unauthorizedResponse(undefined, failure);
}

/** For routes that proxy GakuNin RDM and therefore need the user's RDM token. */
export function requireAccessToken(
  user: AuthenticatedUser
): { ok: true; accessToken: string } | { ok: false; response: Response } {
  if (user.authMethod === 'apikey') {
    return {
      ok: false,
      response: Response.json(
        {
          error:
            'このエンドポイントは GakuNin RDM を直接呼び出すため、ブラウザでのログインか、GakuNin RDM の個人用アクセストークンでの呼び出しが必要です（HistAct の API キーには RDM のアクセストークンが含まれません）',
          code: 'rdm_token_required',
        },
        { status: 403 }
      ),
    };
  }
  if (!user.accessToken) {
    return {
      ok: false,
      response: unauthorizedResponse(undefined, 'session_expired'),
    };
  }
  return { ok: true, accessToken: user.accessToken };
}

/** Header a notebook (API key) sends its own GakuNin RDM personal access token in. Never stored or logged. */
export const RDM_TOKEN_HEADER = 'x-rdm-access-token';

/**
 * Like requireAccessToken, but an API-key caller may also send its own RDM personal access token
 * (X-RDM-Access-Token). It is used for this request only, and only after RDM confirms that the token
 * belongs to the owner of the API key (so a key cannot act with someone else's RDM account).
 * docs/design/architecture.md「ノートブックからの記録」
 */
export async function resolveRdmAccessToken(
  request: Request,
  user: AuthenticatedUser
): Promise<{ ok: true; accessToken: string } | { ok: false; response: Response }> {
  if (user.authMethod !== 'apikey') return requireAccessToken(user);
  const token = request.headers.get(RDM_TOKEN_HEADER)?.trim();
  if (!token) return requireAccessToken(user);
  const deny = (status: number, code: string, error: string) => ({ ok: false as const, response: Response.json({ error, code }, { status }) });
  try {
    const me = await createRdmClient({ accessToken: token }).getJson<{ data?: { id?: string } }>(`${RDM_API_BASE}/users/me/`);
    if (me.data?.id !== user.id) {
      return deny(403, 'rdm_token_user_mismatch', 'GakuNin RDM のアクセストークンが、API キーの持ち主のものではありません。ご自身の RDM で発行したトークンを使ってください');
    }
  } catch (err) {
    if (err instanceof RdmError && (err.upstreamStatus === 401 || err.upstreamStatus === 403)) {
      return deny(401, 'rdm_token_invalid', 'GakuNin RDM のアクセストークンが使えません。期限切れか、取り消されていないか確かめてください');
    }
    throw err;
  }
  return { ok: true, accessToken: token };
}

export type ReadAuthResult =
  | { ok: true; user: AuthenticatedUser | null }
  | { ok: false; response: Response };

/**
 * Guard for every route that returns a project's data.
 *
 *   const read = await authorizeProjectRead(request, projectId);
 *   if (!read.ok) return read.response;
 *
 * Anonymous callers may read public GakuNin RDM projects; everyone else needs
 * to be able to see the project in RDM (see assertCanRead). A wrong API key is
 * always 401 `invalid_api_key` (never silently downgraded to anonymous); an
 * expired session is treated as anonymous, and answered with 401
 * `session_expired` when the project turns out to be private.
 */
export async function authorizeProjectRead(request: Request, projectId: string): Promise<ReadAuthResult> {
  const auth = await authenticate(request);
  // A bad credential is an error even for a public project (the caller meant to sign in; say why it failed).
  if (auth.failure === 'invalid_api_key' || auth.failure === 'invalid_rdm_token' || auth.failure === 'rdm_unavailable') {
    return { ok: false, response: authFailureResponse(auth.failure) };
  }
  const access = await assertCanRead(auth.user, projectId);
  if (!access.ok) {
    if (auth.failure === 'session_expired' && access.response.status === 401) {
      return { ok: false, response: authFailureResponse('session_expired') };
    }
    return access;
  }
  return { ok: true, user: auth.user };
}
