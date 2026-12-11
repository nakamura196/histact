'use client';

/**
 * Display names for user ids, for 「史料 花子 さんが」.
 *
 *   const userName = useUserNames([detail.createdBy, detail.updatedBy], projectId);
 *   userName(detail.updatedBy)  // '史料 花子' | null (unknown / still loading)
 *
 * Answers are cached per browser tab. Use `userLabel` for what to put on screen.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';

const cache = new Map<string, string | null>();
const inflight = new Map<string, Promise<void>>();

async function fetchNames(ids: string[], projectId?: string): Promise<void> {
  const q = new URLSearchParams({ ids: ids.join(',') });
  if (projectId) q.set('project', projectId);
  try {
    const res = await fetch(`/api/users/names?${q}`);
    if (!res.ok) return; // not signed in etc.: leave uncached so a later call can retry
    const body = (await res.json()) as { names?: Record<string, string> };
    for (const id of ids) cache.set(id, body.names?.[id] ?? null);
  } catch {
    /* network: names are optional */
  }
}

function load(ids: string[], projectId?: string): Promise<void> {
  const missing = ids.filter((id) => !cache.has(id) && !inflight.has(id));
  const waits = ids.map((id) => inflight.get(id)).filter((p): p is Promise<void> => !!p);
  if (missing.length) {
    const p = fetchNames(missing, projectId).finally(() => missing.forEach((id) => inflight.delete(id)));
    missing.forEach((id) => inflight.set(id, p));
    waits.push(p);
  }
  return Promise.all(waits).then(() => undefined);
}

export function useUserNames(ids: Array<string | null | undefined>, projectId?: string) {
  const wanted = useMemo(() => [...new Set(ids.filter((x): x is string => !!x))].sort(), [ids]);
  const key = wanted.join(',');
  const [names, setNames] = useState<Record<string, string | null>>({});

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const list = key.split(',');
    load(list, projectId).then(() => {
      if (alive) setNames((prev) => ({ ...prev, ...Object.fromEntries(list.map((id) => [id, cache.get(id) ?? null])) }));
    });
    return () => {
      alive = false;
    };
  }, [key, projectId]);

  return useCallback((id: string | null | undefined): string | null => (id ? (names[id] ?? cache.get(id) ?? null) : null), [names]);
}

/**
 * What to show for a user: the name; else the id only in 詳しい表示; else `unknown`
 * (「不明な利用者」). Returns null when there is no user at all.
 */
export function userLabel(id: string | null | undefined, name: string | null, advanced: boolean, unknown: string): string | null {
  if (!id) return null;
  if (name) return name;
  return advanced ? id : unknown;
}
