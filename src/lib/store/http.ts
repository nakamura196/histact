import { localName } from '@/lib/rdf/terms';
import type { ResourceRow } from '@/lib/store/resources';

/** JSON shape returned by /api/projects/[id]/resources*. */
export function serializeResource(r: ResourceRow) {
  return {
    id: r.id,
    uri: r.uri,
    kind: r.kind,
    types: r.types,
    typeLabels: r.types.map(localName),
    label: r.label,
    startedAt: r.startedAt,
    endedAt: r.endedAt,
    props: r.props,
    version: r.version,
    createdBy: r.createdBy,
    updatedBy: r.updatedBy,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export type SerializedResource = ReturnType<typeof serializeResource>;

export function jsonError(status: number, error: string, extra: Record<string, unknown> = {}) {
  return Response.json({ error, ...extra }, { status });
}
