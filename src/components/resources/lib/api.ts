'use client';

import { useEffect, useMemo, useState } from 'react';
import { localName } from '@/lib/rdf/terms';
import type { FieldValues } from '@/lib/store/form-values';
import { networkErrorMessage, statusErrorMessage } from '@/lib/ui/errors';
import type { Profile } from '@/types/activity';
import type { ApiErrorBody, ApiResource, ApiRevision, EditableKind } from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: ApiErrorBody
  ) {
    super(body.error || `HTTP ${status}`);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json', ...init.headers } : init?.headers,
    });
  } catch {
    throw new ApiError(0, { error: networkErrorMessage() });
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, { ...body, error: statusErrorMessage(res.status, body?.error) });
  }
  return body as T;
}

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/resources`;

export const resourcesApi = {
  list: (projectId: string, kind?: string) =>
    request<{ data: ApiResource[]; count: number }>(`${base(projectId)}${kind ? `?kind=${kind}` : ''}`),
  get: (projectId: string, id: string) =>
    request<{ resource: ApiResource }>(`${base(projectId)}/${encodeURIComponent(id)}`),
  create: (projectId: string, body: { kind: EditableKind; types: string[]; values: FieldValues }) =>
    request<{ resource: ApiResource }>(base(projectId), { method: 'POST', body: JSON.stringify(body) }),
  update: (projectId: string, id: string, body: { version: number; types?: string[]; values: FieldValues }) =>
    request<{ resource: ApiResource }>(`${base(projectId)}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  remove: (projectId: string, id: string, version: number) =>
    request<void>(`${base(projectId)}/${encodeURIComponent(id)}?version=${version}`, { method: 'DELETE' }),
  /**
   * Undelete and/or roll back to `toVersion`; `version` = current version last seen (409 when it changed);
   * `keep` = predicates whose current values stay (attachments).
   */
  restore: (projectId: string, id: string, body: { toVersion?: number; version?: number; keep?: string[] }) =>
    request<{ resource: ApiResource }>(`${base(projectId)}/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  revisions: (projectId: string, id: string) =>
    request<{ data: ApiRevision[] }>(`${base(projectId)}/${encodeURIComponent(id)}/revisions`),
};

/**
 * Active SHACL profile for a class, or null when the project has none (or it cannot be read).
 * Same rule the resources API uses for validation.
 */
export async function fetchProfile(projectId: string, classIri: string): Promise<Profile | null> {
  const url = `/api/projects/${encodeURIComponent(projectId)}/profiles/for-class?class=${encodeURIComponent(classIri)}`;
  try {
    const data = await request<{ profile: Profile | null }>(url);
    return data.profile ?? null;
  } catch (err) {
    console.warn('profile fetch failed', err);
    return null;
  }
}

/** Resolve a route param: a resource id, or (for links built from URIs) a local name / ?uri=. */
export async function loadResource(projectId: string, idOrLocalName: string): Promise<ApiResource> {
  const decoded = decodeURIComponent(idOrLocalName);
  if (/^[0-9a-f-]{36}$/i.test(decoded)) return (await resourcesApi.get(projectId, decoded)).resource;
  const uriParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('uri') : null;
  const all = (await resourcesApi.list(projectId)).data;
  const match =
    all.find((r) => uriParam && r.uri === uriParam) ??
    all.find((r) => r.uri === decoded || localName(r.uri) === decoded);
  if (!match) throw new ApiError(404, { error: 'リソースが見つかりません' });
  return match;
}

// ---------------------------------------------------------------------------
// Project-wide resource index (labels of linked resources, IRI picker)
// ---------------------------------------------------------------------------

const indexCache = new Map<string, Promise<ApiResource[]>>();

export function invalidateProjectResources(projectId: string) {
  indexCache.delete(projectId);
}

function loadIndex(projectId: string): Promise<ApiResource[]> {
  let p = indexCache.get(projectId);
  if (!p) {
    p = resourcesApi.list(projectId).then((r) => r.data);
    p.catch(() => indexCache.delete(projectId));
    indexCache.set(projectId, p);
  }
  return p;
}

export type ResourceIndex = { all: ApiResource[]; byUri: Map<string, ApiResource>; loading: boolean };

export function useProjectResources(projectId: string): ResourceIndex {
  const [state, setState] = useState<{ id: string; all: ApiResource[] } | null>(null);
  useEffect(() => {
    let alive = true;
    loadIndex(projectId)
      .then((all) => alive && setState({ id: projectId, all }))
      .catch(() => alive && setState({ id: projectId, all: [] }));
    return () => {
      alive = false;
    };
  }, [projectId]);
  const current = state?.id === projectId ? state : null;
  return useMemo(() => {
    const all = current?.all ?? [];
    return { all, byUri: new Map(all.map((r) => [r.uri, r])), loading: !current };
  }, [current]);
}

// ---------------------------------------------------------------------------
// Class choices for the create form
// ---------------------------------------------------------------------------

export type ClassOption = { uri: string; label: string; description?: string; depth: number };

/**
 * Classes offered for a kind, in class-tree order (GET /api/projects/{id}/classes):
 * built-in PROV / HisRePO classes, classes declared in the project's schema and
 * classes already used by its resources.
 */
export async function loadClassOptions(projectId: string, kind: EditableKind): Promise<ClassOption[]> {
  const res = await request<{ classes: Array<{ uri: string; label: string | null; comment: string | null; depth: number }> }>(
    `/api/projects/${encodeURIComponent(projectId)}/classes?kind=${kind}`
  );
  const seen = new Set<string>();
  return res.classes
    .filter((c) => !seen.has(c.uri) && seen.add(c.uri))
    .map((c) => ({ uri: c.uri, label: c.label?.trim() || localName(c.uri), description: c.comment ?? undefined, depth: c.depth }));
}

// ---------------------------------------------------------------------------
// Class tree with parents (forms: link-field filtering, kind chooser)
// ---------------------------------------------------------------------------

export type ClassTreeNode = ClassOption & { parents: string[]; superClasses: string[]; kind: EditableKind };

const classTreeCache = new Map<string, Promise<ClassTreeNode[]>>();

/** Classes of all three kinds with their parents (GET /api/projects/{id}/classes, cached per page load). */
export function loadClassTree(projectId: string): Promise<ClassTreeNode[]> {
  let p = classTreeCache.get(projectId);
  if (!p) {
    const kinds: EditableKind[] = ['activity', 'entity', 'agent'];
    p = Promise.all(
      kinds.map((kind) =>
        request<{ classes: Array<{ uri: string; label: string | null; comment: string | null; depth: number; parents?: string[]; superClasses?: string[] }> }>(
          `/api/projects/${encodeURIComponent(projectId)}/classes?kind=${kind}`
        ).then((res) =>
          res.classes.map((c) => ({
            uri: c.uri,
            label: c.label?.trim() || localName(c.uri),
            description: c.comment ?? undefined,
            depth: c.depth,
            parents: c.parents ?? [],
            superClasses: c.superClasses ?? [],
            kind,
          }))
        )
      )
    ).then((lists) => lists.flat());
    p.catch(() => classTreeCache.delete(projectId));
    classTreeCache.set(projectId, p);
  }
  return p;
}
