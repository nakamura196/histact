#!/usr/bin/env -S npx tsx
/**
 * hisrepo — command-line client for the HistAct API.
 *
 *   npm run -s hisrepo -- resources list zzexample --kind activity
 *   npx tsx cli/hisrepo.ts --help
 *
 * Config (environment):
 *   HISREPO_URL          API base URL (default http://localhost:8787)
 *   HISREPO_API_KEY      API key (hisrepo_...)
 *   RDM_API_BASE         GakuNin RDM API base for `members` (default https://api.rdm.nii.ac.jp/v2)
 *   HISREPO_API_KEY_OP   1Password reference, e.g. op://Personal/HistAct API key/credential
 * The key is never accepted as a command-line argument (shell history); use
 * the env vars above or pipe it with --api-key-stdin.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { CliError, Client, EXIT, resolveApiKey } from './lib/client';
import { compactIri, expandIri, expandPredicate, expandValue, prefixList, propsLines, table } from './lib/format';

// ---------------------------------------------------------------------------
// Types (mirrors src/lib/openapi/schemas.ts; kept loose on purpose)
// ---------------------------------------------------------------------------

type Term = { type: string; value: string; datatype?: string; 'xml:lang'?: string };
type Resource = {
  id: string;
  uri: string;
  kind: string;
  types: string[];
  label: string | null;
  props: Record<string, Term[]>;
  version: number;
  updatedAt: string;
  updatedBy: string | null;
};
type Revision = { version: number; types: string[]; props: Record<string, Term[]>; deleted: boolean; userId: string | null; createdAt: string };
type Shape = { path: string; name: string; datatype?: string | null; nodeKind?: string | null; class?: string | null; minCount?: number | null; maxCount?: number | null; order?: number | null };
type Profile = { id?: string; uri: string; label: string; targetClass: string; version?: number; properties: Shape[] };
type Values = Record<string, string[]>;

const HELP = `hisrepo — HistAct API CLI

使い方 / Usage:
  hisrepo <command> [args] [options]

Commands:
  me                                        認証中のユーザーとプロジェクト
  projects list                             プロジェクト一覧
  projects create <title> [--description D] [--no-standard]
                                            GakuNin RDM に非公開のプロジェクトを作り、HistAct に登録
                                            （RDM のトークンが必要: HISREPO_API_KEY に RDM の個人用アクセストークン）
  resources list <project> [--kind K] [--type T]
  resources get <project> <id>
  resources create <project> --kind activity --type hisrepo:Collecting --set rdfs:label="資料調査" [--set pred=value ...]
  resources create <project> --from-json file.json       (object or array → bulk)
  resources update <project> <id> --set pred=value [--unset pred] [--type T] [--version N]
  resources update <project> [<id>] --from-json file.json (array of {id, values, version?} → bulk)
  resources delete <project> <id> [--version N]
  resources history <project> <id>
  profiles list <project>
  profiles get <project> <profileId>
  profiles for-class <project> <class>
  profiles create <project> --from-json file.json
  profiles update <project> <profileId> --from-json file.json [--version N]
  profiles delete <project> <profileId> [--version N]
  profiles install-standard <project> [--dry-run]    標準の入力項目を入れる（設定がある種類は飛ばす）
  classes <project> [--kind activity|entity|agent]
  rdf export <project> [--format turtle|ntriples|jsonld|csv] [--lang ja|en] [-o file]
                                            csv = 研究記録 1 件 1 行（Excel 用）。1000 件ずつ読み、手元でファイルにする
  rdf import <project> <file.ttl> [--dry-run] [--batch-size <n>]
                                                手元で読み取り、200 件ずつ JSON で送る（--json で結果全体）。
                                                サーバが時間切れで失敗したら --batch-size 25 などで小分けにする
  rdf verify <project> <file.ttl>            ファイルのトリプルがすべてプロジェクトにあるか照合する（足りなければ終了コード 1）
  excel template <project> [-o file.xlsx]   「Excel から取り込む」のテンプレートを作る
  excel convert <project> <file.xlsx> [-o file.ttl]   Excel を Turtle に変換する（送らない）
  excel import <project> <file.xlsx> [--dry-run]      Excel を変換して取り込む
  members list <project>                    プロジェクトのメンバー（RDM の共同研究者）の一覧
  members find <name>                       RDM のユーザーを名前で探す（同名の別アカウントを見分ける登録日・所属つき）
  members add <project> <rdm-user-id> [--permission read|write|admin] [--dry-run]
                                            メンバーに追加（既定 write）。RDM から本人にメールが届くことがあります
                                            （members は HistAct を通さず RDM を直接呼びます。HISREPO_API_KEY に RDM の個人用アクセストークン。
                                             URL は $RDM_API_BASE、既定 https://api.rdm.nii.ac.jp/v2）
  trash list <project> [--kind activity|entity|agent] [--limit N] [--offset N]   削除した記録
  search <project> <q> [--kind K] [--type T] [--limit N] [--offset N]
  stats <project>
  files list <project> [--storage osfstorage] [--folder <folderId>]   RDM のファイル一覧（ブラウザのログインが必要。API キーでは 403）
  files delete <project> <fileId> [--force]   RDM のファイルを完全に削除（ごみ箱なし。添付中は --force で外してから削除。ブラウザのログインが必要）
  attachments <project> <resourceId>        記録に添付されたファイルの一覧
  attach <project> <resourceId> --media <id|IRI> [--media ...]        登録済みファイルを記録に添付（schema:associatedMedia を追加）
  detach <project> <resourceId> --media <id|IRI> [--media ...]        添付を外す（RDM のファイルは消えません）
  api <METHOD> <path> [--data '<json>' | --data @file.json]   任意の API を呼ぶ
  prefixes                                  使える接頭辞の一覧

Options:
  --json               JSON で出力 / machine-readable output
  --url <url>          API の URL（既定: $HISREPO_URL か http://localhost:8787）
  --api-key-stdin      API キーを標準入力から読む（例: op read "op://..." | hisrepo --api-key-stdin me）
  -h, --help

--set の値 / values:
  <https://...> や接頭辞付き名（prov:Entity）は IRI、"..." で囲むと必ずリテラル。
  同じ述語を複数回 --set すると値の配列になります。update では送った述語だけ置き換わり、
  --unset pred でその述語を削除します。

終了コード / Exit codes:
  0 成功, 1 その他, 2 使い方の誤り, 3 認証・権限, 4 見つからない, 5 競合(409), 6 入力不正(400),
  7 接続できない, 8 サーバ側に未実装
`;

const OPTIONS = {
  json: { type: 'boolean' },
  url: { type: 'string' },
  'api-key-stdin': { type: 'boolean' },
  'api-key': { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  kind: { type: 'string' },
  type: { type: 'string', multiple: true },
  set: { type: 'string', multiple: true },
  unset: { type: 'string', multiple: true },
  version: { type: 'string' },
  'from-json': { type: 'string' },
  format: { type: 'string' },
  output: { type: 'string', short: 'o' },
  'dry-run': { type: 'boolean' },
  'batch-size': { type: 'string' },
  force: { type: 'boolean' },
  limit: { type: 'string' },
  offset: { type: 'string' },
  file: { type: 'string' },
  data: { type: 'string' },
  storage: { type: 'string' },
  folder: { type: 'string' },
  media: { type: 'string', multiple: true },
  description: { type: 'string' },
  'no-standard': { type: 'boolean' },
  lang: { type: 'string' },
  permission: { type: 'string' },
} as const;

type Opts = {
  json?: boolean;
  url?: string;
  'api-key-stdin'?: boolean;
  'api-key'?: string;
  help?: boolean;
  kind?: string;
  type?: string[];
  set?: string[];
  unset?: string[];
  version?: string;
  'from-json'?: string;
  format?: string;
  output?: string;
  'dry-run'?: boolean;
  'batch-size'?: string;
  force?: boolean;
  limit?: string;
  offset?: string;
  file?: string;
  data?: string;
  storage?: string;
  folder?: string;
  media?: string[];
  description?: string;
  'no-standard'?: boolean;
  lang?: string;
  permission?: string;
};

const usage = (msg: string) => new CliError(`${msg}\n\`hisrepo --help\` を参照してください / see --help`, EXIT.usage);

function need(positionals: string[], index: number, name: string): string {
  const v = positionals[index];
  if (!v) throw usage(`<${name}> が必要です / missing <${name}>`);
  return v;
}

const enc = encodeURIComponent;

function out(opts: Opts, data: unknown, human: () => string) {
  if (opts.json) process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  else process.stdout.write(`${human()}\n`);
}

function readJsonFile(path: string): unknown {
  let text: string;
  try {
    text = path === '-' ? readFileSync(0, 'utf8') : readFileSync(path, 'utf8');
  } catch {
    throw usage(`ファイルを読めません / cannot read ${path}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw usage(`JSON として読めません / invalid JSON in ${path}: ${(err as Error).message}`);
  }
}

function toInt(v: string | undefined, name: string): number | undefined {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n)) throw usage(`--${name} は整数です / --${name} must be an integer`);
  return n;
}

/** --set pred=value (repeatable) and --unset pred → FieldValues. */
function valuesFromFlags(opts: Opts): Values {
  const values: Values = {};
  for (const raw of opts.set ?? []) {
    const eq = raw.indexOf('=');
    if (eq <= 0) throw usage(`--set は 述語=値 の形です / --set expects pred=value: ${raw}`);
    const pred = expandPredicate(raw.slice(0, eq));
    (values[pred] ??= []).push(expandValue(raw.slice(eq + 1)));
  }
  for (const raw of opts.unset ?? []) {
    const pred = expandPredicate(raw);
    if (values[pred]?.length) throw usage(`${raw} に --set と --unset を同時に指定できません / both --set and --unset`);
    values[pred] = [];
  }
  return values;
}

/** Expand prefixed predicate keys/values in JSON input. */
function normalizeValues(input: unknown): Values {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw usage('values は { 述語: [値...] } の形です / values must be an object');
  const values: Values = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    const list = Array.isArray(v) ? v : [v];
    values[expandPredicate(k)] = list.map((x) => expandValue(String(x)));
  }
  return values;
}

const typeCell = (types: string[]) => types.map(compactIri).join(', ');

function resourceDetail(r: Resource): string {
  return [
    `id:       ${r.id}`,
    `uri:      ${r.uri}`,
    `kind:     ${r.kind}`,
    `types:    ${typeCell(r.types)}`,
    `label:    ${r.label ?? ''}`,
    `version:  ${r.version}`,
    `updated:  ${r.updatedAt}${r.updatedBy ? ` by ${r.updatedBy}` : ''}`,
    'props:',
    ...propsLines(r.props),
  ].join('\n');
}

function resourceTable(rows: Resource[]): string {
  if (!rows.length) return '(0 件 / no resources)';
  return `${table(
    ['ID', 'KIND', 'TYPES', 'LABEL', 'VER', 'UPDATED'],
    rows.map((r) => [r.id, r.kind, typeCell(r.types), r.label, r.version, r.updatedAt?.slice(0, 19)])
  )}\n(${rows.length} 件)`;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

async function cmdResources(client: Client, sub: string | undefined, pos: string[], opts: Opts) {
  switch (sub) {
    case 'list': {
      const project = need(pos, 0, 'project');
      const res = await client.request<{ data: Resource[]; count: number }>('GET', `api/projects/${enc(project)}/resources`, {
        query: { kind: opts.kind, type: opts.type?.[0] ? expandIri(opts.type[0]) : undefined },
      });
      return out(opts, res.data, () => resourceTable(res.data.data));
    }
    case 'get': {
      const project = need(pos, 0, 'project');
      const id = need(pos, 1, 'id');
      const res = await client.request<{ resource: Resource }>('GET', `api/projects/${enc(project)}/resources/${enc(id)}`);
      return out(opts, res.data, () => resourceDetail(res.data.resource));
    }
    case 'create': {
      const project = need(pos, 0, 'project');
      let items: Array<{ kind: string; types: string[]; values: Values }>;
      let bulk = false;
      if (opts['from-json']) {
        const input = readJsonFile(opts['from-json']);
        bulk = Array.isArray(input);
        const list = Array.isArray(input) ? input : [input];
        items = list.map((it: { kind?: string; types?: string[]; type?: string; values?: unknown }) => ({
          kind: it.kind ?? opts.kind ?? '',
          types: (it.types ?? (it.type ? [it.type] : opts.type ?? [])).map(expandIri),
          values: normalizeValues(it.values ?? {}),
        }));
      } else {
        items = [{ kind: opts.kind ?? '', types: (opts.type ?? []).map(expandIri), values: valuesFromFlags(opts) }];
      }
      for (const it of items) {
        if (!it.kind) throw usage('--kind（activity / entity / agent）が必要です / --kind is required');
        if (!it.types.length) throw usage('--type（クラス）が必要です / --type is required');
      }
      const created: Resource[] = [];
      for (const it of items) {
        const res = await client.request<{ resource: Resource }>('POST', `api/projects/${enc(project)}/resources`, { json: it });
        created.push(res.data.resource);
        if (bulk) process.stderr.write(`created ${res.data.resource.id}\n`);
      }
      if (!bulk) {
        return out(opts, { resource: created[0] }, () => `作成しました / created\n${resourceDetail(created[0])}`);
      }
      return out(opts, { data: created, count: created.length }, () => `${created.length} 件作成しました / created\n${resourceTable(created)}`);
    }
    case 'update': {
      const project = need(pos, 0, 'project');
      type Item = { id: string; version?: number; types?: string[]; values: Values };
      let items: Item[];
      let bulk = false;
      if (opts['from-json']) {
        const input = readJsonFile(opts['from-json']);
        bulk = Array.isArray(input);
        const list = (Array.isArray(input) ? input : [input]) as Array<{ id?: string; version?: number; types?: string[]; values?: unknown }>;
        items = list.map((it) => ({
          id: it.id ?? pos[1] ?? '',
          version: it.version ?? toInt(opts.version, 'version'),
          types: it.types?.map(expandIri),
          values: normalizeValues(it.values ?? {}),
        }));
        if (items.some((it) => !it.id)) throw usage('更新するリソースの id が必要です / id is required (argument or "id" in JSON)');
      } else {
        items = [
          {
            id: need(pos, 1, 'id'),
            version: toInt(opts.version, 'version'),
            types: opts.type?.map(expandIri),
            values: valuesFromFlags(opts),
          },
        ];
        if (!Object.keys(items[0].values).length && !items[0].types) throw usage('--set / --unset / --type のいずれかが必要です / nothing to update');
      }
      const updated: Resource[] = [];
      for (const it of items) {
        const path = `api/projects/${enc(project)}/resources/${enc(it.id)}`;
        const version = it.version ?? (await client.request<{ resource: Resource }>('GET', path)).data.resource.version;
        const res = await client.request<{ resource: Resource }>('PUT', path, {
          json: { version, values: it.values, ...(it.types?.length ? { types: it.types } : {}) },
        });
        updated.push(res.data.resource);
      }
      if (!bulk) return out(opts, { resource: updated[0] }, () => `更新しました / updated\n${resourceDetail(updated[0])}`);
      return out(opts, { data: updated, count: updated.length }, () => `${updated.length} 件更新しました / updated\n${resourceTable(updated)}`);
    }
    case 'delete': {
      const project = need(pos, 0, 'project');
      const id = need(pos, 1, 'id');
      await client.request('DELETE', `api/projects/${enc(project)}/resources/${enc(id)}`, { query: { version: opts.version } });
      return out(opts, { deleted: id }, () => `削除しました / deleted ${id}（履歴から復元できます）`);
    }
    case 'history': {
      const project = need(pos, 0, 'project');
      const id = need(pos, 1, 'id');
      const res = await client.request<{ data: Revision[] }>('GET', `api/projects/${enc(project)}/resources/${enc(id)}/revisions`);
      const label = (r: Revision) => r.props[`http://www.w3.org/2000/01/rdf-schema#label`]?.[0]?.value ?? '';
      return out(opts, res.data, () =>
        res.data.data.length
          ? table(
              ['VER', 'AT', 'USER', 'DELETED', 'TYPES', 'LABEL', 'PROPS'],
              res.data.data.map((r) => [r.version, r.createdAt.slice(0, 19), r.userId, r.deleted ? 'yes' : '', typeCell(r.types), label(r), Object.keys(r.props).length])
            )
          : '(履歴なし / no revisions)'
      );
    }
    default:
      throw usage(`resources のサブコマンドが不明です / unknown subcommand: ${sub ?? '(none)'}`);
  }
}

function profileDetail(p: Profile): string {
  return [
    `id:          ${p.id ?? ''}`,
    `uri:         ${p.uri}`,
    `label:       ${p.label}`,
    `targetClass: ${compactIri(p.targetClass)}`,
    ...(p.version !== undefined ? [`version:     ${p.version}`] : []),
    '',
    table(
      ['#', 'PATH', 'NAME', 'DATATYPE/CLASS', 'MIN', 'MAX'],
      p.properties.map((s) => [s.order, compactIri(s.path), s.name, compactIri(s.class ?? s.datatype ?? s.nodeKind ?? ''), s.minCount, s.maxCount])
    ),
  ].join('\n');
}

function normalizeProfileInput(input: unknown) {
  const p = input as { label?: string; targetClass?: string; description?: string; version?: number; properties?: Array<Record<string, unknown>> };
  if (!p || typeof p !== 'object' || !p.label || !p.targetClass || !Array.isArray(p.properties)) {
    throw usage('プロファイルの JSON には label, targetClass, properties が必要です / label, targetClass, properties are required');
  }
  const iriKeys = ['path', 'datatype', 'nodeKind', 'class'];
  return {
    ...p,
    targetClass: expandIri(p.targetClass),
    properties: p.properties.map((s) =>
      Object.fromEntries(Object.entries(s).map(([k, v]) => [k, iriKeys.includes(k) && typeof v === 'string' ? expandIri(v) : v]))
    ),
  };
}

async function cmdProfiles(client: Client, sub: string | undefined, pos: string[], opts: Opts) {
  const project = need(pos, 0, 'project');
  const base = `api/projects/${enc(project)}/profiles`;
  const pick = (d: { profile?: Profile } & Profile) => d.profile ?? d;
  switch (sub) {
    case 'list': {
      const res = await client.request<{ data: Profile[] }>('GET', base);
      const rows = res.data.data ?? [];
      return out(opts, res.data, () =>
        rows.length
          ? table(['ID', 'LABEL', 'TARGET CLASS', 'PROPS'], rows.map((p) => [p.id ?? p.uri, p.label, compactIri(p.targetClass), p.properties?.length ?? '']))
          : '(0 件 / no profiles)'
      );
    }
    case 'get': {
      const res = await client.request<{ profile: Profile } & Profile>('GET', `${base}/${enc(need(pos, 1, 'profileId'))}`);
      return out(opts, res.data, () => profileDetail(pick(res.data)));
    }
    case 'for-class': {
      const cls = expandIri(need(pos, 1, 'class'));
      const res = await client.request<{ profile: Profile | null } & Profile>('GET', `${base}/for-class`, { query: { class: cls } });
      const p = 'profile' in res.data ? res.data.profile : res.data;
      return out(opts, res.data, () => (p ? profileDetail(p) : `(${compactIri(cls)} のプロファイルはありません / no profile)`));
    }
    case 'create': {
      if (!opts['from-json']) throw usage('--from-json が必要です / --from-json is required');
      const body = normalizeProfileInput(readJsonFile(opts['from-json']));
      const res = await client.request<{ profile: Profile } & Profile>('POST', base, { json: body });
      return out(opts, res.data, () => `作成しました / created\n${profileDetail(pick(res.data))}`);
    }
    case 'update': {
      const profileId = need(pos, 1, 'profileId');
      if (!opts['from-json']) throw usage('--from-json が必要です / --from-json is required');
      const body = normalizeProfileInput(readJsonFile(opts['from-json']));
      const path = `${base}/${enc(profileId)}`;
      let version = toInt(opts.version, 'version') ?? body.version;
      if (version === undefined) {
        const cur = await client.request<{ profile: Profile } & Profile>('GET', path);
        version = pick(cur.data).version;
      }
      const res = await client.request<{ profile: Profile } & Profile>('PUT', path, { json: { ...body, version } });
      return out(opts, res.data, () => `更新しました / updated\n${profileDetail(pick(res.data))}`);
    }
    case 'install-standard': {
      const res = await client.request<{ created: Array<{ id: string; label: string; targetClass: string }>; skipped: Array<{ label: string; targetClass: string }> }>(
        'POST',
        `${base}/install-standard`,
        { json: {}, query: { dryRun: opts['dry-run'] ? '1' : undefined } }
      );
      return out(opts, res.data, () =>
        [
          opts['dry-run'] ? '試行（書き込みなし）/ dry run — nothing written' : `作成 / created: ${res.data.created.length}`,
          table(['STATUS', 'LABEL', 'TARGET CLASS', 'ID'], [
            ...res.data.created.map((c) => [opts['dry-run'] ? 'would create' : 'created', c.label, compactIri(c.targetClass), c.id]),
            ...res.data.skipped.map((c) => ['skipped', c.label, compactIri(c.targetClass), '']),
          ]),
        ].join('\n')
      );
    }
    case 'delete': {
      const profileId = need(pos, 1, 'profileId');
      await client.request('DELETE', `${base}/${enc(profileId)}`, { query: { version: opts.version } });
      return out(opts, { deleted: profileId }, () => `削除しました / deleted ${profileId}`);
    }
    default:
      throw usage(`profiles のサブコマンドが不明です / unknown subcommand: ${sub ?? '(none)'}`);
  }
}

const FORMATS = ['turtle', 'ntriples', 'jsonld', 'csv'] as const;
type ExportFormat = (typeof FORMATS)[number];
type SubjectRow = { uri: string; kind: string; types: string[]; props: Record<string, Term[]> };
type ImportBatch = { subjects: unknown[]; context?: unknown[] };

const graphUriOf = (project: string) => `https://api.rdm.nii.ac.jp/v2/nodes/${project}/`;

/** Read every live resource of the project, one page per request (GET …/rdf/subjects). */
async function fetchAllSubjects(client: Client, project: string): Promise<SubjectRow[]> {
  const all: SubjectRow[] = [];
  let after: string | undefined;
  do {
    const res = await client.request<{ subjects: SubjectRow[]; next: string | null }>('GET', `api/projects/${enc(project)}/rdf/subjects`, { query: { limit: 1000, after } });
    all.push(...res.data.subjects);
    after = res.data.next ?? undefined;
  } while (after);
  return all;
}

function writeOutput(opts: Opts, text: string | Uint8Array) {
  if (opts.output) {
    writeFileSync(opts.output, text);
    process.stderr.write(`書き出しました / wrote ${typeof text === 'string' ? Buffer.byteLength(text) : text.byteLength} bytes to ${opts.output}\n`);
  } else if (typeof text === 'string') {
    process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
  } else {
    throw usage('-o <file> を指定してください / -o <file> is required for binary output');
  }
}

/**
 * Send parsed subjects in batches (POST …/rdf/import, JSON) and print the merged
 * answer. The conversion happened locally; the API only receives JSON.
 */
/** --batch-size: subjects per request. Smaller batches keep each server transaction short (production limit is 5 s). */
function batchSize(opts: Opts): number | undefined {
  if (opts['batch-size'] === undefined) return undefined;
  const n = Number(opts['batch-size']);
  if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error('--batch-size は 1〜500 の整数 / --batch-size must be an integer from 1 to 500');
  return n;
}

async function importParsed(client: Client, project: string, subjects: unknown[], opts: Opts) {
  const { importInBatches } = await import('../src/lib/import/batches');
  const dryRun = Boolean(opts['dry-run']);
  // IRIs minted for another project are accepted as they are (the server gives them new ids), but that is
  // rarely what the person meant, so say so before sending.
  const own = graphUriOf(project);
  const foreign = new Map<string, number>();
  for (const s of subjects as Array<{ uri: string }>) {
    const m = /^https:\/\/api\.rdm\.nii\.ac\.jp\/v2\/nodes\/([^/]+)\//.exec(s.uri);
    if (m && !s.uri.startsWith(own)) foreign.set(m[1], (foreign.get(m[1]) ?? 0) + 1);
  }
  const data = await importInBatches(
    subjects as Parameters<typeof importInBatches>[0],
    async (batch: ImportBatch, dry: boolean) =>
      (await client.request<Awaited<ReturnType<typeof importInBatches>>>('POST', `api/projects/${enc(project)}/rdf/import`, { json: batch, query: { dryRun: dry ? '1' : undefined } })).data,
    {
      dryRun,
      maxSubjects: batchSize(opts),
      onProgress: (done, total) => {
        if (total > 1 && !opts.json) process.stderr.write(`\r${done} / ${total} batches`);
        if (total > 1 && !opts.json && done === total) process.stderr.write('\n');
      },
    }
  );
  const warnings = [...foreign].map(
    ([id, n]) => `${n} 件の IRI が別のプロジェクト（${id}）用です。そのまま取り込みます（記録の ID は新しく付きます）/ ${n} subject IRIs belong to project ${id}; imported as they are, with new ids`
  );
  const result = { ...data, ...(warnings.length ? { warnings } : {}) };
  return out(opts, result, () => {
    const s = data.stats;
    const lines = [
      dryRun ? '試行（書き込みなし）/ dry run — nothing written' : '取り込みました / imported',
      `project ${data.projectId}  graph ${data.graphUri}`,
      `input: ${data.input.subjects} subjects, ${data.input.triples} triples`,
      `${dryRun ? 'would be ' : ''}created ${s.created}, updated ${s.updated}, unchanged ${s.unchanged}, reclassified ${s.reclassified}`,
      table(
        ['KIND', 'CREATED', 'UPDATED', 'UNCHANGED'],
        Object.entries(data.preview.byKind).map(([k, v]) => [k, String(v.created), String(v.updated), String(v.unchanged)])
      ),
      `triples added: ${data.preview.addedTriples}`,
      ...warnings.map((w) => `warning: ${w}`),
      dryRun ? '内容の確認は rdf verify、--json で全文 / check afterwards with: hisrepo rdf verify <project> <file>' : '確認 / verify: hisrepo rdf verify <project> <file>',
    ];
    return lines.join('\n');
  });
}

/**
 * Compare a Turtle file with what the project holds, triple by triple (hisrepo rdf verify). The server keeps every
 * predicate it is sent, so this is how a caller confirms that nothing was lost or changed. Exit 1 when it differs.
 */
async function verifyFile(client: Client, project: string, file: string, opts: Opts) {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw usage(`ファイルを読めません / cannot read ${file}`);
  }
  const [{ parseRdfText, RdfParseError }, { termKey }] = await Promise.all([import('../src/lib/rdf/parse'), import('../src/lib/rdf/terms')]);
  let local;
  try {
    local = parseRdfText(text, graphUriOf(project));
  } catch (err) {
    if (err instanceof RdfParseError) throw new CliError(err.message, EXIT.invalid);
    throw err;
  }
  const remote = new Map((await fetchAllSubjects(client, project)).map((s) => [s.uri, s]));
  const missingSubjects: string[] = [];
  const missing = new Map<string, number>();
  let total = 0;
  let found = 0;
  const key = (t: Term) => termKey(t as Parameters<typeof termKey>[0]);
  for (const s of local) {
    const r = remote.get(s.uri);
    const typeSet = new Set(r?.types ?? []);
    const count = (predicate: string, ok: boolean) => {
      total++;
      if (ok) found++;
      else missing.set(predicate, (missing.get(predicate) ?? 0) + 1);
    };
    if (!r) missingSubjects.push(s.uri);
    for (const t of s.types) count('rdf:type', typeSet.has(t));
    for (const [p, values] of Object.entries(s.props)) {
      const have = new Set((r?.props[p] ?? []).map(key));
      for (const v of values) count(compactIri(p), have.has(key(v as Term)));
    }
  }
  const result = {
    project,
    file,
    subjects: { inFile: local.length, missing: missingSubjects.length },
    triples: { inFile: total, found, missing: total - found },
    missingByPredicate: Object.fromEntries(missing),
    examples: missingSubjects.slice(0, 5),
    identical: total === found,
  };
  out(opts, result, () =>
    [
      result.identical ? '一致 / identical: すべてのトリプルがプロジェクトにあります' : '不足あり / MISSING triples',
      `subjects in file: ${local.length} (missing in project: ${missingSubjects.length})`,
      `triples in file: ${total}, found in project: ${found}, missing: ${total - found}`,
      ...[...missing].map(([p, n]) => `  missing ${p}: ${n}`),
    ].join('\n')
  );
  if (!result.identical) throw new CliError('ファイルの内容がプロジェクトと一致しません / the file and the project differ', EXIT.error);
}

async function cmdRdf(client: Client, sub: string | undefined, pos: string[], opts: Opts) {
  const project = need(pos, 0, 'project');
  switch (sub) {
    case 'export': {
      // Pages of JSON from the API, written here (src/lib/rdf/serialize.ts, csv.ts): works for any project size.
      const format = (opts.format ?? 'turtle') as ExportFormat;
      if (!FORMATS.includes(format)) throw usage(`--format は ${FORMATS.join(' / ')} です`);
      const all = await fetchAllSubjects(client, project);
      if (format === 'csv') {
        const { buildCsv } = await import('../src/lib/rdf/csv');
        return writeOutput(opts, buildCsv(all as Parameters<typeof buildCsv>[0], opts.lang === 'en' ? 'en' : 'ja').csv);
      }
      const { serializeRdf } = await import('../src/lib/rdf/serialize');
      return writeOutput(opts, serializeRdf(format, all as Parameters<typeof serializeRdf>[1], graphUriOf(project)));
    }
    case 'import': {
      const file = need(pos, 1, 'file');
      let text: string;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        throw usage(`ファイルを読めません / cannot read ${file}`);
      }
      // Parsed here (n3); relative IRIs resolve against the project graph, as on the import page.
      const { parseRdfText, RdfParseError } = await import('../src/lib/rdf/parse');
      let subjects;
      try {
        subjects = parseRdfText(text, graphUriOf(project));
      } catch (err) {
        if (err instanceof RdfParseError) throw new CliError(err.message, EXIT.invalid);
        throw err;
      }
      if (!subjects.length) throw new CliError('トリプルが 1 つも含まれていません / no triples in the file', EXIT.invalid);
      return importParsed(client, project, subjects, opts);
    }
    case 'verify':
      return verifyFile(client, project, need(pos, 1, 'file'), opts);
    default:
      throw usage(`rdf のサブコマンドが不明です / unknown subcommand: ${sub ?? '(none)'}`);
  }
}

/** 「Excel から取り込む」 on the command line: the workbook is read and written here (exceljs). */
async function cmdExcel(client: Client, sub: string | undefined, pos: string[], opts: Opts) {
  const project = need(pos, 0, 'project');
  switch (sub) {
    case 'template': {
      const { buildTemplate, templateFileName } = await import('../src/lib/excel/template');
      // Participants come from GakuNin RDM; with an API key the list is empty (as before).
      const res = await client.request<{ participants: Array<{ name: string; page: string; permission: string }> }>('GET', `api/projects/${enc(project)}/convert/participants`);
      const buffer = await buildTemplate(res.data.participants);
      return writeOutput({ ...opts, output: opts.output ?? templateFileName(project) }, new Uint8Array(buffer));
    }
    case 'convert':
    case 'import': {
      const file = need(pos, 1, 'file.xlsx');
      const [{ default: ExcelJS }, { convertWorkbook }] = await Promise.all([import('exceljs'), import('../src/lib/excel/workbook')]);
      const workbook = new ExcelJS.Workbook();
      try {
        await workbook.xlsx.readFile(file);
      } catch {
        throw usage(`Excel ファイル（.xlsx）として読めません / cannot read ${file} as .xlsx`);
      }
      type Existing = Parameters<typeof convertWorkbook>[1]['existing'][number];
      const existing: Existing[] = [];
      let after: string | undefined;
      do {
        const res = await client.request<{ records: Existing[]; next: string | null }>('GET', `api/projects/${enc(project)}/convert/existing`, { query: { after } });
        existing.push(...res.data.records);
        after = res.data.next ?? undefined;
      } while (after);
      const result = convertWorkbook(workbook, { projectId: project, graphUri: graphUriOf(project), existing });
      const where = (i: { sheet: string; row: number; column: string }) => (i.row > 0 ? `「${i.sheet}」${i.row} 行目「${i.column}」` : `「${i.sheet}」`);
      for (const w of result.warnings) process.stderr.write(`注意 / warning: ${where(w)} ${w.message}\n`);
      if (result.errors.length) {
        for (const e of result.errors) process.stderr.write(`直してほしいところ / error: ${where(e)} ${e.message}\n`);
        throw new CliError(`直してほしいところが ${result.errors.length} か所あります / ${result.errors.length} errors`, EXIT.invalid);
      }
      if (!result.subjects.length) throw new CliError('取り込める行がありませんでした（「（記入例）」の行は取り込まれません）/ no rows to import', EXIT.invalid);
      if (sub === 'import') return importParsed(client, project, result.subjects, opts);
      const { serializeRdf } = await import('../src/lib/rdf/serialize');
      return writeOutput(opts, serializeRdf('turtle', result.subjects, graphUriOf(project)));
    }
    default:
      throw usage(`excel のサブコマンドが不明です / unknown subcommand: ${sub ?? '(none)'}`);
  }
}

async function cmdApi(client: Client, pos: string[], opts: Opts) {
  const method = need(pos, 0, 'METHOD').toUpperCase();
  const path = need(pos, 1, 'path').replace(/^\//, '');
  let json: unknown;
  if (opts.data) json = opts.data.startsWith('@') ? readJsonFile(opts.data.slice(1)) : JSON.parse(opts.data);
  const res = await client.request(method, path, { json });
  if (typeof res.data === 'string') process.stdout.write(res.text);
  else process.stdout.write(`${JSON.stringify(res.data, null, 2)}\n`);
}

// ---------------------------------------------------------------------------
// Members (GakuNin RDM contributors) — straight to RDM with the user's RDM token
// ---------------------------------------------------------------------------

type RdmContributor = { id: string; attributes: { bibliographic: boolean; permission: string }; embeds?: { users?: { data?: { id: string; attributes?: { full_name?: string } } } } };
type RdmUser = { id: string; attributes: { full_name: string; date_registered?: string; employment?: Array<{ institution?: string }> } };

async function rdmRequest<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  const base = (process.env.RDM_API_BASE ?? 'https://api.rdm.nii.ac.jp/v2').replace(/\/+$/, '');
  const url = `${base}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.api+json', ...(body ? { 'Content-Type': 'application/vnd.api+json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new CliError(`RDM に接続できません / Cannot reach RDM at ${base} (${(err as Error).message})`, EXIT.network);
  }
  const text = await res.text();
  let data: { errors?: Array<{ detail?: string }> } = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* keep empty */
  }
  if (res.status >= 300) {
    const detail = data.errors?.[0]?.detail ?? text.slice(0, 200);
    const code = res.status === 401 || res.status === 403 ? EXIT.auth : res.status === 404 ? EXIT.notFound : res.status === 409 ? EXIT.conflict : res.status === 400 ? EXIT.invalid : EXIT.error;
    throw new CliError(`RDM がエラーを返しました / RDM answered ${res.status} for ${method} ${path}: ${detail}`, code);
  }
  return data as T;
}

function rdmToken(apiKey: string | null): string {
  if (!apiKey) {
    throw new CliError(
      'members には GakuNin RDM の個人用アクセストークンが必要です（HISREPO_API_KEY。scope は osf.full_read / osf.full_write）/ members needs a GakuNin RDM personal access token in HISREPO_API_KEY',
      EXIT.auth
    );
  }
  if (apiKey.startsWith('hisrepo_')) {
    throw new CliError(
      'HISREPO_API_KEY が HistAct の API キー（hisrepo_...）です。members は RDM を直接呼ぶので、RDM の個人用アクセストークンが必要です / HISREPO_API_KEY is a HistAct API key (hisrepo_...). members calls GakuNin RDM directly and needs an RDM personal access token (scopes osf.full_read, osf.full_write)',
      EXIT.auth
    );
  }
  return apiKey;
}

async function listContributors(token: string, project: string): Promise<RdmContributor[]> {
  const all: RdmContributor[] = [];
  let path: string | null = `/nodes/${enc(project)}/contributors/?page[size]=100`;
  const base = (process.env.RDM_API_BASE ?? 'https://api.rdm.nii.ac.jp/v2').replace(/\/+$/, '');
  for (let i = 0; path && i < 50; i++) {
    const res: { data: RdmContributor[]; links?: { next?: string | null } } = await rdmRequest(token, 'GET', path);
    all.push(...res.data);
    const next: string | null = res.links?.next ?? null;
    path = next ? next.replace(base, '') : null;
  }
  return all;
}

const userIdOf = (c: RdmContributor) => c.embeds?.users?.data?.id ?? c.id.split('-').pop() ?? c.id;

async function cmdMembers(apiKey: string | null, sub: string | undefined, pos: string[], opts: Opts) {
  const token = rdmToken(apiKey);
  switch (sub) {
    case 'list': {
      const project = need(pos, 0, 'project');
      const list = await listContributors(token, project);
      const rows = list.map((c) => ({ user: userIdOf(c), name: c.embeds?.users?.data?.attributes?.full_name ?? '', permission: c.attributes.permission, bibliographic: c.attributes.bibliographic }));
      out(opts, { project, members: rows }, () =>
        rows.length ? `${table(['USER', 'NAME', 'PERMISSION', 'BIBLIOGRAPHIC'], rows.map((r) => [r.user, r.name, r.permission, String(r.bibliographic)]))}\n(${rows.length} 人 / members)` : '(メンバーがいません / no members)'
      );
      break;
    }
    case 'find': {
      const name = need(pos, 0, 'name');
      const res = await rdmRequest<{ data: RdmUser[] }>(token, 'GET', `/users/?filter[full_name]=${enc(name)}`);
      const rows = res.data.map((u) => ({
        id: u.id,
        full_name: u.attributes.full_name,
        date_registered: u.attributes.date_registered ?? null,
        institutions: (u.attributes.employment ?? []).map((e) => e.institution).filter((x): x is string => Boolean(x)),
      }));
      out(opts, { query: name, users: rows }, () =>
        rows.length
          ? `${table(['ID', 'NAME', 'REGISTERED', 'INSTITUTIONS'], rows.map((r) => [r.id, r.full_name, r.date_registered?.slice(0, 10), r.institutions.join('; ')]))}\n(${rows.length} 件。同名の別アカウントは登録日と所属で見分けます / same name, several accounts: tell them apart by registration date and institution)`
          : '(見つかりません / no users found)'
      );
      break;
    }
    case 'add': {
      const project = need(pos, 0, 'project');
      const uid = need(pos, 1, 'rdm-user-id');
      const permission = opts.permission ?? 'write';
      if (!['read', 'write', 'admin'].includes(permission)) throw usage('--permission は read / write / admin です / --permission must be read, write or admin');
      const list = await listContributors(token, project);
      const existing = list.find((c) => userIdOf(c) === uid);
      if (existing) {
        out(opts, { project, user: uid, added: false, alreadyMember: true, permission: existing.attributes.permission }, () => `すでにメンバーです（${existing.attributes.permission}）。何もしませんでした / already a member (${existing.attributes.permission}); nothing done`);
        break;
      }
      if (opts['dry-run']) {
        out(opts, { project, user: uid, permission, added: false, dryRun: true }, () => `（試行）追加します / would add ${uid} to ${project} as ${permission}（--dry-run: 何も送っていません）`);
        break;
      }
      await rdmRequest(token, 'POST', `/nodes/${enc(project)}/contributors/`, {
        data: { type: 'contributors', attributes: { bibliographic: true, permission }, relationships: { users: { data: { type: 'users', id: uid } } } },
      });
      out(opts, { project, user: uid, permission, added: true }, () => `追加しました / added ${uid} to ${project} as ${permission}（RDM から本人にメールが届くことがあります / RDM may email them）`);
      break;
    }
    default:
      throw usage(`members のサブコマンドが不明です / unknown subcommand: ${sub ?? '(none)'}`);
  }
}

// ---------------------------------------------------------------------------
// Files (GakuNin RDM) and attachments
// ---------------------------------------------------------------------------

const ASSOCIATED_MEDIA = 'http://schema.org/associatedMedia';

type RdmFile = { id: string; attributes: { name: string; kind: string; size?: number | null; date_modified?: string | null }; links?: { html?: string } };
type Attachment = { id: string | null; uri: string; name: string; contentUrl: string | null; encodingFormat: string | null; contentSize: number | null; fileId: string | null };

async function cmdFiles(client: Client, sub: string | undefined, pos: string[], opts: Opts) {
  if (sub === 'delete') {
    const project = need(pos, 0, 'project');
    const fileId = need(pos, 1, 'fileId');
    const res = await client.request<{ deleted: { fileId: string; name: string | null }; detachedFrom: string[] }>(
      'DELETE',
      `api/projects/${enc(project)}/files/${enc(fileId)}`,
      { query: { force: opts.force ? '1' : undefined } }
    );
    return out(opts, res.data, () =>
      `GakuNin RDM から削除しました / deleted: ${res.data.deleted.name ?? res.data.deleted.fileId}` +
      (res.data.detachedFrom.length ? `\n添付を外した記録 / detached from: ${res.data.detachedFrom.join(', ')}` : '')
    );
  }
  if (sub !== 'list') throw usage(`files のサブコマンドが不明です / unknown subcommand: ${sub ?? '(none)'}`);
  const project = need(pos, 0, 'project');
  const storage = opts.storage ?? 'osfstorage';
  const res = await client.request<{ data: RdmFile[] }>('GET', `api/projects/${enc(project)}/storage/${enc(storage)}`, { query: { fid: opts.folder } });
  const rows = res.data.data ?? [];
  return out(opts, res.data, () =>
    rows.length
      ? `${table(
          ['FILE ID', 'KIND', 'NAME', 'SIZE', 'MODIFIED'],
          rows.map((f) => [f.id, f.attributes.kind, f.attributes.name, f.attributes.size ?? '', f.attributes.date_modified?.slice(0, 19) ?? ''])
        )}\n(${rows.length} 件。フォルダの中は --folder <FILE ID>)`
      : '(0 件 / empty folder)'
  );
}

async function cmdAttachments(client: Client, pos: string[], opts: Opts) {
  const project = need(pos, 0, 'project');
  const id = need(pos, 1, 'resourceId');
  const res = await client.request<{ data: Attachment[] }>('GET', `api/projects/${enc(project)}/attachments`, { query: { resourceId: id } });
  const rows = res.data.data ?? [];
  return out(opts, res.data, () =>
    rows.length
      ? table(['MEDIA ID', 'NAME', 'TYPE', 'BYTES', 'RDM'], rows.map((a) => [a.id ?? a.uri, a.name, a.encodingFormat, a.contentSize, a.contentUrl]))
      : '(添付ファイルなし / no attachments)'
  );
}

/** attach / detach: PUT schema:associatedMedia keeping the other values. */
async function cmdLinkMedia(client: Client, mode: 'attach' | 'detach', pos: string[], opts: Opts) {
  const project = need(pos, 0, 'project');
  const id = need(pos, 1, 'resourceId');
  if (!opts.media?.length) throw usage('--media <メディアのリソース ID か IRI> が必要です / --media is required');
  const base = `api/projects/${enc(project)}/resources`;
  const mediaUris: string[] = [];
  for (const m of opts.media) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(m)) mediaUris.push(expandIri(m));
    else mediaUris.push((await client.request<{ resource: Resource }>('GET', `${base}/${enc(m)}`)).data.resource.uri);
  }
  const path = `${base}/${enc(id)}`;
  const current = (await client.request<{ resource: Resource }>('GET', path)).data.resource;
  const before = (current.props[ASSOCIATED_MEDIA] ?? []).filter((t) => t.type === 'uri').map((t) => t.value);
  const after = mode === 'attach' ? [...before, ...mediaUris.filter((u, i) => !before.includes(u) && mediaUris.indexOf(u) === i)] : before.filter((u) => !mediaUris.includes(u));
  if (after.length === before.length && after.every((u, i) => u === before[i])) {
    return out(opts, { resource: current, changed: false }, () => `変更はありません / nothing to change (${before.length} 件添付済み)`);
  }
  const res = await client.request<{ resource: Resource }>('PUT', path, {
    json: { version: toInt(opts.version, 'version') ?? current.version, values: { [ASSOCIATED_MEDIA]: after.map((value) => ({ value, type: 'uri' })) } },
  });
  return out(opts, { resource: res.data.resource, changed: true }, () =>
    `${mode === 'attach' ? '添付しました / attached' : '外しました / detached（RDM のファイルは消えません）'}: ${after.length} 件が添付されています\n${resourceDetail(res.data.resource)}`
  );
}

async function main(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (err) {
    throw usage((err as Error).message);
  }
  const opts = parsed.values as Opts;
  const [cmd, ...rest] = parsed.positionals;

  if (opts.help || !cmd || cmd === 'help') {
    process.stdout.write(HELP);
    return cmd || opts.help ? EXIT.ok : EXIT.usage;
  }
  if (opts['api-key'] !== undefined) {
    throw usage(
      'API キーをコマンド引数で渡すとシェル履歴に残るため受け付けません。HISREPO_API_KEY / HISREPO_API_KEY_OP / --api-key-stdin を使ってください。\n' +
        'Passing the key as an argument is refused (shell history). Use HISREPO_API_KEY, HISREPO_API_KEY_OP or --api-key-stdin.'
    );
  }
  if (cmd === 'prefixes') {
    process.stdout.write(`${prefixList().join('\n')}\n`);
    return EXIT.ok;
  }

  const apiKey = await resolveApiKey(Boolean(opts['api-key-stdin']));
  const client = new Client({ baseUrl: opts.url ?? process.env.HISREPO_URL ?? 'http://localhost:8787', apiKey });

  switch (cmd) {
    case 'me': {
      const res = await client.request<{ user: { id: string; name: string | null; authMethod: string }; projects: Array<{ id: string; title?: string | null; permissions?: string[] }> }>('GET', 'api/me');
      out(opts, res.data, () =>
        [
          `user: ${res.data.user?.id} ${res.data.user?.name ?? ''} (${res.data.user?.authMethod ?? ''})`,
          table(['PROJECT', 'TITLE', 'PERMISSIONS'], (res.data.projects ?? []).map((p) => [p.id, p.title, p.permissions?.join(',')])),
        ].join('\n')
      );
      break;
    }
    case 'projects': {
      if (rest[0] === 'create') {
        const title = need(rest, 1, 'title');
        const res = await client.request<{ project: { id: string; title: string; rdmUrl: string; histactUrl: string }; standardProfiles: { created: number } }>(
          'POST',
          'api/projects',
          { json: { title, description: opts.description, standardProfiles: !opts['no-standard'] } }
        );
        out(opts, res.data, () => {
          const p = res.data.project;
          return `作りました / created: ${p.id}  ${p.title}\n  RDM:     ${p.rdmUrl}\n  HistAct: ${p.histactUrl}\n  標準の入力項目: ${res.data.standardProfiles.created} 件`;
        });
        break;
      }
      if (rest[0] && rest[0] !== 'list') throw usage(`projects のサブコマンドが不明です: ${rest[0]}`);
      const res = await client.request<{ data: Array<{ id: string; title?: string | null; permissions?: string[] }> }>('GET', 'api/projects');
      out(opts, res.data, () => table(['ID', 'TITLE', 'PERMISSIONS'], (res.data.data ?? []).map((p) => [p.id, p.title, p.permissions?.join(',')])));
      break;
    }
    case 'resources':
    case 'r':
      await cmdResources(client, rest[0], rest.slice(1), opts);
      break;
    case 'profiles':
      await cmdProfiles(client, rest[0], rest.slice(1), opts);
      break;
    case 'classes': {
      const project = need(rest, 0, 'project');
      const res = await client.request<{ data: Array<{ uri: string; label?: string | null }> }>('GET', `api/projects/${enc(project)}/classes`, { query: { kind: opts.kind } });
      out(opts, res.data, () => table(['CLASS', 'LABEL'], (res.data.data ?? []).map((c) => [compactIri(c.uri), c.label])));
      break;
    }
    case 'rdf':
      await cmdRdf(client, rest[0], rest.slice(1), opts);
      break;
    case 'excel':
      await cmdExcel(client, rest[0], rest.slice(1), opts);
      break;
    case 'members':
      await cmdMembers(apiKey, rest[0], rest.slice(1), opts);
      break;
    case 'trash': {
      if (rest[0] !== 'list') throw usage(`trash のサブコマンドが不明です / unknown subcommand: ${rest[0] ?? '(none)'}`);
      const project = need(rest, 1, 'project');
      const res = await client.request<{ data: Array<{ id: string; kind: string; displayLabel: string; deletedAt: string; deletedBy: string | null; version: number }>; count: number }>(
        'GET',
        `api/projects/${enc(project)}/trash`,
        { query: { kind: opts.kind, limit: opts.limit, offset: opts.offset } }
      );
      out(opts, res.data, () =>
        res.data.data.length
          ? `${table(['ID', 'KIND', 'TITLE', 'DELETED AT', 'BY', 'VERSION'], res.data.data.map((r) => [r.id, r.kind, r.displayLabel, r.deletedAt, r.deletedBy, r.version]))}\n(${res.data.count} 件 / total) 元に戻す / restore: hisrepo api POST /api/projects/${project}/resources/<id>/restore --data '{"version":N}'`
          : '(削除した記録はありません / no deleted records)'
      );
      break;
    }
    case 'search': {
      const project = need(rest, 0, 'project');
      const q = need(rest, 1, 'q');
      const res = await client.request<{ data: Resource[] }>('GET', `api/projects/${enc(project)}/search`, {
        query: { q, kind: opts.kind, type: opts.type?.[0] ? expandIri(opts.type[0]) : undefined, limit: opts.limit, offset: opts.offset },
      });
      out(opts, res.data, () => resourceTable(res.data.data ?? []));
      break;
    }
    case 'stats': {
      const project = need(rest, 0, 'project');
      const res = await client.request<Record<string, unknown>>('GET', `api/projects/${enc(project)}/stats`);
      out(opts, res.data, () =>
        table(['KEY', 'VALUE'], Object.entries(res.data).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)]), 120)
      );
      break;
    }
    case 'files':
      await cmdFiles(client, rest[0], rest.slice(1), opts);
      break;
    case 'attachments':
      await cmdAttachments(client, rest, opts);
      break;
    case 'attach':
    case 'detach':
      await cmdLinkMedia(client, cmd, rest, opts);
      break;
    case 'api':
      await cmdApi(client, rest, opts);
      break;
    default:
      throw usage(`不明なコマンドです / unknown command: ${cmd}`);
  }
  return EXIT.ok;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    if (err instanceof CliError) {
      process.stderr.write(`hisrepo: ${err.message}\n`);
      process.exitCode = err.exitCode;
    } else {
      process.stderr.write(`hisrepo: ${(err as Error)?.stack ?? String(err)}\n`);
      process.exitCode = EXIT.error;
    }
  });
