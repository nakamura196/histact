'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from 'use-intl';
import type { Locale } from '@/lib/ui/glossary';
import { invalidateProjectResources, loadClassTree, useProjectResources, type ClassTreeNode, type ResourceIndex } from '../lib/api';
import type { ApiResource } from '../lib/types';

export function useFormLocale(): Locale {
  return useLocale() === 'en' ? 'en' : 'ja';
}

/** Class tree of all kinds (empty while loading or when it cannot be read). */
export function useClassTree(projectId: string): ClassTreeNode[] {
  const [state, setState] = useState<{ id: string; tree: ClassTreeNode[] } | null>(null);
  useEffect(() => {
    let alive = true;
    loadClassTree(projectId)
      .then((tree) => alive && setState({ id: projectId, tree }))
      .catch(() => alive && setState({ id: projectId, tree: [] }));
    return () => {
      alive = false;
    };
  }, [projectId]);
  return useMemo(() => (state?.id === projectId ? state.tree : []), [state, projectId]);
}

export type FormResources = { index: ResourceIndex; add: (resource: ApiResource) => void };

/** Project resources for link fields, plus records registered from this form. */
export function useFormResources(projectId: string): FormResources {
  const base = useProjectResources(projectId);
  const [added, setAdded] = useState<ApiResource[]>([]);
  const index = useMemo<ResourceIndex>(() => {
    const extra = added.filter((r) => !base.byUri.has(r.uri));
    if (!extra.length) return base;
    const all = [...base.all, ...extra];
    return { all, byUri: new Map(all.map((r) => [r.uri, r])), loading: base.loading };
  }, [base, added]);
  const add = useCallback(
    (resource: ApiResource) => {
      invalidateProjectResources(projectId);
      setAdded((prev) => [...prev, resource]);
    },
    [projectId]
  );
  return { index, add };
}
