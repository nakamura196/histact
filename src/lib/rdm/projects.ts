/**
 * Project list / detail logic shared by /api/projects, /api/projects/[id] and
 * /api/me. RDM -> Postgres one-way cache only.
 */
import type { ResourceKind } from '@prisma/client';
import { prisma } from '@/lib/db';
import { NS, projectGraphUri } from '@/lib/rdf/terms';
import { API_KEY_PERMISSION_TTL_MS } from '@/lib/store/access';
import { RdmError, rdmErrorBody, rdmNodeHtmlUrl } from '@/lib/rdm/client';
import type { OSFNode } from '@/types/osf';

/** `files`: attached files (schema:MediaObject), counted inside byKind.entity but not research records. */
export type ResourceCounts = { total: number; byKind: Partial<Record<ResourceKind, number>>; files: number };

/**
 * Live (non-deleted) resource counts per project, in one SQL statement.
 *
 * On Cloudflare Workers every query costs CPU in Prisma and the driver whatever
 * its size (10 ms per request on the free plan), so the list and detail routes
 * keep to one statement each (see docs/design/architecture.md §8.6).
 */
export async function resourceCounts(projectIds: string[]): Promise<Record<string, ResourceCounts>> {
  const out = emptyCounts(projectIds);
  if (projectIds.length === 0) return out;
  const rows = await prisma.$queryRaw<CountRow[]>`
    SELECT project_id, kind::text AS kind, COUNT(*)::int AS n,
           COUNT(*) FILTER (WHERE ${MEDIA_OBJECT} = ANY (types))::int AS files
    FROM resources
    WHERE project_id = ANY (${projectIds}) AND deleted_at IS NULL
    GROUP BY 1, 2`;
  return addCounts(out, rows);
}

const MEDIA_OBJECT = `${NS.schema}MediaObject`;

type CountRow = { project_id: string; kind: string; n: number; files: number };

function emptyCounts(projectIds: string[]): Record<string, ResourceCounts> {
  const out: Record<string, ResourceCounts> = {};
  for (const id of projectIds) out[id] = { total: 0, byKind: {}, files: 0 };
  return out;
}

function addCounts(out: Record<string, ResourceCounts>, rows: CountRow[]) {
  for (const r of rows) {
    const c = (out[r.project_id] ??= { total: 0, byKind: {}, files: 0 });
    c.byKind[r.kind as ResourceKind] = r.n;
    c.total += r.n;
    c.files += r.files;
  }
  return out;
}

export type MembershipInfo = {
  permissions: string[];
  verifiedAt: string;
  /** Whether an API key of this user may write right now. */
  apiKeyCanWrite: boolean;
  /** When API-key write access lapses unless a browser session re-verifies. */
  apiKeyWriteExpiresAt: string | null;
};

export function membershipInfo(m: { permissions: string[]; verifiedAt: Date }, now = Date.now()): MembershipInfo {
  const expires = m.verifiedAt.getTime() + API_KEY_PERMISSION_TTL_MS;
  const canWrite = m.permissions.includes('write');
  return {
    permissions: m.permissions,
    verifiedAt: m.verifiedAt.toISOString(),
    apiKeyCanWrite: canWrite && now <= expires,
    apiKeyWriteExpiresAt: canWrite ? new Date(expires).toISOString() : null,
  };
}

/**
 * Upsert title + this user's permissions for a page of RDM nodes and return the
 * resource counts of those projects, all in one SQL statement (the earlier
 * version sent two Prisma upserts per node plus two groupBy and used CPU 50–66 ms
 * per request on Workers, 2026-12-10). If the write fails the counts are still
 * returned, as before.
 */
export async function cacheNodesWithCounts(
  nodes: OSFNode[],
  userId: string,
  now = new Date()
): Promise<Record<string, ResourceCounts>> {
  const ids = nodes.map((n) => n.id);
  const out = emptyCounts(ids);
  if (nodes.length === 0) return out;
  const input = JSON.stringify(
    nodes.map((n) => ({
      id: n.id,
      graph: projectGraphUri(n.id),
      title: n.attributes?.title ?? null,
      perms: n.attributes?.current_user_permissions ?? [],
    }))
  );
  let rows: CountRow[];
  try {
    rows = await prisma.$queryRaw<CountRow[]>`
      WITH input AS (
        SELECT * FROM jsonb_to_recordset(${input}::jsonb) AS t(id text, graph text, title text, perms jsonb)
      ), p AS (
        INSERT INTO projects (id, graph_uri, title, rdm_synced_at, updated_at)
        SELECT id, graph, title, ${now}, ${now} FROM input
        ON CONFLICT (id) DO UPDATE
          SET title = COALESCE(EXCLUDED.title, projects.title), rdm_synced_at = EXCLUDED.rdm_synced_at, updated_at = EXCLUDED.updated_at
        RETURNING id
      ), m AS (
        INSERT INTO project_members (project_id, user_id, permissions, verified_at)
        SELECT p.id, ${userId}, ARRAY(SELECT jsonb_array_elements_text(i.perms)), ${now}
        FROM p JOIN input i ON i.id = p.id
        ON CONFLICT (project_id, user_id) DO UPDATE SET permissions = EXCLUDED.permissions, verified_at = EXCLUDED.verified_at
      )
      SELECT project_id, kind::text AS kind, COUNT(*)::int AS n,
             COUNT(*) FILTER (WHERE ${MEDIA_OBJECT} = ANY (types))::int AS files
      FROM resources
      WHERE project_id = ANY (${ids}) AND deleted_at IS NULL
      GROUP BY 1, 2`;
  } catch (err) {
    console.error('Failed to cache RDM project list:', err);
    return resourceCounts(ids);
  }
  return addCounts(out, rows);
}

/**
 * Minimal OSFNode built from the cache, so UIs written against the RDM shape
 * keep rendering when RDM is down. Fields RDM alone knows are null/empty.
 */
export function nodeFromCache(p: { id: string; title: string | null }, permissions: string[] = []): OSFNode {
  return {
    id: p.id,
    type: 'nodes',
    attributes: {
      title: p.title ?? p.id,
      description: undefined,
      category: undefined,
      date_created: null as unknown as string,
      date_modified: null as unknown as string,
      public: null as unknown as boolean,
      tags: [],
      current_user_can_comment: false,
      current_user_permissions: permissions,
    },
    links: { self: projectGraphUri(p.id), html: rdmNodeHtmlUrl(p.id) },
  };
}

export type CachedMember = {
  projectId: string;
  permissions: string[];
  verifiedAt: Date;
  project: { id: string; title: string | null; rdmSyncedAt: Date | null };
};

/**
 * Cached projects the user is a member of, newest-verified first, with their
 * resource counts: one SQL statement (see resourceCounts).
 */
export async function listCachedProjectsWithCounts(
  userId: string,
  { page, perPage }: { page: number; perPage: number }
): Promise<{ total: number; members: CachedMember[]; counts: Record<string, ResourceCounts> }> {
  type Item = { project_id: string; permissions: string[]; verified_at: string; title: string | null; rdm_synced_at: string | null };
  const [row] = await prisma.$queryRaw<[{ total: number; items: Item[] | null; counts: CountRow[] | null }]>`
    WITH mine AS (
      SELECT project_id, permissions, verified_at FROM project_members
      WHERE user_id = ${userId} AND cardinality(permissions) > 0
    ), page AS (
      SELECT m.project_id, m.permissions, m.verified_at, p.title, p.rdm_synced_at
      FROM mine m JOIN projects p ON p.id = m.project_id
      ORDER BY m.verified_at DESC, m.project_id ASC
      LIMIT ${perPage} OFFSET ${(page - 1) * perPage}
    ), counts AS (
      SELECT project_id, kind::text AS kind, COUNT(*)::int AS n,
             COUNT(*) FILTER (WHERE ${MEDIA_OBJECT} = ANY (types))::int AS files
      FROM resources
      WHERE project_id IN (SELECT project_id FROM page) AND deleted_at IS NULL
      GROUP BY 1, 2
    )
    SELECT (SELECT COUNT(*)::int FROM mine) AS total,
           (SELECT jsonb_agg(page ORDER BY verified_at DESC, project_id ASC) FROM page) AS items,
           (SELECT jsonb_agg(counts) FROM counts) AS counts`;
  const members = (row.items ?? []).map((i) => ({
    projectId: i.project_id,
    permissions: i.permissions,
    verifiedAt: new Date(i.verified_at),
    project: { id: i.project_id, title: i.title, rdmSyncedAt: i.rdm_synced_at ? new Date(i.rdm_synced_at) : null },
  }));
  return { total: row.total, members, counts: addCounts(emptyCounts(members.map((m) => m.projectId)), row.counts ?? []) };
}

export function parsePaging(url: URL, defaultPerPage = 10) {
  const int = (v: string | null, d: number) => {
    const n = Number.parseInt(v ?? '', 10);
    return Number.isFinite(n) && n > 0 ? n : d;
  };
  return { page: int(url.searchParams.get('page'), 1), perPage: Math.min(100, int(url.searchParams.get('per_page'), defaultPerPage)) };
}

/** JSON error response for anything thrown while talking to RDM. */
export function rdmRouteError(err: unknown, context: string) {
  if (err instanceof RdmError) return Response.json(rdmErrorBody(err), { status: err.status });
  console.error(`${context}:`, err);
  return Response.json({ error: `${context}に失敗しました`, code: 'internal_error' }, { status: 500 });
}

/** HistAct pagination links for the current URL. */
export function pageLinks(url: URL, page: number, perPage: number, hasNext: boolean) {
  const link = (p: number) => {
    const u = new URL(url.pathname, url.origin);
    u.searchParams.set('page', String(p));
    u.searchParams.set('per_page', String(perPage));
    return u.toString();
  };
  return { next: hasNext ? link(page + 1) : null, prev: page > 1 ? link(page - 1) : null };
}
