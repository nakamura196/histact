'use client';

import { ASSOCIATED_MEDIA, associatedMediaUris, normalizeRdmFileId, type Attachment } from '@/lib/attachments/model';
import type { OSFFile, OSFStorage } from '@/types/osf';
import { networkErrorMessage, statusErrorMessage } from '@/lib/ui/errors';
import { ApiError, invalidateProjectResources, resourcesApi } from '../lib/api';
import type { ApiResource } from '../lib/types';

/** An API failure with the `code` the server sent (see auth-helper.ts / rdm/client.ts). */
export class AttachError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
    readonly upstreamStatus?: number
  ) {
    super(message);
  }
}

const p = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}`;

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new AttachError(0, 'network', networkErrorMessage());
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AttachError(res.status, body?.code ?? null, statusErrorMessage(res.status, body?.error), body?.upstreamStatus);
  }
  return body as T;
}

export function listAttachments(projectId: string, resourceId: string) {
  return call<{ data: Attachment[] }>(`${p(projectId)}/attachments?resourceId=${encodeURIComponent(resourceId)}`).then((r) => r.data);
}

export function listStorages(projectId: string) {
  return call<{ data: OSFStorage[] }>(`${p(projectId)}/storage`).then((r) => r.data);
}

export function listFolder(projectId: string, provider: string, folderId?: string | null) {
  const q = folderId ? `?fid=${encodeURIComponent(folderId)}` : '';
  return call<{ data: OSFFile[] }>(`${p(projectId)}/storage/${encodeURIComponent(provider)}${q}`).then((r) => r.data);
}

/** Save a file from the computer to the project's RDM storage (top folder). Returns the RDM file id. */
export async function uploadToRdm(projectId: string, file: File, provider = 'osfstorage'): Promise<string> {
  try {
    // Raw body (not multipart): the server streams it to RDM without buffering.
    const res = await call<{ data?: { id?: string; attributes?: { path?: string } } }>(`${p(projectId)}/storage/${provider}/upload?name=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    const id = normalizeRdmFileId(res.data?.id) ?? normalizeRdmFileId(res.data?.attributes?.path);
    if (!id) throw new AttachError(502, 'upstream', 'GakuNin RDM の応答からファイルを特定できませんでした');
    return id;
  } catch (err) {
    if (err instanceof AttachError && err.upstreamStatus === 409) {
      throw new AttachError(409, 'name_conflict', '同じ名前のファイルが GakuNin RDM に既にあります。「RDM にあるファイルから選ぶ」から選ぶか、ファイル名を変えてください');
    }
    throw err;
  }
}

/** Register an RDM file (find-or-create its MediaObject resource). */
export function registerFile(projectId: string, fileId: string) {
  return call<{ resource: ApiResource; created: boolean }>(`${p(projectId)}/attachments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileId }),
  }).then((r) => r.resource);
}

/**
 * Add / remove schema:associatedMedia links on a record, keeping the other
 * values. Re-reads the record first and retries once if someone saved in between.
 */
export async function updateMediaLinks(projectId: string, resourceId: string, change: { add?: string[]; remove?: string[] }): Promise<ApiResource> {
  for (let attempt = 0; ; attempt++) {
    const { resource } = await resourcesApi.get(projectId, resourceId);
    const current = associatedMediaUris(resource.props);
    const next = [...current.filter((u) => !change.remove?.includes(u))];
    for (const u of change.add ?? []) if (!next.includes(u)) next.push(u);
    if (next.length === current.length && next.every((u, i) => u === current[i])) return resource;
    try {
      const updated = await resourcesApi.update(projectId, resourceId, {
        version: resource.version,
        values: { [ASSOCIATED_MEDIA]: next.map((value) => ({ value, type: 'uri' as const })) },
      });
      invalidateProjectResources(projectId);
      return updated.resource;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && attempt < 1) continue;
      if (err instanceof ApiError) throw new AttachError(err.status, (err.body as { code?: string }).code ?? null, err.message);
      throw err;
    }
  }
}

/**
 * Permanently delete the file in GakuNin RDM. `force` detaches it from every
 * record that attaches it first (server answers 409 file_in_use otherwise).
 */
export async function deleteRdmFile(projectId: string, fileId: string, { force = true }: { force?: boolean } = {}) {
  const res = await call<{ deleted: { fileId: string; name: string | null }; detachedFrom: string[] }>(
    `${p(projectId)}/files/${encodeURIComponent(fileId)}${force ? '?force=1' : ''}`,
    { method: 'DELETE' }
  );
  invalidateProjectResources(projectId);
  return res;
}
