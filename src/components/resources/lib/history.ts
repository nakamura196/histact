import { NS, RDF_TYPE, termKey, type Props, type RdfTerm } from '@/lib/rdf/terms';
import { SYSTEM_PREDICATES } from './labels';
import type { ApiResource, ApiRevision } from './types';

export type Snapshot = { version: number; types: string[]; props: Props };
export type PredicateDiff = { predicate: string; added: RdfTerm[]; removed: RdfTerm[] };

const typeTerms = (types: string[]): RdfTerm[] => types.map((value) => ({ type: 'uri', value }));

/** Changes from `before` to `after` (server-maintained timestamps ignored). */
export function diffSnapshots(before: Snapshot, after: Snapshot): PredicateDiff[] {
  const a: Props = { [RDF_TYPE]: typeTerms(before.types), ...before.props };
  const b: Props = { [RDF_TYPE]: typeTerms(after.types), ...after.props };
  const predicates = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((p) => !SYSTEM_PREDICATES.has(p));
  const out: PredicateDiff[] = [];
  for (const p of predicates) {
    const ka = new Set((a[p] ?? []).map(termKey));
    const kb = new Set((b[p] ?? []).map(termKey));
    const added = (b[p] ?? []).filter((t) => !ka.has(termKey(t)));
    const removed = (a[p] ?? []).filter((t) => !kb.has(termKey(t)));
    if (added.length || removed.length) out.push({ predicate: p, added, removed });
  }
  return out;
}

export type HistoryEntry = {
  snapshot: Snapshot;
  current: boolean;
  /** Who produced this version and when (creator unknown for v1 of a deleted or imported record). */
  madeBy: string | null;
  madeAt: string | null;
  /** Changes from the previous version; null for the first known version. */
  diff: PredicateDiff[] | null;
  /** How this version came about. */
  action: 'created' | 'updated' | 'deleted' | 'restored';
};

/** `deleted.version` = the resource's current (deleted) version, for the restore API's conflict check. */
export type History = { entries: HistoryEntry[]; deleted: { by: string | null; at: string; version: number } | null };

const CREATED = `${NS.dcterms}created`;

/**
 * Newest first. A revision row with version N holds the content of version N
 * and was written when `userId` replaced it at `createdAt` — i.e. it records
 * who made version N+1. Its `deleted` flag is set both when a delete replaced
 * version N and when a restore replaced a deleted version N, so deleted states
 * are found by walking the versions in order.
 *
 * While the record is deleted, its deleted version (not stored as a revision)
 * is added as an entry, so the list reads the same before and after a restore.
 * The date of version 1 comes from the stored dcterms:created value (or `origin`)
 * only, so it does not change when the record is deleted or restored.
 */
export function buildHistory(
  current: ApiResource | null,
  revisions: ApiRevision[],
  /** Creation of the record when the API reports it (also for deleted records). */
  origin?: { createdAt?: string | null; createdBy?: string | null } | null
): History {
  const asc = [...revisions].sort((x, y) => x.version - y.version);
  const snapshots: Snapshot[] = asc.map((r) => ({ version: r.version, types: r.types, props: r.props }));
  if (current) snapshots.push({ version: current.version, types: current.types, props: current.props });
  const lastRev = asc[asc.length - 1];
  const deleted = !current && lastRev?.deleted ? { by: lastRev.userId, at: lastRev.createdAt, version: lastRev.version + 1 } : null;
  // The deleted state keeps the content it replaced.
  if (deleted) snapshots.push({ version: deleted.version, types: lastRev.types, props: lastRev.props });
  const revByVersion = new Map(asc.map((r) => [r.version, r]));

  const deletedState = new Set<number>();
  const entries = snapshots.map((snapshot, i): HistoryEntry => {
    const prevRev = revByVersion.get(snapshot.version - 1);
    const isFirst = i === 0;
    let action: HistoryEntry['action'] = 'updated';
    if (isFirst) action = 'created';
    else if (prevRev?.deleted) {
      if (deletedState.has(snapshot.version - 1)) action = 'restored';
      else {
        action = 'deleted';
        deletedState.add(snapshot.version);
      }
    }
    const createdValue = snapshot.props[CREATED]?.[0]?.value;
    return {
      snapshot,
      action,
      current: !!current && snapshot.version === current.version,
      madeBy: prevRev ? prevRev.userId : isFirst ? (origin?.createdBy ?? null) : null,
      // Not current.createdAt: it is unknown while the record is deleted, and v1 must read the same in both states.
      madeAt: prevRev ? prevRev.createdAt : isFirst ? (createdValue ?? origin?.createdAt ?? null) : null,
      diff: isFirst ? null : diffSnapshots(snapshots[i - 1], snapshot),
    };
  });
  return { entries: entries.reverse(), deleted };
}
