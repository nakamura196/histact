/**
 * Postgres-backed store for project graph content. This is the source of
 * truth; RDF is produced from it by exportProjectTurtle().
 */
import { Prisma, type Resource, type ResourceKind } from '@prisma/client';
import { prisma } from '@/lib/db';
import { NS, projectGraphUri, termKey, type Props, type RdfTerm } from '@/lib/rdf/terms';
import { serializeTurtle, type ParsedSubject } from '@/lib/rdf/serialize';
import { classify, derivedColumns, subclassClosure } from '@/lib/store/classify';

export type ResourceRow = Omit<Resource, 'props'> & { props: Props };

const asRow = (r: Resource): ResourceRow => ({ ...r, props: (r.props ?? {}) as Props });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function ensureProject(projectId: string) {
  return prisma.project.upsert({
    where: { id: projectId },
    create: { id: projectId, graphUri: projectGraphUri(projectId) },
    update: {},
  });
}

async function projectClosure(projectId: string, extra: ParsedSubject[] = []) {
  const schema = await prisma.resource.findMany({
    where: { projectId, kind: 'schema', deletedAt: null },
    select: { uri: true, props: true },
  });
  return subclassClosure([...schema.map((s) => ({ uri: s.uri, props: s.props as Props })), ...extra]);
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function listResources(
  projectId: string,
  filter: { kind?: ResourceKind; type?: string; types?: string[] } = {}
): Promise<ResourceRow[]> {
  const where: Prisma.ResourceWhereInput = { projectId, deletedAt: null };
  if (filter.kind) where.kind = filter.kind;
  if (filter.type) where.types = { has: filter.type };
  if (filter.types) where.types = { hasSome: filter.types };
  const rows = await prisma.resource.findMany({ where, orderBy: [{ createdAt: 'desc' }, { uri: 'asc' }] });
  return rows.map(asRow);
}

export async function countByTypes(projectId: string, typeUris: string[]): Promise<Record<string, number>> {
  const rows = await prisma.$queryRaw<Array<{ t: string; n: bigint }>>`
    SELECT t, COUNT(*)::bigint AS n
    FROM resources, unnest(types) AS t
    WHERE project_id = ${projectId} AND deleted_at IS NULL AND t = ANY(${typeUris})
    GROUP BY t`;
  const counts: Record<string, number> = Object.fromEntries(typeUris.map((t) => [t, 0]));
  for (const r of rows) counts[r.t] = Number(r.n);
  return counts;
}

export async function getResourceById(projectId: string, id: string): Promise<ResourceRow | null> {
  if (!UUID_RE.test(id)) return null;
  const r = await prisma.resource.findFirst({ where: { id, projectId, deletedAt: null } });
  return r ? asRow(r) : null;
}

export async function getResourceByUri(projectId: string, uri: string): Promise<ResourceRow | null> {
  const r = await prisma.resource.findFirst({ where: { projectId, uri, deletedAt: null } });
  return r ? asRow(r) : null;
}

export async function getResourcesByUris(projectId: string, uris: string[]): Promise<Map<string, ResourceRow>> {
  if (uris.length === 0) return new Map();
  const rows = await prisma.resource.findMany({ where: { projectId, uri: { in: uris }, deletedAt: null } });
  return new Map(rows.map((r) => [r.uri, asRow(r)]));
}

/** Resources that have `uri` as the object of any triple. */
export async function listReferencing(projectId: string, uri: string): Promise<ResourceRow[]> {
  const rows = await prisma.$queryRaw<Resource[]>`
    SELECT id, project_id AS "projectId", uri, kind, types, props, label,
           started_at AS "startedAt", ended_at AS "endedAt", version,
           created_by AS "createdBy", updated_by AS "updatedBy",
           created_at AS "createdAt", updated_at AS "updatedAt", deleted_at AS "deletedAt"
    FROM resources
    WHERE project_id = ${projectId} AND deleted_at IS NULL
      AND props @? ('$.*[*] ? (@.value == ' || to_json(${uri}::text)::text || ')')::jsonpath`;
  return rows.map(asRow);
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export class VersionConflictError extends Error {
  constructor(public current: number) {
    super(`version conflict (current version is ${current})`);
  }
}

export async function createResource(input: {
  projectId: string;
  id?: string;
  uri: string;
  types: string[];
  props: Props;
  userId: string;
}): Promise<ResourceRow> {
  await ensureProject(input.projectId);
  const closure = await projectClosure(input.projectId);
  const r = await prisma.resource.create({
    data: {
      id: input.id,
      projectId: input.projectId,
      uri: input.uri,
      kind: classify(input.types, closure),
      types: input.types,
      props: input.props as Prisma.InputJsonValue,
      ...derivedColumns(input.props),
      createdBy: input.userId,
      updatedBy: input.userId,
    },
  });
  return asRow(r);
}

/** Replace types/props if `expectedVersion` still matches. */
export async function updateResource(input: {
  projectId: string;
  id: string;
  expectedVersion: number;
  types: string[];
  props: Props;
  userId: string;
}): Promise<ResourceRow> {
  const closure = await projectClosure(input.projectId);
  return prisma.$transaction(async (tx) => {
    const before = await tx.resource.findFirst({ where: { id: input.id, projectId: input.projectId, deletedAt: null } });
    if (!before) throw new NotFoundError();
    const { count } = await tx.resource.updateMany({
      where: { id: input.id, version: input.expectedVersion, deletedAt: null },
      data: {
        kind: classify(input.types, closure),
        types: input.types,
        props: input.props as Prisma.InputJsonValue,
        ...derivedColumns(input.props),
        updatedBy: input.userId,
        version: { increment: 1 },
      },
    });
    if (count === 0) throw new VersionConflictError(before.version);
    await tx.resourceRevision.create({
      data: {
        resourceId: before.id,
        version: before.version,
        types: before.types,
        props: before.props as Prisma.InputJsonValue,
        userId: input.userId,
      },
    });
    return asRow(await tx.resource.findUniqueOrThrow({ where: { id: input.id } }));
  });
}

export class NotFoundError extends Error {
  constructor() {
    super('not found');
  }
}

export async function softDeleteResource(input: {
  projectId: string;
  id: string;
  expectedVersion?: number;
  userId: string;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const before = await tx.resource.findFirst({ where: { id: input.id, projectId: input.projectId, deletedAt: null } });
    if (!before) throw new NotFoundError();
    const { count } = await tx.resource.updateMany({
      where: {
        id: input.id,
        deletedAt: null,
        ...(input.expectedVersion !== undefined ? { version: input.expectedVersion } : {}),
      },
      data: { deletedAt: new Date(), updatedBy: input.userId, version: { increment: 1 } },
    });
    if (count === 0) throw new VersionConflictError(before.version);
    await tx.resourceRevision.create({
      data: {
        resourceId: before.id,
        version: before.version,
        types: before.types,
        props: before.props as Prisma.InputJsonValue,
        deleted: true,
        userId: input.userId,
      },
    });
  });
}

/**
 * Undo a delete and/or roll back to a stored revision. `toVersion` picks the
 * snapshot (omit to keep the current content and only undelete). The state
 * being replaced is itself saved as a revision, so a restore can be undone.
 */
export async function restoreResource(input: {
  projectId: string;
  id: string;
  toVersion?: number;
  expectedVersion?: number;
  userId: string;
  /**
   * Predicates whose current values survive a roll-back to `toVersion`
   * (e.g. schema:associatedMedia: files attached after that version stay attached).
   */
  keep?: string[];
}): Promise<ResourceRow> {
  const closure = await projectClosure(input.projectId);
  return prisma.$transaction(async (tx) => {
    const before = await tx.resource.findFirst({ where: { id: input.id, projectId: input.projectId } });
    if (!before) throw new NotFoundError();
    if (input.expectedVersion !== undefined && before.version !== input.expectedVersion) {
      throw new VersionConflictError(before.version);
    }
    let types = before.types;
    let props = before.props as Props;
    if (input.toVersion !== undefined) {
      const snap = await tx.resourceRevision.findFirst({ where: { resourceId: input.id, version: input.toVersion } });
      if (!snap) throw new NotFoundError();
      types = snap.types;
      props = structuredClone(snap.props as Props);
      const current = before.props as Props;
      for (const p of input.keep ?? []) {
        if (current[p]?.length) props[p] = current[p];
        else delete props[p];
      }
    }
    const clash = before.deletedAt
      ? await tx.resource.findFirst({ where: { projectId: input.projectId, uri: before.uri, deletedAt: null, NOT: { id: before.id } } })
      : null;
    if (clash) throw new Error('同じ URI の別のリソースが既にあるため復元できません');
    await tx.resourceRevision.create({
      data: {
        resourceId: before.id,
        version: before.version,
        types: before.types,
        props: before.props as Prisma.InputJsonValue,
        deleted: before.deletedAt !== null,
        userId: input.userId,
      },
    });
    return asRow(
      await tx.resource.update({
        where: { id: before.id },
        data: {
          kind: classify(types, closure),
          types,
          props: props as Prisma.InputJsonValue,
          ...derivedColumns(props),
          deletedAt: null,
          updatedBy: input.userId,
          version: { increment: 1 },
        },
      })
    );
  });
}

export async function listRevisions(projectId: string, id: string) {
  return prisma.resourceRevision.findMany({
    where: { resourceId: id, resource: { projectId } },
    orderBy: { version: 'desc' },
  });
}

function mergeProps(base: Props, add: Props): { props: Props; added: number } {
  const props: Props = structuredClone(base);
  let added = 0;
  for (const [p, values] of Object.entries(add)) {
    const list = (props[p] ??= []);
    const seen = new Set(list.map(termKey));
    for (const v of values) {
      if (!seen.has(termKey(v))) {
        list.push(v);
        seen.add(termKey(v));
        added++;
      }
    }
  }
  return { props, added };
}

/**
 * Subjects whose own-project IRI ends in a UUID that is already the id of a different resource (another project,
 * or another IRI). Resource ids are global, so creating them would fail with a unique-constraint error.
 * Typical cause: Turtle made for one project (or a copy of another project's export) with IRIs rewritten to this
 * one, so the UUIDs still belong to the first project. Returns the clashing IRIs.
 */
export async function findIdClashes(projectId: string, subjects: ParsedSubject[]): Promise<string[]> {
  const prefix = projectGraphUri(projectId);
  const byId = new Map<string, string>();
  for (const s of subjects) {
    const tail = s.uri.split('/').pop() ?? '';
    if (s.uri.startsWith(prefix) && UUID_RE.test(tail)) byId.set(tail.toLowerCase(), s.uri);
  }
  if (!byId.size) return [];
  const rows = await prisma.resource.findMany({ where: { id: { in: [...byId.keys()] } }, select: { id: true, projectId: true, uri: true } });
  return rows.filter((r) => r.projectId !== projectId || r.uri !== byId.get(r.id)).map((r) => byId.get(r.id)!);
}

export type IngestStats = { subjects: number; created: number; updated: number; unchanged: number; reclassified: number };

/**
 * Merge parsed triples into the project (RDF graph-union semantics: a triple
 * that already exists is not duplicated). Idempotent. A soft-deleted resource
 * that appears in the input is restored with only the incoming triples.
 */
export async function ingestSubjects(
  projectId: string,
  subjects: ParsedSubject[],
  userId: string | null,
  opts: {
    dryRun?: boolean;
    /**
     * Subjects that only inform the class hierarchy (rdfs:subClassOf) and are
     * not written: the API receives large imports in batches, and a class
     * declared in another batch must classify this batch's records the same way.
     */
    context?: ParsedSubject[];
  } = {}
): Promise<IngestStats> {
  if (!opts.dryRun) await ensureProject(projectId);
  const existing = new Map(
    (await prisma.resource.findMany({ where: { projectId, uri: { in: subjects.map((s) => s.uri) } } })).map((r) => [
      r.uri,
      asRow(r),
    ])
  );
  const closure = await projectClosure(projectId, [...(opts.context ?? []), ...subjects]);
  const stats: IngestStats = { subjects: subjects.length, created: 0, updated: 0, unchanged: 0, reclassified: 0 };
  const ops: Prisma.PrismaPromise<unknown>[] = [];

  for (const s of subjects) {
    const cur = existing.get(s.uri);
    if (!cur) {
      stats.created++;
      // Keep /activities/<uuid> URLs stable for resources this app minted in
      // this project's own graph (ids are global, so never reuse foreign ones).
      const own = s.uri.startsWith(projectGraphUri(projectId));
      const idFromUri = s.uri.split('/').pop() ?? '';
      ops.push(
        prisma.resource.create({
          data: {
            id: own && UUID_RE.test(idFromUri) ? idFromUri : undefined,
            projectId,
            uri: s.uri,
            kind: classify(s.types, closure),
            types: s.types,
            props: s.props as Prisma.InputJsonValue,
            ...derivedColumns(s.props),
            createdBy: userId,
            updatedBy: userId,
          },
        })
      );
      continue;
    }
    const base: ParsedSubject = cur.deletedAt ? { uri: cur.uri, types: [], props: {} } : cur;
    const types = [...new Set([...base.types, ...s.types])];
    const { props, added } = mergeProps(base.props, s.props);
    if (!cur.deletedAt && added === 0 && types.length === cur.types.length) {
      stats.unchanged++;
      continue;
    }
    stats.updated++;
    ops.push(
      prisma.resource.update({
        where: { id: cur.id },
        data: {
          kind: classify(types, closure),
          types,
          props: props as Prisma.InputJsonValue,
          ...derivedColumns(props),
          deletedAt: null,
          updatedBy: userId,
          version: { increment: 1 },
        },
      })
    );
  }

  // New rdfs:subClassOf statements can turn an "entity" into an "activity".
  // Without any, the closure is the stored one and nothing else can change, so
  // the scan over the whole project (CPU on Workers) is skipped.
  const declaresClasses = [...(opts.context ?? []), ...subjects].some((s) => s.props[`${NS.rdfs}subClassOf`]?.length);
  const others = !declaresClasses ? [] : await prisma.resource.findMany({
    where: { projectId, deletedAt: null, kind: { in: ['activity', 'entity', 'agent'] }, uri: { notIn: subjects.map((s) => s.uri) } },
    select: { id: true, kind: true, types: true },
  });
  for (const r of others) {
    const kind = classify(r.types, closure);
    if (kind !== r.kind) {
      stats.reclassified++;
      ops.push(prisma.resource.update({ where: { id: r.id }, data: { kind } }));
    }
  }

  if (!opts.dryRun && ops.length) await prisma.$transaction(ops);
  return stats;
}

export async function exportProjectTurtle(projectId: string): Promise<{ turtle: string; subjects: number }> {
  const rows = await prisma.resource.findMany({
    where: { projectId, deletedAt: null },
    orderBy: [{ kind: 'asc' }, { uri: 'asc' }],
    select: { uri: true, types: true, props: true },
  });
  const turtle = await serializeTurtle(rows.map((r) => ({ uri: r.uri, types: r.types, props: r.props as Props })));
  return { turtle, subjects: rows.length };
}

export function valuesOf(props: Props, predicate: string): RdfTerm[] {
  return props[predicate] ?? [];
}
