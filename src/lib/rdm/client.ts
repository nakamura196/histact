/**
 * Typed client for the GakuNin RDM (OSF-compatible) v2 API.
 *
 * Every server-side call to RDM goes through here so that timeouts, error
 * mapping and the "only send the user's token to RDM hosts" rule live in one
 * place. RDM stays authoritative for projects, membership and files; callers
 * cache what they need (see src/lib/store/access.ts).
 *
 * Tests inject `fetch` (or stub globalThis.fetch) — never call real RDM from tests.
 */
import type { OSFFile, OSFFilesResponse, OSFNode, OSFNodesResponse, OSFStorageResponse } from '@/types/osf';

export const RDM_API_BASE = (process.env.RDM_API_BASE ?? 'https://api.rdm.nii.ac.jp/v2').replace(/\/+$/, '');
export const RDM_WEB_BASE = (process.env.RDM_WEB_BASE ?? 'https://rdm.nii.ac.jp').replace(/\/+$/, '');
export const RDM_DEFAULT_TIMEOUT_MS = 15_000;

export type RdmErrorCode = 'token_expired' | 'forbidden' | 'not_found' | 'conflict' | 'bad_request' | 'upstream' | 'timeout' | 'network' | 'redirect_refused';

export class RdmError extends Error {
  constructor(
    readonly code: RdmErrorCode,
    /** HTTP status to return to *our* caller. */
    readonly status: number,
    message: string,
    /** Status RDM actually returned (undefined for timeout / network). */
    readonly upstreamStatus?: number
  ) {
    super(message);
    this.name = 'RdmError';
  }
}

const MESSAGES: Record<RdmErrorCode, string> = {
  token_expired: 'GakuNin RDM のログインの有効期限が切れています。再ログインしてください',
  forbidden: 'GakuNin RDM 上でこの操作を行う権限がありません',
  not_found: 'GakuNin RDM 上に対象が見つかりません（削除されたか、閲覧権限がありません）',
  conflict: '同じ名前のファイルが GakuNin RDM に既にあります。ファイル名を変えるか、既にあるファイルを選んでください',
  bad_request: 'GakuNin RDM がリクエストを受け付けませんでした',
  upstream: 'GakuNin RDM で問題が起きたため、処理できませんでした。少し時間をおいてもう一度お試しください。続くときは管理者に連絡してください',
  timeout: 'GakuNin RDM から応答がありませんでした。少し時間をおいてもう一度お試しください。続くときは管理者に連絡してください',
  network: 'GakuNin RDM に接続できませんでした。少し時間をおいてもう一度お試しください。続くときは管理者に連絡してください',
  redirect_refused: 'GakuNin RDM がファイルを RDM 以外の場所へ転送しようとしたため、取得を止めました',
};

export function rdmErrorFromStatus(status: number): RdmError {
  if (status === 401) return new RdmError('token_expired', 401, MESSAGES.token_expired, status);
  if (status === 403) return new RdmError('forbidden', 403, MESSAGES.forbidden, status);
  if (status === 404 || status === 410) return new RdmError('not_found', 404, MESSAGES.not_found, status);
  if (status === 409) return new RdmError('conflict', 409, MESSAGES.conflict, status);
  if (status >= 400 && status < 500) return new RdmError('bad_request', 400, `${MESSAGES.bad_request} (${status})`, status);
  return new RdmError('upstream', 502, MESSAGES.upstream, status);
}

/** JSON body for an RdmError: `{ error, code, upstreamStatus? }`. */
export function rdmErrorBody(err: RdmError) {
  return { error: err.message, code: err.code, ...(err.upstreamStatus ? { upstreamStatus: err.upstreamStatus } : {}) };
}

/** Hosts the user's RDM token may be sent to (API, WaterButler files, accounts). */
export function isRdmUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const base = new URL(RDM_API_BASE);
  if (u.protocol !== base.protocol) return false;
  if (u.hostname === base.hostname) return true;
  // api.rdm.nii.ac.jp -> *.rdm.nii.ac.jp (files.rdm.nii.ac.jp for uploads)
  const parent = base.hostname.split('.').slice(1).join('.');
  return parent.includes('.') && (u.hostname === parent || u.hostname.endsWith(`.${parent}`));
}

export type RdmContributor = {
  id: string;
  type: string;
  attributes: { bibliographic: boolean; permission: 'read' | 'write' | 'admin' | string; index?: number; unregistered_contributor?: string | null };
  embeds?: { users?: { data?: { id: string; attributes?: { full_name?: string } } } };
};

export type RdmListResponse<T> = {
  data: T[];
  links: { first?: string | null; last?: string | null; prev?: string | null; next?: string | null; meta?: { total: number; per_page: number } };
  meta?: { total?: number; per_page?: number; version?: string };
};

export type RdmClientOptions = {
  /** User's RDM OAuth access token. Omit for anonymous (public-only) calls. */
  accessToken?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
function checkId(kind: string, id: string) {
  if (!ID_RE.test(id)) throw new RdmError('bad_request', 400, `${kind} が不正です`);
}

export function createRdmClient(opts: RdmClientOptions = {}) {
  const timeoutMs = opts.timeoutMs ?? RDM_DEFAULT_TIMEOUT_MS;

  async function request(url: string, init: RequestInit = {}): Promise<Response> {
    if (!isRdmUrl(url)) throw new RdmError('bad_request', 400, 'GakuNin RDM 以外の URL は呼び出せません');
    const f = opts.fetch ?? globalThis.fetch;
    const headers = new Headers(init.headers);
    if (opts.accessToken) headers.set('Authorization', `Bearer ${opts.accessToken}`);
    if (!headers.has('Accept')) headers.set('Accept', 'application/vnd.api+json, application/json');
    let res: Response;
    try {
      res = await f(url, { ...init, headers, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      const name = (err as { name?: string })?.name;
      if (name === 'TimeoutError' || name === 'AbortError') throw new RdmError('timeout', 504, MESSAGES.timeout);
      throw new RdmError('network', 502, MESSAGES.network);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      console.error(`RDM ${init.method ?? 'GET'} ${url} -> ${res.status}`, text.slice(0, 300));
      throw rdmErrorFromStatus(res.status);
    }
    return res;
  }

  async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await request(url, init);
    try {
      return (await res.json()) as T;
    } catch {
      throw new RdmError('upstream', 502, `${MESSAGES.upstream}（応答を解釈できません）`, res.status);
    }
  }

  async function getFile(fileId: string): Promise<OSFFile> {
    checkId('fileId', fileId);
    const json = await getJson<{ data: OSFFile }>(`${RDM_API_BASE}/files/${fileId}/`);
    return json.data;
  }

  /** Storage providers (osfstorage, s3, ...) of a node. */
  function listStorageProviders(nodeId: string) {
    checkId('projectId', nodeId);
    return getJson<OSFStorageResponse>(`${RDM_API_BASE}/nodes/${nodeId}/files/`);
  }

  return {
    /** Raw GET of an RDM URL (e.g. a `relationships.*.links.related.href`). */
    getJson,

    /** Projects the current user contributes to. */
    listMyNodes({ page = 1, perPage = 10 }: { page?: number; perPage?: number } = {}) {
      const q = new URLSearchParams({ page: String(Math.max(1, page)), 'page[size]': String(clampPerPage(perPage)), per_page: String(clampPerPage(perPage)) });
      return getJson<OSFNodesResponse & { meta?: { total?: number; per_page?: number } }>(`${RDM_API_BASE}/users/me/nodes/?${q}`);
    },

    /** Create a private project owned by the token's user (POST /v2/nodes/). */
    async createNode(input: { title: string; description?: string | null }): Promise<OSFNode> {
      const body = {
        data: {
          type: 'nodes',
          attributes: { title: input.title, category: 'project', public: false, ...(input.description ? { description: input.description } : {}) },
        },
      };
      const json = await getJson<{ data: OSFNode }>(`${RDM_API_BASE}/nodes/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/vnd.api+json' },
        body: JSON.stringify(body),
      });
      return json.data;
    },

    async getNode(nodeId: string): Promise<OSFNode> {
      checkId('projectId', nodeId);
      const json = await getJson<{ data: OSFNode }>(`${RDM_API_BASE}/nodes/${nodeId}/`);
      return json.data;
    },

    listContributors(nodeId: string, { page = 1, perPage = 50 }: { page?: number; perPage?: number } = {}) {
      checkId('projectId', nodeId);
      const q = new URLSearchParams({ page: String(Math.max(1, page)), 'page[size]': String(clampPerPage(perPage)), embed: 'users' });
      return getJson<RdmListResponse<RdmContributor>>(`${RDM_API_BASE}/nodes/${nodeId}/contributors/?${q}`);
    },

    listStorageProviders,

    /** Root listing of one storage provider. */
    listStorageRoot(nodeId: string, provider: string) {
      checkId('projectId', nodeId);
      checkId('provider', provider);
      return getJson<OSFFilesResponse>(`${RDM_API_BASE}/nodes/${nodeId}/files/${provider}/`);
    },

    getFile,

    /** Children of a folder (by file id). */
    async listFolder(folderId: string): Promise<OSFFilesResponse> {
      const folder = await getFile(folderId);
      const href = folder.relationships?.files?.links?.related?.href;
      if (!href) throw new RdmError('bad_request', 400, '指定された ID はフォルダではありません');
      return getJson<OSFFilesResponse>(href);
    },

    /** Upload URL (WaterButler) of a folder, or of a provider root. */
    async uploadTarget(nodeId: string, provider: string, folderId?: string | null): Promise<string> {
      let link: string | undefined;
      if (folderId) {
        link = (await getFile(folderId)).links?.upload;
      } else {
        const root = await listStorageProviders(nodeId);
        link = root.data.find((s) => s.attributes.provider === provider)?.links?.upload;
      }
      if (!link) throw new RdmError('upstream', 502, 'アップロード先の URL を GakuNin RDM から取得できませんでした');
      return link;
    },

    /**
     * Permanently delete a file in RDM storage (WaterButler DELETE on
     * `links.delete`). osfstorage has no recycle bin: callers must confirm.
     */
    async deleteFile(fileId: string): Promise<OSFFile> {
      const file = await getFile(fileId);
      if (file.attributes?.kind !== 'file') throw new RdmError('bad_request', 400, 'フォルダは削除できません（ファイルだけを削除できます）');
      const link = (file.links as { delete?: string } | undefined)?.delete;
      if (!link) throw new RdmError('forbidden', 403, 'このファイルは GakuNin RDM 上で削除できません');
      await request(link, { method: 'DELETE' });
      return file;
    },

    /**
     * GET a file's bytes from a WaterButler download link (`links.download`)
     * with the user's token. Redirects are followed by hand, at most
     * `maxRedirects` times and only to RDM hosts, so the token never leaves RDM;
     * a redirect elsewhere is refused (502 `redirect_refused`). The timeout
     * covers the whole exchange including reading the body.
     */
    async download(url: string, { maxRedirects = 3 }: { maxRedirects?: number } = {}): Promise<Response> {
      const f = opts.fetch ?? globalThis.fetch;
      const signal = AbortSignal.timeout(timeoutMs);
      let current = url;
      for (let hop = 0; ; hop++) {
        if (!isRdmUrl(current)) {
          throw hop === 0
            ? new RdmError('bad_request', 400, 'GakuNin RDM 以外の URL は呼び出せません')
            : new RdmError('redirect_refused', 502, MESSAGES.redirect_refused);
        }
        const headers = new Headers({ Accept: '*/*' });
        if (opts.accessToken) headers.set('Authorization', `Bearer ${opts.accessToken}`);
        let res: Response;
        try {
          res = await f(current, { headers, cache: 'no-store', redirect: 'manual', signal });
        } catch (err) {
          const name = (err as { name?: string })?.name;
          if (name === 'TimeoutError' || name === 'AbortError') throw new RdmError('timeout', 504, MESSAGES.timeout);
          throw new RdmError('network', 502, MESSAGES.network);
        }
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location');
          await res.body?.cancel().catch(() => undefined);
          if (!location || hop >= maxRedirects) throw new RdmError('upstream', 502, `${MESSAGES.upstream}（転送が多すぎます）`, res.status);
          try {
            current = new URL(location, current).toString();
          } catch {
            throw new RdmError('redirect_refused', 502, MESSAGES.redirect_refused, res.status);
          }
          continue;
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          console.error(`RDM download ${current} -> ${res.status}`, text.slice(0, 300));
          throw rdmErrorFromStatus(res.status);
        }
        return res;
      }
    },

    /** PUT a new file to a WaterButler upload URL. */
    uploadFile(uploadUrl: string, name: string, body: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array>, contentLength?: number | null) {
      const url = new URL(uploadUrl);
      url.searchParams.set('kind', 'file');
      url.searchParams.set('name', name);
      const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
      if (contentLength != null) headers['Content-Length'] = String(contentLength);
      return getJson<unknown>(url.toString(), {
        method: 'PUT',
        headers,
        body: body as BodyInit,
        // A stream body must be declared half-duplex (not in lib.dom's RequestInit yet).
        ...(typeof ReadableStream !== 'undefined' && body instanceof ReadableStream ? { duplex: 'half' } : {}),
      } as RequestInit);
    },
  };
}

export type RdmClient = ReturnType<typeof createRdmClient>;

function clampPerPage(n: number) {
  return Math.min(100, Math.max(1, Math.floor(Number.isFinite(n) ? n : 10)));
}

/** Link to the project in the RDM web UI. */
export function rdmNodeHtmlUrl(nodeId: string) {
  return `${RDM_WEB_BASE}/${nodeId}/`;
}
