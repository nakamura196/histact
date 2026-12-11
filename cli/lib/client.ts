/**
 * HTTP client + error handling for the hisrepo CLI.
 */
import { execFileSync } from 'node:child_process';

export const EXIT = {
  ok: 0,
  error: 1,
  usage: 2,
  auth: 3,
  notFound: 4,
  conflict: 5,
  invalid: 6,
  network: 7,
  notImplemented: 8,
} as const;

export class CliError extends Error {
  constructor(
    message: string,
    public exitCode: number,
    public details: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

export type ClientOptions = { baseUrl: string; apiKey: string | null };

/**
 * Resolve the API key without ever taking it as a CLI argument (it would land
 * in shell history). Order: --api-key-stdin, HISREPO_API_KEY, HISREPO_API_KEY_OP (op:// reference).
 */
export async function resolveApiKey(fromStdin: boolean): Promise<string | null> {
  if (fromStdin) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    const key = Buffer.concat(chunks).toString('utf8').trim();
    if (!key) throw new CliError('標準入力から API キーを読めませんでした / No API key on stdin', EXIT.usage);
    return key;
  }
  const env = process.env.HISREPO_API_KEY?.trim();
  if (env) return env;
  const ref = process.env.HISREPO_API_KEY_OP?.trim();
  if (ref) {
    try {
      return execFileSync('op', ['read', ref], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
    } catch {
      throw new CliError(
        `1Password から API キーを読めませんでした（op read ${ref}）/ Failed to read the API key via op`,
        EXIT.auth
      );
    }
  }
  return null;
}

export type ApiResponse<T = unknown> = { status: number; data: T; text: string; contentType: string };

export class Client {
  constructor(private opts: ClientOptions) {}

  get baseUrl() {
    return this.opts.baseUrl;
  }

  async request<T = unknown>(
    method: string,
    path: string,
    init: { query?: Record<string, string | number | undefined>; json?: unknown; body?: BodyInit; contentType?: string; accept?: string } = {}
  ): Promise<ApiResponse<T>> {
    const url = new URL(path, this.opts.baseUrl.endsWith('/') ? this.opts.baseUrl : `${this.opts.baseUrl}/`);
    for (const [k, v] of Object.entries(init.query ?? {})) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    const headers: Record<string, string> = { Accept: init.accept ?? 'application/json' };
    if (this.opts.apiKey) headers.Authorization = `Bearer ${this.opts.apiKey}`;
    let body = init.body;
    if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      headers['Content-Type'] = 'application/json';
    } else if (init.contentType) {
      headers['Content-Type'] = init.contentType;
    }

    let res: Response;
    try {
      res = await fetch(url, { method, headers, body, redirect: 'manual' });
    } catch (err) {
      const cause = (err as { cause?: { code?: string } }).cause?.code ?? (err as Error).message;
      throw new CliError(
        `サーバに接続できません / Cannot reach ${url.origin} (${cause}). HISREPO_URL を確認してください`,
        EXIT.network
      );
    }
    const contentType = res.headers.get('content-type') ?? '';
    const text = res.status === 204 ? '' : await res.text();
    let data: unknown = text;
    if (contentType.includes('json') && text) {
      try {
        data = JSON.parse(text);
      } catch {
        /* keep text */
      }
    }
    if (res.status >= 300) throw toCliError(method, url, res.status, contentType, data, Boolean(this.opts.apiKey));
    return { status: res.status, data: data as T, text, contentType };
  }
}

function toCliError(method: string, url: URL, status: number, contentType: string, data: unknown, hasKey = true): CliError {
  const body = (typeof data === 'object' && data !== null ? data : {}) as {
    error?: string;
    fieldErrors?: Array<{ path: string; message: string }>;
    currentVersion?: number;
    code?: string;
    records?: Array<{ id: string; label?: string | null }>;
  };
  const serverMsg = body.error ?? '';
  const where = `${method} ${url.pathname}`;

  if (status >= 300 && status < 400) {
    return new CliError(`${where}: リダイレクトされました（HTTP ${status}）。認証が必要なページかもしれません / Redirected`, EXIT.auth);
  }
  if (status === 401 && body.code === 'unauthorized' && !hasKey) {
    return new CliError(
      [
        `このプロジェクトは非公開です / This project is private (401): ${serverMsg}`,
        '非公開プロジェクトを読むには API キーが必要です。HISREPO_API_KEY（または HISREPO_API_KEY_OP / --api-key-stdin）を設定してください。',
        'GakuNin RDM で公開されているプロジェクトだけは、キーなしで読めます。',
        'Reading a private project needs an API key (HISREPO_API_KEY). Only projects public on GakuNin RDM can be read without one.',
      ].join('\n'),
      EXIT.auth,
      body
    );
  }
  if (status === 401) {
    return new CliError(
      [
        `認証に失敗しました / Authentication failed (401): ${serverMsg}`,
        'HISREPO_API_KEY（または HISREPO_API_KEY_OP / --api-key-stdin）に有効な API キーを設定してください。',
        'Set a valid key in HISREPO_API_KEY. Keys are created on the profile page in the browser.',
      ].join('\n'),
      EXIT.auth,
      body
    );
  }
  if (status === 403 && (body as { code?: string }).code === 'rdm_token_required') {
    return new CliError(
      [
        `この操作は CLI（API キー）ではできません / Not available with an API key (403 rdm_token_required)`,
        'GakuNin RDM のファイルを直接扱う操作（ファイル一覧・アップロード・ファイルの登録）は、RDM のログイン情報を持つブラウザからだけ行えます。',
        'API キーには RDM のアクセストークンが含まれないためです。ブラウザの HistAct で行ってください。',
        '登録済みのファイルを記録に結び付ける `hisrepo attach` は API キーでも使えます。',
        'Listing/uploading/registering RDM files needs a browser session (API keys carry no RDM token). `hisrepo attach` works with a key.',
      ].join('\n'),
      EXIT.auth,
      body
    );
  }
  if (status === 403 && body.code === 'access_forbidden' && method === 'GET') {
    return new CliError(
      [
        `このプロジェクトを読む権限がありません / No read access (403): ${serverMsg}`,
        'API キーで非公開プロジェクトを読むには、同じユーザーが 30 日以内にブラウザでログインしてプロジェクトを開き、',
        'GakuNin RDM でそのプロジェクトのメンバーであることが確認されている必要があります。',
        'API-key reads of a private project need the same user to have opened it in the browser (as an RDM member) within 30 days.',
      ].join('\n'),
      EXIT.auth,
      body
    );
  }
  if (status === 403) {
    const apiKeyWrite = body.code === 'write_unverified' || body.code === 'write_verification_expired';
    const lines = [`権限がありません / Forbidden (403): ${serverMsg}`];
    if (apiKeyWrite) {
      lines.push(
        'API キーでの書き込みは、同じユーザーが 7 日以内にブラウザでログインしてプロジェクトを開き、書き込み権限が確認されている必要があります。',
        'API-key writes need the same user to have opened the project in the browser within the last 7 days.'
      );
    } else {
      lines.push(
        'トークンの持ち主が、そのプロジェクトの参加者（書き込み権限あり）か、GakuNin RDM で確かめてください。プロジェクト ID の打ち間違いでも、この表示になります。',
        'Check that the token owner is a contributor with write permission on that project in GakuNin RDM (a mistyped project id gives the same answer).'
      );
    }
    return new CliError(lines.join('\n'), EXIT.auth, body);
  }
  if (status === 404) {
    if (!contentType.includes('json')) {
      return new CliError(
        `このサーバには ${where} がありません（未実装かもしれません）/ Endpoint not available on this server (404)`,
        EXIT.notImplemented
      );
    }
    return new CliError(`見つかりません / Not found (404): ${serverMsg}`, EXIT.notFound, body);
  }
  if (status === 405) {
    return new CliError(`${where} はこのサーバで未対応です / Method not allowed (405)`, EXIT.notImplemented);
  }
  if (status === 409 && (body.code === 'file_in_use' || body.code === 'conflict')) {
    const records = body.records ?? [];
    return new CliError(
      [
        `できませんでした / Conflict (409): ${serverMsg}`,
        ...records.map((r) => `  - ${r.label ?? '(無題)'}  ${r.id}`),
        body.code === 'file_in_use'
          ? '添付を外してから削除する場合は --force を付けてください / add --force to detach and delete'
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
      EXIT.conflict,
      body
    );
  }
  if (status === 409 && body.code === 'resource_id_in_use') {
    return new CliError(
      [
        `取り込めません / Conflict (409): ${serverMsg}`,
        'Turtle をこのプロジェクト用に作り直してください（例: scripts/cases/…/import.ts --emit-ttl <file> --project <このプロジェクトの ID>）。',
        'Regenerate the Turtle for this project: resource ids (the UUID at the end of an IRI) are unique across all projects.',
      ].join('\n'),
      EXIT.conflict,
      body
    );
  }
  if (status === 409) {
    return new CliError(
      [
        `競合しました / Version conflict (409): ${serverMsg}`,
        body.currentVersion !== undefined ? `サーバ上の最新の版 / current version on server: ${body.currentVersion}` : '',
        'get で最新の内容を確認してから再実行してください。--version を省略すると最新の版を自動で使います（他の人の変更を上書きする可能性があります）。',
        'Re-read with `get`, then retry. Omitting --version uses the latest version (may overwrite the other change).',
      ]
        .filter(Boolean)
        .join('\n'),
      EXIT.conflict,
      body
    );
  }
  if (status === 400 || status === 422) {
    const lines = [`入力が不正です / Invalid request (${status}): ${serverMsg}`];
    for (const fe of body.fieldErrors ?? []) lines.push(`  - ${fe.path}: ${fe.message}`);
    return new CliError(lines.join('\n'), EXIT.invalid, body);
  }
  const snippet = serverMsg || (typeof data === 'string' ? data.slice(0, 200) : '');
  return new CliError(`${where} が失敗しました / Request failed (HTTP ${status}) ${snippet}`, EXIT.error, body);
}
