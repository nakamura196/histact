/**
 * 削除した記録 (deleted research records) and 最近の操作 (recent actions).
 *
 * Revisions are snapshots of the state a change replaced (resources.ts):
 *   update  -> snapshot of the live state,    deleted = false
 *   delete  -> snapshot of the live state,    deleted = true
 *   restore -> snapshot of the deleted state, deleted = true  (!)
 * so a `deleted` snapshot alone cannot tell a delete from a restore. Walking a
 * resource's revisions in version order can: a `deleted` snapshot taken while
 * the resource was live is a delete; one taken while it was deleted is a restore.
 */
import type { ResourceKind } from '@prisma/client';
import { prisma } from '@/lib/db';
import { NS, firstValue, localName, type Props } from '@/lib/rdf/terms';

/** Kinds researchers record. Profiles, vocabulary and blank-node rows are settings, not records. */
export const RECORD_KINDS: ResourceKind[] = ['activity', 'entity', 'agent'];

export type RecordRef = {
  id: string;
  uri: string;
  kind: ResourceKind;
  types: string[];
  displayLabel: string;
};

function labelOf(r: { uri: string; label: string | null; props: unknown }): string {
  const props = (r.props ?? {}) as Props;
  return r.label?.trim() || firstValue(props, `${NS.schema}name`) || localName(r.uri);
}

// ---------------------------------------------------------------------------
// 削除した記録
// ---------------------------------------------------------------------------

export type DeletedRecord = RecordRef & {
  version: number;
  deletedAt: string;
  /** User id of whoever deleted it (null for imports / unknown). */
  deletedBy: string | null;
  /** The live version that was deleted (restore brings this content back). */
  deletedVersion: number | null;
  /** A live resource now uses the same IRI, so restoring would fail. */
  uriTaken: boolean;
};

export async function listDeletedRecords(
  projectId: string,
  opts: { limit?: number; offset?: number; kind?: ResourceKind; all?: boolean } = {}
): Promise<{ data: DeletedRecord[]; count: number }> {
  const where = {
    projectId,
    deletedAt: { not: null },
    uri: { not: { startsWith: '_:' } },
    ...(opts.kind ? { kind: opts.kind } : opts.all ? {} : { kind: { in: RECORD_KINDS } }),
  };
  const [rows, count] = await Promise.all([
    prisma.resource.findMany({
      where,
      orderBy: [{ deletedAt: 'desc' }, { uri: 'asc' }],
      take: opts.limit ?? 50,
      skip: opts.offset ?? 0,
      select: {
        id: true, uri: true, kind: true, types: true, label: true, props: true, version: true, deletedAt: true, updatedBy: true,
        revisions: { where: { deleted: true }, orderBy: { version: 'desc' }, take: 1, select: { version: true, userId: true } },
      },
    }),
    prisma.resource.count({ where }),
  ]);
  const taken = new Set(
    (
      await prisma.resource.findMany({
        where: { projectId, deletedAt: null, uri: { in: rows.map((r) => r.uri) } },
        select: { uri: true },
      })
    ).map((r) => r.uri)
  );
  return {
    count,
    data: rows.map((r) => ({
      id: r.id,
      uri: r.uri,
      kind: r.kind,
      types: r.types,
      displayLabel: labelOf(r),
      version: r.version,
      deletedAt: r.deletedAt!.toISOString(),
      deletedBy: r.revisions[0]?.userId ?? r.updatedBy,
      deletedVersion: r.revisions[0]?.version ?? null,
      uriTaken: taken.has(r.uri),
    })),
  };
}

// ---------------------------------------------------------------------------
// 最近の操作
// ---------------------------------------------------------------------------

export type RecentActionKind = 'created' | 'updated' | 'deleted' | 'restored';

export type RecentAction = RecordRef & {
  action: RecentActionKind;
  at: string;
  userId: string | null;
  /** Version the resource had after this action (created = 1). */
  version: number;
  /** Current state of the resource. */
  currentVersion: number;
  deletedNow: boolean;
  /** This is the delete that put the resource in its current deleted state (show 「元に戻す」). */
  canRestore: boolean;
};

/** Classify each revision of one resource (ascending by version) as update / delete / restore. */
export function classifyRevisions(revisions: Array<{ version: number; deleted: boolean }>): Map<number, Exclude<RecentActionKind, 'created'>> {
  const out = new Map<number, Exclude<RecentActionKind, 'created'>>();
  let deleted = false;
  for (const r of [...revisions].sort((a, b) => a.version - b.version)) {
    if (!r.deleted) out.set(r.version, 'updated');
    else if (deleted) {
      out.set(r.version, 'restored');
      deleted = false;
    } else {
      out.set(r.version, 'deleted');
      deleted = true;
    }
  }
  return out;
}

export async function recentActions(projectId: string, opts: { limit?: number; all?: boolean } = {}): Promise<RecentAction[]> {
  const limit = opts.limit ?? 10;
  const kindFilter = opts.all ? {} : { kind: { in: RECORD_KINDS } };
  const resourceSelect = { id: true, uri: true, kind: true, types: true, label: true, props: true, version: true, deletedAt: true } as const;

  const [created, revisions] = await Promise.all([
    prisma.resource.findMany({
      where: { projectId, uri: { not: { startsWith: '_:' } }, ...kindFilter },
      orderBy: [{ createdAt: 'desc' }, { uri: 'asc' }],
      take: limit,
      select: { ...resourceSelect, createdAt: true, createdBy: true },
    }),
    prisma.resourceRevision.findMany({
      where: { resource: { projectId, uri: { not: { startsWith: '_:' } }, ...kindFilter } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: { resourceId: true, version: true, userId: true, createdAt: true, resource: { select: resourceSelect } },
    }),
  ]);

  const ids = [...new Set(revisions.map((r) => r.resourceId))];
  const chains = ids.length
    ? await prisma.resourceRevision.findMany({ where: { resourceId: { in: ids } }, select: { resourceId: true, version: true, deleted: true } })
    : [];
  const byResource = new Map<string, Array<{ version: number; deleted: boolean }>>();
  for (const c of chains) byResource.set(c.resourceId, [...(byResource.get(c.resourceId) ?? []), c]);
  const classified = new Map(ids.map((id) => [id, classifyRevisions(byResource.get(id) ?? [])]));
  /** The delete that left a resource deleted: its last revision, when that one is a delete. */
  const lastDelete = new Map(
    ids.map((id) => {
      const chain = [...(byResource.get(id) ?? [])].sort((a, b) => b.version - a.version);
      const last = chain[0];
      return [id, last && classified.get(id)?.get(last.version) === 'deleted' ? last.version : null];
    })
  );

  type Res = (typeof created)[number] | (typeof revisions)[number]['resource'];
  const ref = (r: Res): RecordRef & { currentVersion: number; deletedNow: boolean } => ({
    id: r.id,
    uri: r.uri,
    kind: r.kind,
    types: r.types,
    displayLabel: labelOf(r),
    currentVersion: r.version,
    deletedNow: r.deletedAt !== null,
  });

  const actions: RecentAction[] = [
    ...created.map((r) => ({
      ...ref(r),
      action: 'created' as const,
      at: r.createdAt.toISOString(),
      userId: r.createdBy,
      version: 1,
      canRestore: false,
    })),
    ...revisions.map((v) => {
      const action = classified.get(v.resourceId)?.get(v.version) ?? 'updated';
      return {
        ...ref(v.resource),
        action,
        at: v.createdAt.toISOString(),
        userId: v.userId,
        version: v.version + 1,
        canRestore: action === 'deleted' && v.resource.deletedAt !== null && lastDelete.get(v.resourceId) === v.version,
      };
    }),
  ];
  return actions.sort((a, b) => b.at.localeCompare(a.at) || b.version - a.version).slice(0, limit);
}
