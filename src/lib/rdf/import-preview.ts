/**
 * Read-only diff of parsed RDF against a project, for import previews.
 * Mirrors the merge rules of ingestSubjects() (graph union; a soft-deleted
 * resource that reappears is restored) without writing anything.
 */
import type { ResourceKind } from '@prisma/client';
import { prisma } from '@/lib/db';
import { firstValue, NS, termKey, type Props } from '@/lib/rdf/terms';
import type { ParsedSubject } from '@/lib/rdf/serialize';
import { classify, entityGroup, subclassClosure, type EntityGroup } from '@/lib/store/classify';

export type PreviewSubject = {
  uri: string;
  kind: ResourceKind;
  label: string | null;
  types: string[];
  /** triples that would be added (types + property values) */
  addedTriples: number;
  restored?: boolean;
};

export type KindCounts = { created: number; updated: number; unchanged: number };

export type ImportPreview = {
  byKind: Partial<Record<ResourceKind, KindCounts>>;
  /**
   * Entities split the way researchers count them (classify.ts entityGroup):
   * 史料・成果物 / 場所・所蔵機関 / 添付ファイル. byKind.entity is their sum.
   */
  entityGroups: Partial<Record<EntityGroup, KindCounts>>;
  addedTriples: number;
  created: PreviewSubject[];
  updated: PreviewSubject[];
  truncated: { created: number; updated: number };
};

const CHUNK = 5000;
const label = (props: Props) => firstValue(props, `${NS.rdfs}label`) ?? firstValue(props, `${NS.schema}name`);

export async function previewImport(
  projectId: string,
  subjects: ParsedSubject[],
  sampleSize = 20,
  /** Class declarations sent alongside a batch (see ingestSubjects' `context`). */
  context: ParsedSubject[] = []
): Promise<ImportPreview> {
  const existing = new Map<string, { types: string[]; props: Props; deleted: boolean }>();
  const uris = subjects.map((s) => s.uri);
  for (let i = 0; i < uris.length; i += CHUNK) {
    const rows = await prisma.resource.findMany({
      where: { projectId, uri: { in: uris.slice(i, i + CHUNK) } },
      select: { uri: true, types: true, props: true, deletedAt: true },
    });
    for (const r of rows) existing.set(r.uri, { types: r.types, props: r.props as Props, deleted: r.deletedAt !== null });
  }
  const schema = await prisma.resource.findMany({
    where: { projectId, kind: 'schema', deletedAt: null },
    select: { uri: true, props: true },
  });
  const closure = subclassClosure([...schema.map((s) => ({ uri: s.uri, props: s.props as Props })), ...context, ...subjects]);

  const preview: ImportPreview = {
    byKind: {},
    entityGroups: {},
    addedTriples: 0,
    created: [],
    updated: [],
    truncated: { created: 0, updated: 0 },
  };

  for (const s of subjects) {
    const cur = existing.get(s.uri);
    const base = cur && !cur.deleted ? cur : { types: [], props: {} as Props };
    const types = [...new Set([...base.types, ...s.types])];
    const kind = classify(types, closure);
    let added = types.length - base.types.length;
    for (const [p, values] of Object.entries(s.props)) {
      const seen = new Set((base.props[p] ?? []).map(termKey));
      for (const v of values) {
        const k = termKey(v);
        if (!seen.has(k)) {
          seen.add(k);
          added++;
        }
      }
    }
    const kindCounts = (preview.byKind[kind] ??= { created: 0, updated: 0, unchanged: 0 });
    const groupCounts = kind === 'entity' ? (preview.entityGroups[entityGroup(types)] ??= { created: 0, updated: 0, unchanged: 0 }) : null;
    const bump = (key: keyof KindCounts) => {
      kindCounts[key]++;
      if (groupCounts) groupCounts[key]++;
    };
    const entry: PreviewSubject = { uri: s.uri, kind, label: label(s.props) ?? label(base.props), types, addedTriples: added };
    if (!cur) {
      bump('created');
      preview.addedTriples += added;
      if (preview.created.length < sampleSize) preview.created.push(entry);
      else preview.truncated.created++;
    } else if (cur.deleted || added > 0) {
      bump('updated');
      preview.addedTriples += added;
      if (cur.deleted) entry.restored = true;
      if (preview.updated.length < sampleSize) preview.updated.push(entry);
      else preview.truncated.updated++;
    } else {
      bump('unchanged');
    }
  }
  return preview;
}
