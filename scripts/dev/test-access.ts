/**
 * Access-control tests against the LOCAL DB with a mocked GakuNin RDM.
 * Never calls real RDM: globalThis.fetch is replaced and any unmocked URL fails.
 *
 *   DATABASE_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo npx tsx scripts/dev/test-access.ts
 *
 * Touches only projects zzrdmt1 / zzrdmt2 / zzrdmtnone and user ids prefixed "zzrdm-test-".
 */
import assert from 'node:assert/strict';
import { prisma } from '../../src/lib/db';
import { generateApiKey } from '../../src/lib/api-keys/generator';
import {
  API_KEY_PERMISSION_TTL_MS, assertCanRead, assertCanWrite, clearPublicCache, refreshFromRdm,
} from '../../src/lib/store/access';
import { createRdmClient, isRdmUrl, RdmError } from '../../src/lib/rdm/client';
import { accessTokenNeedsRefresh, refreshAccessToken } from '../../src/lib/rdm/oauth';
import type { AuthenticatedUser } from '../../src/lib/auth-helper';

if (!process.env.DATABASE_URL?.includes('127.0.0.1')) throw new Error('refusing to run against a non-local DB');

const P = 'zzrdmt1';
const P2 = 'zzrdmt2';
const U = 'zzrdm-test-user';
const session: AuthenticatedUser = { id: U, name: 't', email: null, authMethod: 'session', accessToken: 'fake-token' };
const apikey: AuthenticatedUser = { id: U, name: null, email: null, authMethod: 'apikey' };

// ---- mock RDM ----------------------------------------------------------------
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
let handler: Handler = (url) => {
  throw new Error(`unmocked fetch: ${url}`);
};
const calls: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  calls.push(url);
  if (!url.includes('rdm.nii.ac.jp')) throw new Error(`non-RDM fetch in test: ${url}`);
  return handler(url, init);
}) as typeof fetch;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const node = (id: string, permissions: string[], extra: Record<string, unknown> = {}) => ({
  id,
  type: 'nodes',
  attributes: { title: `Title ${id}`, public: false, current_user_permissions: permissions, tags: [], ...extra },
  links: { html: `https://rdm.nii.ac.jp/${id}/`, self: '' },
});
const nodeRoute = (map: Record<string, () => Response>): Handler => (url) => {
  const m = url.match(/\/v2\/nodes\/([^/]+)\/$/);
  if (m && map[m[1]]) return map[m[1]]();
  throw new Error(`unmocked fetch: ${url}`);
};

async function status(p: Promise<{ ok: boolean; response?: Response } | { ok: true }>) {
  const r = await p;
  if (r.ok) return { status: 200, code: undefined as string | undefined };
  const res = (r as { response: Response }).response;
  return { status: res.status, code: (await res.json()).code as string };
}

async function cleanup() {
  const ids = { in: [P, P2, 'zzrdmtnone'] };
  await prisma.projectMember.deleteMany({ where: { OR: [{ userId: { startsWith: 'zzrdm-test-' } }, { projectId: ids }] } });
  await prisma.apiKey.deleteMany({ where: { userId: { startsWith: 'zzrdm-test-' } } });
  await prisma.resourceRevision.deleteMany({ where: { resource: { projectId: ids } } });
  await prisma.resource.deleteMany({ where: { projectId: ids } });
  await prisma.project.deleteMany({ where: { id: ids } });
}

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

async function main() {
  await cleanup();
  clearPublicCache();

  // ---- client -----------------------------------------------------------------
  await test('isRdmUrl only allows RDM hosts over https', async () => {
    assert.equal(isRdmUrl('https://api.rdm.nii.ac.jp/v2/nodes/x/'), true);
    assert.equal(isRdmUrl('https://files.rdm.nii.ac.jp/v1/resources/x/providers/osfstorage/'), true);
    assert.equal(isRdmUrl('https://evil.example.com/v2/'), false);
    assert.equal(isRdmUrl('https://rdm.nii.ac.jp.evil.com/'), false);
    assert.equal(isRdmUrl('http://api.rdm.nii.ac.jp/v2/'), false);
  });

  await test('client refuses to send the token to a non-RDM href', async () => {
    const before = calls.length;
    await assert.rejects(createRdmClient({ accessToken: 't' }).getJson('https://evil.example.com/'), (e: unknown) =>
      e instanceof RdmError && e.code === 'bad_request');
    assert.equal(calls.length, before, 'no request was made');
  });

  await test('client maps status codes and timeouts', async () => {
    const c = createRdmClient({ accessToken: 't' });
    for (const [s, code, httpStatus] of [[401, 'token_expired', 401], [403, 'forbidden', 403], [404, 'not_found', 404], [503, 'upstream', 502]] as const) {
      handler = () => json(s, { errors: [] });
      await assert.rejects(c.getNode(P), (e: unknown) => e instanceof RdmError && e.code === code && e.status === httpStatus);
    }
    // AbortSignal.timeout() uses an unref'd timer, so keep the loop alive meanwhile.
    handler = (_url, init) =>
      new Promise((_, reject) => {
        const keepAlive = setTimeout(() => {}, 5_000);
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(keepAlive);
          reject(init.signal!.reason);
        });
      });
    await assert.rejects(createRdmClient({ accessToken: 't', timeoutMs: 50 }).getNode(P), (e: unknown) =>
      e instanceof RdmError && e.code === 'timeout' && e.status === 504);
    await assert.rejects(c.getNode('../users/me'), (e: unknown) => e instanceof RdmError && e.code === 'bad_request');
  });

  await test('client injects fetch and sends Bearer token', async () => {
    let auth: string | null = null;
    const c = createRdmClient({
      accessToken: 'abc',
      fetch: (async (_u: RequestInfo | URL, init?: RequestInit) => {
        auth = new Headers(init?.headers).get('authorization');
        return json(200, { data: node(P, ['read']) });
      }) as typeof fetch,
    });
    assert.equal((await c.getNode(P)).id, P);
    assert.equal(auth, 'Bearer abc');
  });

  // ---- assertCanWrite ------------------------------------------------------------
  await test('session write: RDM says write -> ok, cache refreshed', async () => {
    handler = nodeRoute({ [P]: () => json(200, { data: node(P, ['read', 'write']) }) });
    assert.deepEqual(await status(assertCanWrite(session, P)), { status: 200, code: undefined });
    const m = await prisma.projectMember.findUniqueOrThrow({ where: { projectId_userId: { projectId: P, userId: U } } });
    assert.deepEqual(m.permissions, ['read', 'write']);
    assert.ok(Date.now() - m.verifiedAt.getTime() < 5000);
    const p = await prisma.project.findUniqueOrThrow({ where: { id: P } });
    assert.equal(p.title, `Title ${P}`);
    assert.ok(p.rdmSyncedAt);
  });

  await test('API key write: allowed from fresh cache without calling RDM', async () => {
    handler = (url) => {
      throw new Error(`API key path must not call RDM: ${url}`);
    };
    assert.equal((await status(assertCanWrite(apikey, P))).status, 200);
  });

  await test('API key write: verification older than 7 days -> 403', async () => {
    await prisma.projectMember.update({
      where: { projectId_userId: { projectId: P, userId: U } },
      data: { verifiedAt: new Date(Date.now() - API_KEY_PERMISSION_TTL_MS - 60_000) },
    });
    assert.deepEqual(await status(assertCanWrite(apikey, P)), { status: 403, code: 'write_verification_expired' });
  });

  await test('session write: read-only on RDM -> 403, cache downgraded, API key denied', async () => {
    handler = nodeRoute({ [P]: () => json(200, { data: node(P, ['read']) }) });
    assert.deepEqual(await status(assertCanWrite(session, P)), { status: 403, code: 'write_forbidden' });
    assert.deepEqual(await status(assertCanWrite(apikey, P)), { status: 403, code: 'write_unverified' });
  });

  await test('session write: RDM 403 -> 403 and cached membership removed', async () => {
    handler = nodeRoute({ [P]: () => json(200, { data: node(P, ['read', 'write']) }) });
    await assertCanWrite(session, P);
    handler = nodeRoute({ [P]: () => json(403, {}) });
    assert.deepEqual(await status(assertCanWrite(session, P)), { status: 403, code: 'access_forbidden' });
    assert.equal(await prisma.projectMember.count({ where: { projectId: P, userId: U } }), 0);
    assert.deepEqual(await status(assertCanWrite(apikey, P)), { status: 403, code: 'write_unverified' });
  });

  await test('session write: RDM outage -> 502 (never falls back to cache for writes)', async () => {
    handler = nodeRoute({ [P]: () => json(200, { data: node(P, ['read', 'write']) }) });
    await assertCanWrite(session, P);
    handler = nodeRoute({ [P]: () => json(503, {}) });
    assert.deepEqual(await status(assertCanWrite(session, P)), { status: 502, code: 'rdm_unavailable' });
  });

  await test('session write: RDM 401 -> 401 token_expired', async () => {
    handler = nodeRoute({ [P]: () => json(401, {}) });
    assert.deepEqual(await status(assertCanWrite(session, P)), { status: 401, code: 'token_expired' });
  });

  await test('invalid project id -> 400 without calling RDM', async () => {
    assert.deepEqual(await status(assertCanWrite(session, '../x')), { status: 400, code: 'invalid_project_id' });
  });

  await test('refreshFromRdm: signature kept; injected fetch; 404 -> null', async () => {
    const fake = (async () => json(200, { data: node(P, ['read', 'write', 'admin']) })) as unknown as typeof fetch;
    assert.deepEqual(await refreshFromRdm(P, { ...session, accessToken: 'x' }, { fetch: fake }), ['read', 'write', 'admin']);
    handler = nodeRoute({ [P]: () => json(404, {}) });
    assert.equal(await refreshFromRdm(P, { ...session, accessToken: 'x' }), null);
    handler = nodeRoute({ [P]: () => json(500, {}) });
    await assert.rejects(refreshFromRdm(P, { ...session, accessToken: 'x' }), RdmError);
  });

  // ---- assertCanRead -------------------------------------------------------------
  await test('read: anonymous uses injected isPublic', async () => {
    assert.equal((await status(assertCanRead(null, P, { isPublic: async () => true }))).status, 200);
    assert.deepEqual(await status(assertCanRead(null, P, { isPublic: async () => false })), { status: 401, code: 'unauthorized' });
    assert.deepEqual(await status(assertCanRead(null, P, { isPublic: async () => null })), { status: 502, code: 'rdm_unavailable' });
  });

  await test('read: anonymous default policy asks RDM anonymously and memoises', async () => {
    clearPublicCache();
    let n = 0;
    handler = (url, init) => {
      assert.equal(new Headers(init?.headers).get('authorization'), null, 'anonymous request carries no token');
      n++;
      return nodeRoute({ [P2]: () => json(200, { data: node(P2, [], { public: true }) }) })(url, init);
    };
    assert.equal((await status(assertCanRead(null, P2))).status, 200);
    assert.equal((await status(assertCanRead(null, P2))).status, 200);
    assert.equal(n, 1);
    clearPublicCache();
    handler = nodeRoute({ [P2]: () => json(401, {}) });
    assert.deepEqual(await status(assertCanRead(null, P2)), { status: 401, code: 'unauthorized' });
  });

  await test('read: API key with cached membership -> ok; stale beyond read TTL + private -> 403', async () => {
    handler = nodeRoute({ [P]: () => json(200, { data: node(P, ['read']) }) });
    await refreshFromRdm(P, { ...session, accessToken: 'x' });
    const priv = { isPublic: async () => false };
    assert.equal((await status(assertCanRead(apikey, P, priv))).status, 200);
    assert.deepEqual(await status(assertCanRead(apikey, P, { ...priv, now: () => Date.now() + 31 * 86400_000 })), {
      status: 403, code: 'access_forbidden',
    });
    assert.deepEqual(await status(assertCanRead({ ...apikey, id: 'zzrdm-test-other' }, P, priv)), { status: 403, code: 'access_forbidden' });
  });

  await test('read: session with RDM outage falls back to cached membership', async () => {
    handler = nodeRoute({ [P]: () => json(502, {}) });
    assert.equal((await status(assertCanRead(session, P, { isPublic: async () => false }))).status, 200);
    assert.deepEqual(await status(assertCanRead({ ...session, id: 'zzrdm-test-other' }, P, { isPublic: async () => false })), {
      status: 403, code: 'access_forbidden',
    });
  });

  await test('read: session RDM 404 -> 403 and cache dropped', async () => {
    handler = nodeRoute({ [P]: () => json(404, {}) });
    assert.deepEqual(await status(assertCanRead(session, P, { noCache: true })), { status: 403, code: 'access_forbidden' });
    assert.equal(await prisma.projectMember.count({ where: { projectId: P, userId: U } }), 0);
  });

  // ---- routes with API key (cache fallback path) ------------------------------------
  await test('GET /api/projects, /api/projects/:id, /api/me with an API key serve the cache', async () => {
    handler = nodeRoute({
      [P]: () => json(200, { data: node(P, ['read', 'write']) }),
      [P2]: () => json(200, { data: node(P2, ['read']) }),
    });
    await refreshFromRdm(P, { ...session, accessToken: 'x' });
    await refreshFromRdm(P2, { ...session, accessToken: 'x' });
    await prisma.resource.create({ data: { projectId: P, uri: 'urn:zzrdmt:a', kind: 'activity', types: [] } });
    await prisma.resource.create({ data: { projectId: P, uri: 'urn:zzrdmt:b', kind: 'entity', types: [] } });
    await prisma.resource.create({ data: { projectId: P, uri: 'urn:zzrdmt:c', kind: 'entity', types: [], deletedAt: new Date() } });

    const key = generateApiKey();
    await prisma.apiKey.create({ data: { userId: U, hash: key.hash, prefix: key.prefix, label: 'zzrdm test' } });
    handler = (url) => {
      throw new Error(`API key routes must not call RDM: ${url}`);
    };
    const req = (path: string, token = key.plaintext) =>
      new Request(`http://localhost${path}`, { headers: { Authorization: `Bearer ${token}` } });

    const list = await (await import('../../worker/src/api/projects/route')).GET(req('/api/projects?per_page=1'));
    assert.equal(list.status, 200);
    const lj = await list.json();
    assert.equal(lj.source, 'cache');
    assert.equal(lj.meta.total, 2);
    assert.equal(lj.data.length, 1);
    assert.ok(lj.links.next, 'next page link');
    const all = await (await (await import('../../worker/src/api/projects/route')).GET(req('/api/projects'))).json();
    const p1 = all.data.find((d: { id: string }) => d.id === P);
    assert.equal(p1.histact.resourceCount, 2, 'soft-deleted resources are not counted');
    assert.deepEqual(p1.histact.resourcesByKind, { activity: 1, entity: 1 });
    assert.equal(p1.histact.membership.apiKeyCanWrite, true);

    const detailMod = await import('../../worker/src/api/projects/[id]/route');
    const d = await detailMod.GET(req(`/api/projects/${P}`), { params: Promise.resolve({ id: P }) });
    assert.equal(d.status, 200);
    const dj = await d.json();
    assert.equal(dj.source, 'cache');
    assert.equal(dj.cached.title, `Title ${P}`);
    assert.deepEqual(dj.permissions, ['read', 'write']);
    assert.equal(dj.data.attributes.title, `Title ${P}`);
    // Not a member: the only RDM call allowed is the anonymous public-ness check (private -> 401 from RDM).
    handler = (url, init) => {
      assert.equal(new Headers(init?.headers).get('authorization'), null, 'public-ness is asked anonymously');
      return nodeRoute({ zzrdmtnone: () => json(401, {}) })(url, init);
    };
    const d403 = await detailMod.GET(req('/api/projects/zzrdmtnone'), { params: Promise.resolve({ id: 'zzrdmtnone' }) });
    assert.equal(d403.status, 403);
    assert.equal((await d403.json()).code, 'access_forbidden');
    handler = (url) => {
      throw new Error(`API key routes must not call RDM: ${url}`);
    };

    const me = await (await import('../../worker/src/api/me/route')).GET(req('/api/me'));
    const mj = await me.json();
    assert.equal(mj.authMethod, 'apikey');
    assert.equal(mj.apiKey.label, 'zzrdm test');
    assert.deepEqual(
      mj.projects.map((p: { id: string; apiKeyCanWrite: boolean }) => [p.id, p.apiKeyCanWrite]).sort(),
      [[P, true], [P2, false]]
    );

    const bad = await (await import('../../worker/src/api/me/route')).GET(req('/api/me', 'hisrepo_' + 'x'.repeat(40)));
    assert.equal(bad.status, 401);
    assert.equal((await bad.json()).code, 'invalid_api_key');

    const storage = await (await import('../../worker/src/api/projects/[id]/storage/route')).GET(req(`/api/projects/${P}/storage`), {
      params: Promise.resolve({ id: P }),
    });
    assert.equal(storage.status, 403);
    assert.equal((await storage.json()).code, 'rdm_token_required');
  });

  // ---- token refresh -------------------------------------------------------------
  await test('refreshAccessToken rotates tokens and flags failures', async () => {
    assert.equal(accessTokenNeedsRefresh({ accessTokenExpires: Date.now() + 10 * 60_000 }), false);
    assert.equal(accessTokenNeedsRefresh({ accessTokenExpires: Date.now() + 10_000 }), true);
    assert.equal(accessTokenNeedsRefresh({}), false);
    let body = '';
    const ok = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      body = String(init?.body);
      return json(200, { access_token: 'new', expires_in: 3600 });
    }) as typeof fetch;
    const t = await refreshAccessToken({ accessToken: 'old', refreshToken: 'r1', error: 'x' }, ok);
    assert.equal(t.accessToken, 'new');
    assert.equal(t.refreshToken, 'r1', 'kept when not rotated');
    assert.equal(t.error, undefined);
    assert.match(body, /grant_type=refresh_token/);
    const fail = (async () => json(400, { error: 'invalid_grant' })) as unknown as typeof fetch;
    assert.equal((await refreshAccessToken({ refreshToken: 'r1' }, fail)).error, 'RefreshAccessTokenError');
    assert.equal((await refreshAccessToken({}, fail)).error, 'AccessTokenExpired');
  });

  await cleanup();
  console.log('test-access: all assertions passed');
}

main()
  .catch(async (err) => {
    console.error(err);
    process.exitCode = 1;
    await cleanup().catch(() => {});
  })
  .finally(() => prisma.$disconnect());
