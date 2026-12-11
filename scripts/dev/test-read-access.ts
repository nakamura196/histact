/**
 * Read access to project data: only people who can see the project in GakuNin
 * RDM may read it; public RDM projects are readable by anyone.
 * LOCAL ONLY — never point this at real GakuNin RDM.
 *
 * Part 1 (in-process, always): decision cache, token expiry.
 * Part 2 (HTTP): against a RUNNING demo app + mock RDM with a public project:
 *   DEMO_PROJECT_ID=zzacl npm run -s demo:reset
 *   DEMO_PROJECT_ID=zzacl MOCK_PUBLIC_PROJECT_ID=zzpub1 MOCK_RDM_PORT=4101 npx tsx scripts/demo/mock-rdm.ts
 *   WORKER_PORT=4001 MOCK_RDM_PORT=4101 npm run demo:app
 *
 * Usage:
 *   HISREPO_URL=http://localhost:4001 DATABASE_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo npx tsx scripts/dev/test-read-access.ts
 *   (without HISREPO_URL only part 1 runs)
 *
 * Touches projects zzacl (private demo) / zzpub1 (public) / zzrahidden, user ids prefixed "zzra-", and
 * the mock RDM's "outsider" user.
 */
import { SESSION_COOKIE, sessionCookie } from '../demo/session-cookie';
import { prisma } from '../../src/lib/db';
import { generateApiKey } from '../../src/lib/api-keys/generator';
import { assertCanRead, clearPublicCache, forgetMembership, RDM_REFRESH_AFTER_MS, READ_DECISION_TTL_MS } from '../../src/lib/store/access';
import { ensureProject } from '../../src/lib/store/resources';
import type { AuthenticatedUser } from '../../src/lib/auth-helper';

if (!process.env.DATABASE_URL?.includes('127.0.0.1')) throw new Error('refusing to run against a non-local DB');
const BASE = process.env.HISREPO_URL?.replace(/\/+$/, '') ?? null;
if (BASE && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error(`refusing non-local URL ${BASE}`);

const PRIV = process.env.DEMO_PROJECT_ID ?? 'zzacl';
const PUB = process.env.MOCK_PUBLIC_PROJECT_ID ?? 'zzpub1';
const HIDDEN = 'zzrahidden';
const UNIT = 'zzraunit';
if (!PRIV.startsWith('zz') || !PUB.startsWith('zz')) throw new Error('test projects must start with zz');

let pass = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    pass++;
    console.log(`  PASS ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail === undefined ? '' : `: ${typeof detail === 'string' ? detail.slice(0, 400) : JSON.stringify(detail).slice(0, 400)}`}`);
  }
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const nodeBody = (id: string, permissions: string[], pub = false) => ({
  data: { id, type: 'nodes', attributes: { title: `T ${id}`, public: pub, current_user_permissions: permissions, tags: [] }, links: { html: '', self: '' } },
});

async function statusOf(p: ReturnType<typeof assertCanRead>) {
  const r = await p;
  if (r.ok) return { status: 200, code: undefined as string | undefined };
  return { status: r.response.status, code: (await r.response.json()).code as string };
}

async function cleanup() {
  await prisma.projectMember.deleteMany({ where: { OR: [{ userId: { startsWith: 'zzra-' } }, { userId: 'outsider' }, { projectId: { in: [HIDDEN, UNIT] } }] } });
  await prisma.apiKey.deleteMany({ where: { userId: { startsWith: 'zzra-' } } });
  await prisma.resourceRevision.deleteMany({ where: { resource: { projectId: { in: [PUB, HIDDEN, UNIT] } } } });
  await prisma.resource.deleteMany({ where: { projectId: { in: [PUB, HIDDEN, UNIT] } } });
  await prisma.project.deleteMany({ where: { id: { in: [HIDDEN, UNIT] } } });
}

// ---------------------------------------------------------------------------
// Part 1: in-process
// ---------------------------------------------------------------------------

async function unit() {
  console.log('\n[part 1] in-process');
  clearPublicCache();
  const user: AuthenticatedUser = { id: 'zzra-unit', name: 't', email: null, authMethod: 'session', accessToken: 'tok' };
  let calls = 0;
  let reply: () => Response = () => json(200, nodeBody(UNIT, ['read']));
  const rdm = {
    fetch: (async () => {
      calls++;
      return reply();
    }) as unknown as typeof fetch,
  };

  // Decision cache: one RDM call per user+project per READ_DECISION_TTL_MS.
  const r1 = await statusOf(assertCanRead(user, UNIT, { rdm }));
  const r2 = await statusOf(assertCanRead(user, UNIT, { rdm }));
  check('session member: 200, second read within the TTL does not call RDM', r1.status === 200 && r2.status === 200 && calls === 1, { r1, r2, calls });

  // The DB recency shortcut (membership verified by RDM moments ago) works across instances.
  clearPublicCache();
  const r3 = await statusOf(assertCanRead(user, UNIT, { rdm }));
  check('fresh verifiedAt (< TTL) is reused after the in-memory cache is gone', r3.status === 200 && calls === 1, { r3, calls });

  // Cache-first: after the TTL the DB answers at once; RDM is re-checked in the background
  // once the check is older than RDM_REFRESH_AFTER_MS, and a revocation applies from the next request.
  reply = () => json(403, {});
  const pending: Array<() => Promise<unknown>> = [];
  const background = (_label: string, task: () => Promise<unknown>) => void pending.push(task);
  const soon = () => Date.now() + READ_DECISION_TTL_MS + 1_000;
  clearPublicCache();
  const r4a = await statusOf(assertCanRead(user, UNIT, { rdm, background, now: soon }));
  check('after the TTL, before RDM_REFRESH_AFTER_MS: 200 from the DB, no RDM call', r4a.status === 200 && calls === 1 && pending.length === 0, { r4a, calls });
  const strict = await statusOf(assertCanRead(user, UNIT, { rdm, background, now: soon, strict: true, noCache: true }));
  check('strict (cross-project search): RDM is asked live -> 403', strict.status === 403 && calls === 2, { strict, calls });
  // the strict denial already dropped the row; put it back for the background case
  await prisma.projectMember.create({ data: { projectId: UNIT, userId: user.id, permissions: ['read'], verifiedAt: new Date() } });
  clearPublicCache();
  const later = () => Date.now() + RDM_REFRESH_AFTER_MS + 1_000;
  const r4 = await statusOf(assertCanRead(user, UNIT, { rdm, background, now: later }));
  check('older than RDM_REFRESH_AFTER_MS: 200 at once, one background re-check scheduled', r4.status === 200 && calls === 2 && pending.length === 1, { r4, calls, pending: pending.length });
  await Promise.all(pending.map((task) => task()));
  check('background re-check asked RDM and dropped the revoked membership', calls === 3 && (await prisma.projectMember.count({ where: { projectId: UNIT, userId: user.id } })) === 0, { calls });
  const r4c = await statusOf(assertCanRead(user, UNIT, { rdm, background, now: later }));
  check('the next request after the re-check: 403 access_forbidden', r4c.status === 403 && r4c.code === 'access_forbidden', r4c);

  // forgetMembership (e.g. a write check saw 403) clears the decision cache immediately.
  reply = () => json(200, nodeBody(UNIT, ['read']));
  await assertCanRead(user, UNIT, { rdm, now: later });
  await forgetMembership(UNIT, user.id);
  reply = () => json(403, {});
  const r5 = await statusOf(assertCanRead(user, UNIT, { rdm }));
  check('forgetMembership clears the cached decision', r5.status === 403, r5);

  // RDM token expired: public projects stay readable, private ones ask to sign in again.
  reply = () => json(401, {});
  const r6 = await statusOf(assertCanRead({ ...user, id: 'zzra-exp' }, UNIT, { rdm, isPublic: async () => true, noCache: true }));
  const r7 = await statusOf(assertCanRead({ ...user, id: 'zzra-exp' }, UNIT, { rdm, isPublic: async () => false, noCache: true }));
  check('expired RDM token + public -> 200', r6.status === 200, r6);
  check('expired RDM token + private -> 401 token_expired', r7.status === 401 && r7.code === 'token_expired', r7);

  // API key never calls RDM for members; non-members only get the public check.
  const key: AuthenticatedUser = { id: 'zzra-unit-key', name: null, email: null, authMethod: 'apikey' };
  const r8 = await statusOf(assertCanRead(key, UNIT, { isPublic: async () => false, noCache: true }));
  check('API key without membership, private -> 403 access_forbidden', r8.status === 403 && r8.code === 'access_forbidden', r8);
  const r9 = await statusOf(assertCanRead(null, UNIT, { isPublic: async () => false }));
  check('anonymous, private -> 401 unauthorized', r9.status === 401 && r9.code === 'unauthorized', r9);
}

// ---------------------------------------------------------------------------
// Part 2: HTTP
// ---------------------------------------------------------------------------

type Auth = { cookie?: string; key?: string };
async function get(path: string, auth: Auth = {}) {
  const headers: Record<string, string> = {};
  if (auth.cookie) headers.Cookie = `${SESSION_COOKIE}=${auth.cookie}`;
  if (auth.key) headers.Authorization = `Bearer ${auth.key}`;
  const res = await fetch(`${BASE}${path}`, { headers, redirect: 'manual' });
  const text = await res.text();
  let body: { code?: string; [k: string]: unknown } = {};
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, body, text };
}

const cookieFor = (id: string, accessToken: string) =>
  sessionCookie({ id, name: id, accessToken, accessTokenExpires: Date.now() + 3600_000, exp: Date.now() + 3600_000 });

async function newKey(userId: string, memberships: Array<{ projectId: string; ageDays: number }>) {
  const k = generateApiKey();
  await prisma.apiKey.create({ data: { userId, hash: k.hash, prefix: k.prefix, label: 'zzra test' } });
  for (const m of memberships) {
    await ensureProject(m.projectId);
    const verifiedAt = new Date(Date.now() - m.ageDays * 86400_000);
    await prisma.projectMember.upsert({
      where: { projectId_userId: { projectId: m.projectId, userId } },
      create: { projectId: m.projectId, userId, permissions: ['read', 'write'], verifiedAt },
      update: { permissions: ['read', 'write'], verifiedAt },
    });
  }
  return k.plaintext;
}

/** Every GET that returns project data (one representative URL each). */
async function readPaths(projectId: string) {
  const r = await prisma.resource.findFirst({ where: { projectId, deletedAt: null, kind: 'activity' }, select: { id: true, uri: true } });
  const id = r?.id ?? '00000000-0000-4000-8000-000000000000';
  const uri = encodeURIComponent(r?.uri ?? 'https://example.org/x');
  const p = `/api/projects/${projectId}`;
  return [
    p,
    `${p}/stats?sample=1`,
    `${p}/recent`,
    `${p}/timeline`,
    `${p}/search?q=a`,
    `${p}/resources?kind=activity`,
    `${p}/resources/${id}`,
    `${p}/resources/${id}/revisions`,
    `${p}/trash`,
    `${p}/attachments?resourceId=${id}`,
    `${p}/classes?kind=activity`,
    `${p}/profiles`,
    `${p}/profiles/predicates`,
    `${p}/profiles/for-class?class=prov:Activity`,
    `${p}/activities/hierarchy`,
    `${p}/activities/by-type/Activity`,
    `${p}/activities/instance?resourceId=${id}`,
    `${p}/activities/network?uri=${uri}`,
    `${p}/entities/hierarchy`,
    `${p}/agents/hierarchy`,
    `${p}/entity?resourceId=${id}`,
    `${p}/rdf/export?format=turtle`,
    `${p}/rdf/export?format=csv`,
    `${p}/rdf/export?stats=1`,
    `/api/profiles/list?projectId=${projectId}`,
    `/api/activity-classes?projectId=${projectId}`,
  ];
}

async function http() {
  console.log(`\n[part 2] HTTP ${BASE} private=${PRIV} public=${PUB}`);
  const ping = await fetch(`${BASE}/api/openapi.json`).catch(() => null);
  if (!ping?.ok) throw new Error(`app not reachable at ${BASE}`);
  const probe = await get(`/api/projects/${PUB}`);
  if (probe.status !== 200) throw new Error(`public project ${PUB} not readable (${probe.status}); start the mock RDM with MOCK_PUBLIC_PROJECT_ID=${PUB}`);

  await ensureProject(PUB);
  await prisma.resource.create({ data: { projectId: PUB, uri: `https://api.rdm.nii.ac.jp/v2/nodes/${PUB}/activities/zzra1`, kind: 'activity', types: ['http://www.w3.org/ns/prov#Activity'], label: 'zzra 公開の記録' } });

  const member = await cookieFor('demouser', 'demo-token');
  const outsider = await cookieFor('outsider', 'outsider-token');
  const expired = await cookieFor('zzra-expired', 'expired-token');
  const keyMember = await newKey('zzra-member', [{ projectId: PRIV, ageDays: 1 }, { projectId: HIDDEN, ageDays: 31 }]);
  const keyStale = await newKey('zzra-stale', [{ projectId: PRIV, ageDays: 31 }]);
  const keyNone = await newKey('zzra-none', []);

  const privPaths = await readPaths(PRIV);
  const pubPaths = await readPaths(PUB);

  const all = async (paths: string[], auth: Auth, want: (r: Awaited<ReturnType<typeof get>>) => boolean) => {
    const bad: Array<[string, number, string | undefined]> = [];
    for (const path of paths) {
      const r = await get(path, auth);
      if (!want(r)) bad.push([path, r.status, r.body.code]);
    }
    return bad;
  };
  const is = (status: number, code?: string) => (r: { status: number; body: { code?: string } }) => r.status === status && (code === undefined || r.body.code === code);
  const readable = (r: { status: number }) => r.status === 200 || r.status === 404; // 404 = no such record, but access was granted

  let bad = await all(privPaths, {}, is(401, 'unauthorized'));
  check(`anonymous, private: all ${privPaths.length} read routes -> 401 unauthorized`, bad.length === 0, bad);
  bad = await all(pubPaths, {}, readable);
  check(`anonymous, public: all ${pubPaths.length} read routes -> 200`, bad.length === 0, bad);
  const anonDetail = await get(`/api/projects/${PUB}`);
  check('anonymous, public: project detail has permissions [] (read-only)', Array.isArray(anonDetail.body.permissions) && (anonDetail.body.permissions as string[]).length === 0, anonDetail.body);

  bad = await all(privPaths, { cookie: member }, readable);
  check('session member, private: read routes -> 200', bad.length === 0, bad);
  bad = await all(privPaths, { cookie: outsider }, is(403, 'access_forbidden'));
  check('session non-member (RDM 403), private: read routes -> 403 access_forbidden', bad.length === 0, bad);
  bad = await all(pubPaths.slice(0, 6), { cookie: outsider }, readable);
  check('session non-member, public: readable', bad.length === 0, bad);
  const exp = await get(`/api/projects/${PRIV}/stats`, { cookie: expired });
  check('session with expired RDM token, private -> 401 token_expired', exp.status === 401 && exp.body.code === 'token_expired', exp.body);

  bad = await all(privPaths, { key: keyMember }, readable);
  check('API key, membership verified 1 day ago: read routes -> 200', bad.length === 0, bad);
  bad = await all(privPaths.slice(0, 6), { key: keyStale }, is(403, 'access_forbidden'));
  check('API key, membership verified 31 days ago -> 403 access_forbidden', bad.length === 0, bad);
  bad = await all(privPaths.slice(0, 6), { key: keyNone }, is(403, 'access_forbidden'));
  check('API key without membership -> 403 access_forbidden', bad.length === 0, bad);
  bad = await all(pubPaths.slice(0, 6), { key: keyNone }, readable);
  check('API key without membership, public -> 200', bad.length === 0, bad);
  const invalid = await get(`/api/projects/${PUB}/stats`, { key: `hisrepo_${'x'.repeat(40)}` });
  check('invalid API key, even on a public project -> 401 invalid_api_key', invalid.status === 401 && invalid.body.code === 'invalid_api_key', invalid.body);

  // Cross-project search: only projects the caller can read right now.
  const ids = (r: { body: { projects?: unknown } }) => ((r.body.projects as Array<{ id: string }>) ?? []).map((p) => p.id).sort();
  const sMember = await get('/api/search?q=a', { key: keyMember });
  check(`search (API key): ${PRIV} included, stale ${HIDDEN} excluded`, sMember.status === 200 && ids(sMember).includes(PRIV) && !ids(sMember).includes(HIDDEN), ids(sMember));
  // Outsider with a leftover membership row (revoked on RDM, cache not yet updated).
  await prisma.projectMember.upsert({
    where: { projectId_userId: { projectId: PRIV, userId: 'outsider' } },
    create: { projectId: PRIV, userId: 'outsider', permissions: ['read'], verifiedAt: new Date(Date.now() - 3600_000) },
    update: { permissions: ['read'], verifiedAt: new Date(Date.now() - 3600_000) },
  });
  const sOutsider = await get('/api/search?q=a', { cookie: outsider });
  check('search (session): project revoked on RDM is excluded despite a cached membership row', sOutsider.status === 200 && !ids(sOutsider).includes(PRIV), ids(sOutsider));
  const sNamed = await get(`/api/search?q=a&project=${PUB}&project=${PRIV}`, { key: keyNone });
  check('search with project=: public included, private without access silently excluded', sNamed.status === 200 && ids(sNamed).join() === PUB, ids(sNamed));
  const sAnon = await get('/api/search?q=a');
  check('search without auth -> 401', sAnon.status === 401, sAnon.body);

  // Pages: the layout decides from GET /api/projects/{id}; the HTML shell itself carries no project data.
  const page = await fetch(`${BASE}/ja/projects/${PRIV}`).then((r) => r.text());
  check('private project page HTML (anonymous) contains no record titles', !page.includes('宗門人別改帳'), 'record title found in HTML');
}

async function main() {
  await cleanup();
  try {
    await unit();
    if (BASE) await http();
    else console.log('\n[part 2] skipped (set HISREPO_URL to run the HTTP checks)');
  } finally {
    await cleanup();
  }
  console.log(`\n${pass} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  - ${f}`);
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
