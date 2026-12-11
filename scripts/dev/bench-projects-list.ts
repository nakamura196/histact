/**
 * CPU of the variants of GET /api/projects (the project list) against the local DB.
 *
 *   npx tsx scripts/dev/bench-projects-list.ts [--n 40] [--nodes 10]
 *   (DATABASE_URL defaults to the local docker DB on 127.0.0.1:54329)
 *
 * Writes only to `zz` projects and the member row of the fake user `zzbench-user`.
 * The RDM response is synthetic (same shape and roughly the size of a real
 * /v2/users/me/nodes/ page); the fetch itself is not measured.
 *
 * Every iteration runs inside runWithDatabase() with a fresh PrismaClient and
 * connection, as one Worker request does. Node's CPU is not the Workers' CPU, so
 * compare the variants with each other (see bench-stats.ts).
 */
import { prisma, runWithDatabase } from '@/lib/db';
import { cacheNodesWithCounts, listCachedProjectsWithCounts, resourceCounts } from '@/lib/rdm/projects';
import { NS, projectGraphUri } from '@/lib/rdf/terms';
import type { OSFNode } from '@/types/osf';

const url = process.env.DATABASE_URL ?? 'postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo';
const args = process.argv.slice(2);
const opt = (name: string, d: number) => {
  const at = args.indexOf(name);
  return at >= 0 ? Number(args[at + 1]) : d;
};
const n = opt('--n', 40);
const nodeCount = opt('--nodes', 10);
const USER = 'zzbench-user';

const PROJECTS = [
  'zzjdh001', 'zzoli', 'zzjdhcli', 'zzjdhlux', 'zzjdhsenate', 'zzjdhjpm', 'zzp7rt2', 'zzp7rt1', 'zzui1', 'zzsearch2',
  'zzfixturetest', 'zzread2', 'zzrdf1', 'zzcli1',
].slice(0, nodeCount);

/** A node shaped like RDM's (OSF v2) answer, with its many relationship links. */
function fakeNode(id: string): OSFNode {
  const api = 'https://api.rdm.nii.ac.jp/v2';
  const rel = (name: string) => [name, { links: { related: { href: `${api}/nodes/${id}/${name}/`, meta: {} } } }];
  const relationships = Object.fromEntries(
    ['children', 'comments', 'contributors', 'bibliographic_contributors', 'implicit_contributors', 'files', 'settings', 'wikis',
      'forks', 'groups', 'node_links', 'identifiers', 'affiliated_institutions', 'draft_registrations', 'registrations',
      'region', 'root', 'logs', 'linked_nodes', 'linked_registrations', 'view_only_links', 'citation', 'preprints',
      'subjects', 'license', 'storage'].map(rel)
  );
  return {
    id,
    type: 'nodes',
    attributes: {
      title: `研究プロジェクト ${id}`,
      description: '歴史研究の作業記録。'.repeat(8),
      category: 'project',
      custom_citation: null,
      date_created: '2025-09-01T00:00:00.000000Z',
      date_modified: '2026-12-01T00:00:00.000000Z',
      registration: false,
      preprint: false,
      fork: false,
      collection: false,
      tags: ['history', 'histact'],
      access_requests_enabled: true,
      node_license: null,
      analytics_key: 'x'.repeat(64),
      current_user_can_comment: true,
      current_user_permissions: ['read', 'write', 'admin'],
      current_user_is_contributor: true,
      current_user_is_contributor_or_group_member: true,
      wiki_enabled: true,
      public: false,
      subjects: [],
    },
    relationships,
    links: { html: `https://rdm.nii.ac.jp/${id}/`, self: `${api}/nodes/${id}/`, iri: `https://rdm.nii.ac.jp/${id}` },
  } as unknown as OSFNode;
}

const rdmBody = JSON.stringify({
  data: PROJECTS.map(fakeNode),
  links: { first: null, last: null, prev: null, next: null, meta: { total: PROJECTS.length, per_page: 10 } },
  meta: { version: '2.0' },
});

// ---------------------------------------------------------------- variants

type Node = OSFNode;
const parse = () => (JSON.parse(rdmBody) as { data: Node[] }).data;

/** The previous route (until 2026-12-10): Prisma upserts, 2 per node in one transaction, + two groupBy. */
async function livePrevious() {
  const nodes = parse();
  const now = new Date();
  await prisma.$transaction(
    nodes.flatMap((x) => [
      prisma.project.upsert({
        where: { id: x.id },
        create: { id: x.id, graphUri: projectGraphUri(x.id), title: x.attributes?.title ?? null, rdmSyncedAt: now },
        update: { title: x.attributes?.title ?? undefined, rdmSyncedAt: now },
      }),
      prisma.projectMember.upsert({
        where: { projectId_userId: { projectId: x.id, userId: USER } },
        create: { projectId: x.id, userId: USER, permissions: x.attributes?.current_user_permissions ?? [], verifiedAt: now },
        update: { permissions: x.attributes?.current_user_permissions ?? [], verifiedAt: now },
      }),
    ])
  );
  return previousCounts(nodes.map((x) => x.id));
}

async function previousCounts(ids: string[]) {
  const out: Record<string, { total: number; byKind: Record<string, number>; files: number }> = {};
  for (const id of ids) out[id] = { total: 0, byKind: {}, files: 0 };
  const [rows, files] = await Promise.all([
    prisma.resource.groupBy({ by: ['projectId', 'kind'], where: { projectId: { in: ids }, deletedAt: null }, _count: { _all: true } }),
    prisma.resource.groupBy({
      by: ['projectId'],
      where: { projectId: { in: ids }, deletedAt: null, types: { has: `${NS.schema}MediaObject` } },
      _count: { _all: true },
    }),
  ]);
  for (const f of files) out[f.projectId].files = f._count._all;
  for (const r of rows) {
    out[r.projectId].byKind[r.kind] = r._count._all;
    out[r.projectId].total += r._count._all;
  }
  return out;
}

/** The current route: one SQL statement. */
const liveNow = () => cacheNodesWithCounts(parse(), USER, new Date());

/** The previous cache path (API keys, RDM down): count + findMany + two groupBy. */
async function cachePrevious() {
  const where = { userId: USER, NOT: { permissions: { isEmpty: true } } };
  const [total, members] = await Promise.all([
    prisma.projectMember.count({ where }),
    prisma.projectMember.findMany({
      where,
      include: { project: { select: { id: true, title: true, rdmSyncedAt: true } } },
      orderBy: [{ verifiedAt: 'desc' }, { projectId: 'asc' }],
      take: 10,
    }),
  ]);
  // userId is not part of the new shape (the route never read it).
  return { total, members: members.map(({ userId: _u, ...m }) => m), counts: await previousCounts(members.map((m) => m.projectId)) };
}

const cacheNow = () => listCachedProjectsWithCounts(USER, { page: 1, perPage: 10 });

// ---------------------------------------------------------------- harness

async function measure(task: () => Promise<unknown>): Promise<{ cpu: number; wall: number }> {
  const c0 = process.cpuUsage();
  const t0 = performance.now();
  const { close } = await runWithDatabase(url, task);
  const c = process.cpuUsage(c0);
  const wall = performance.now() - t0;
  await close();
  return { cpu: (c.user + c.system) / 1000, wall };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function run(label: string, task: () => Promise<unknown>) {
  for (let i = 0; i < 5; i++) await measure(task);
  const rs: Array<{ cpu: number; wall: number }> = [];
  for (let i = 0; i < n; i++) rs.push(await measure(task));
  console.log(`${label.padEnd(34)} cpu ${median(rs.map((r) => r.cpu)).toFixed(2)} ms  wall ${median(rs.map((r) => r.wall)).toFixed(2)} ms`);
}

const norm = (x: unknown) => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));

async function main() {
  console.log(`${PROJECTS.length} nodes, RDM body ${(rdmBody.length / 1024).toFixed(1)} KiB, n=${n}`);
  // Same answers?
  const once = async <T>(f: () => Promise<T>) => (await runWithDatabase(url, f)).result;
  const [a, b] = [await once(livePrevious), await once(liveNow)];
  console.log('live counts equal:', norm(a) === norm(b));
  const [c, d] = [await once(cachePrevious), await once(cacheNow)];
  console.log('cache page equal:', norm(c) === norm(d), `(total ${d.total}, ${d.members.length} rows)`);
  console.log('resourceCounts equal:', norm(await once(() => previousCounts(PROJECTS))) === norm(await once(() => resourceCounts(PROJECTS))));

  await run('baseline (SELECT 1)', () => prisma.$queryRaw`SELECT 1`);
  await run('JSON.parse of the RDM page only', async () => parse());
  await run('live: previous (upserts + groupBy)', livePrevious);
  await run('live: now (one SQL)', liveNow);
  await run('cache: previous', cachePrevious);
  await run('cache: now (one SQL)', cacheNow);
  await run('resourceCounts 1 project: previous', () => previousCounts([PROJECTS[0]]));
  await run('resourceCounts 1 project: now', () => resourceCounts([PROJECTS[0]]));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    const { close } = await runWithDatabase(url, () => prisma.projectMember.deleteMany({ where: { userId: USER } }));
    await close();
  });
