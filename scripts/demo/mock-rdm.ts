/**
 * DEMO / LOCAL ONLY. A tiny stand-in for the GakuNin RDM API so the app can
 * be driven end-to-end (screenshots, manual, videos, E2E) without a real
 * account. Serves one fictional project.
 *
 *   tsx scripts/demo/mock-rdm.ts        # listens on 127.0.0.1:4010
 *   DEMO_PROJECT_ID=zz MOCK_RDM_PORT=4011 tsx scripts/demo/mock-rdm.ts   # another project / port
 *   npm run worker:dev
 *
 * Files: an in-memory osfstorage (lost on restart), seeded with fictional files.
 * Shapes follow the OSF v2 API and WaterButler v1 as consumed by src/lib/rdm/client.ts:
 *   GET  /v2/nodes/<p>/files/                       providers (links.upload)
 *   GET  /v2/nodes/<p>/files/osfstorage/[<folder>/] children
 *   GET  /v2/files/<id>/                            file / folder detail (links.html, download, upload)
 *   PUT  /wb/v1/resources/<p>/providers/osfstorage/[<folder>]?kind=file&name=…   upload (409 on same name)
 *   GET  /wb/v1/resources/<p>/providers/osfstorage/<id>                           download
 * MOCK_NEW_PROJECT_ID=zzname: the id the first POST /v2/nodes/ (project creation) answers with.
 * Members: for projects created through the mock (id zz…) GET/POST /v2/nodes/<p>/contributors/ keep members in memory;
 *   GET /v2/users/?filter[full_name]= searches a fixed list (zzu01 and zzu02 share a name).
 * MOCK_RDM_EMPTY=1 starts with no files. DEMO_PROJECT_TITLE=<title> renames the project (default 近世村落文書の調査（デモ）). DEMO_PROJECT_DESCRIPTION=<text> replaces its description.
 *
 * Downloads carry a Content-Type guessed from the extension (application/octet-stream when unknown)
 * and need a member's token like everything else. Test hooks, chosen by file name (never seeded):
 *   *.redirect-rdm.<ext>       download answers 302 to the same host (?direct=1), like WaterButler → storage on RDM
 *   *.redirect-external.<ext>  download answers 302 to http://localhost:<port>/external/<id> (NOT an RDM host)
 *   other-project-*            the file record says it belongs to project `<DEMO_PROJECT_ID>other`
 *
 * Read-access testing (all optional; defaults keep the old behaviour):
 *   MOCK_PUBLIC=1                   the demo project is public
 *   MOCK_PUBLIC_PROJECT_ID=zzpub1   also serve a second, public project nobody here is a member of
 *   Like real RDM: no token -> 401, except GET /v2/nodes/<public project>/ (served with
 *   current_user_permissions: []). `Bearer outsider-token` is a signed-in user who is not a
 *   contributor: private nodes -> 403, public nodes -> permissions []. `Bearer expired-token` -> 401.
 *   Any other Bearer token is the demo user (member with admin).
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { deflateSync } from 'node:zlib';

const PORT = Number(process.env.MOCK_RDM_PORT ?? 4010);
const createdNodes = new Map<string, Record<string, unknown>>();
let newProjectId: string | undefined = process.env.MOCK_NEW_PROJECT_ID;
export const DEMO_PROJECT_ID = process.env.DEMO_PROJECT_ID ?? 'demo1';
export const DEMO_USER = { id: 'demouser', name: '史料 花子' };

const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = `${ORIGIN}/v2`;
const WB = `${ORIGIN}/wb/v1/resources/${DEMO_PROJECT_ID}/providers/osfstorage`;

const now = '2026-09-01T09:00:00.000000Z';
if (process.env.MOCK_JDH_CASES === '1') {
  const jdhSeed = [
    { id: 'zzjdh001', title: 'JDH: Inscriptions as data (Latin epigraphy)' },
    { id: 'zzjdhjpm', title: 'JDH: Jin Ping Mei (Textual & network analysis)' },
    { id: 'zzjdhlux', title: 'JDH: Shell companies in Luxembourg' },
    { id: 'zzjdhsenate', title: 'JDH: Senatorial Worlds (Roman Senate)' },
  ];
  for (const item of jdhSeed) {
    createdNodes.set(item.id, {
      id: item.id,
      type: 'nodes',
      attributes: {
        title: item.title,
        description: 'Journal of Digital History case study (local demo).',
        category: 'project',
        date_created: now,
        date_modified: now,
        public: false,
        tags: ['JDH', 'デモ'],
        current_user_can_comment: true,
        current_user_permissions: ['read', 'write', 'admin'],
      },
      relationships: {},
      links: { self: `${API}/nodes/${item.id}/`, html: `${ORIGIN}/${item.id}/` },
    });
  }
}
const DEMO_PUBLIC = process.env.MOCK_PUBLIC === '1';
const PUBLIC_PROJECT_ID = process.env.MOCK_PUBLIC_PROJECT_ID || null;
const OUTSIDER_TOKEN = 'outsider-token';
const EXPIRED_TOKEN = 'expired-token';
const OUTSIDER = { id: 'outsider', name: '部外 太郎' };
const node = {
  id: DEMO_PROJECT_ID,
  type: 'nodes',
  attributes: {
    title: process.env.DEMO_PROJECT_TITLE || '近世村落文書の調査（デモ）',
    description: process.env.DEMO_PROJECT_DESCRIPTION || 'HistAct の使い方を説明するための架空のプロジェクトです。',
    category: 'project',
    date_created: now,
    date_modified: now,
    public: DEMO_PUBLIC,
    tags: ['デモ'],
    current_user_can_comment: true,
    current_user_permissions: ['read', 'write', 'admin'],
  },
  relationships: {},
  links: { self: `${API}/nodes/${DEMO_PROJECT_ID}/`, html: `${ORIGIN}/${DEMO_PROJECT_ID}/` },
};

/** A node as seen by someone who is not a contributor (anonymous or outsider). */
const asVisitor = <T extends { attributes: object }>(n: T): T => ({
  ...n,
  attributes: { ...n.attributes, current_user_can_comment: false, current_user_permissions: [] },
});

const publicNode = PUBLIC_PROJECT_ID
  ? asVisitor({
      ...node,
      id: PUBLIC_PROJECT_ID,
      attributes: { ...node.attributes, title: '公開されている架空の調査（デモ）', public: true },
      links: { self: `${API}/nodes/${PUBLIC_PROJECT_ID}/`, html: `${ORIGIN}/${PUBLIC_PROJECT_ID}/` },
    })
  : null;

const createdContributors = new Map<string, Array<Record<string, unknown>>>();
const MOCK_USERS = [
  { id: 'zzu01', full_name: '田中 一郎', date_registered: '2019-04-02T01:00:00.000000Z', employment: [{ institution: '架空大学 文学部', title: '', ongoing: true }] },
  { id: 'zzu02', full_name: '田中 一郎', date_registered: '2025-11-20T03:00:00.000000Z', employment: [] },
  { id: 'zzu03', full_name: '佐藤 花', date_registered: '2022-06-15T00:00:00.000000Z', employment: [{ institution: '架空研究所', title: '', ongoing: true }] },
];
const contributorOf = (pid: string, uid: string, name: string, permission: string, index: number, bibliographic = true) => ({
  id: `${pid}-${uid}`,
  type: 'contributors',
  attributes: { bibliographic, permission, index },
  embeds: { users: { data: { id: uid, attributes: { full_name: name } } } },
});

const contributors = {
  data: [
    {
      id: `${DEMO_PROJECT_ID}-${DEMO_USER.id}`,
      type: 'contributors',
      attributes: { bibliographic: true, permission: 'admin', index: 0 },
      embeds: { users: { data: { id: DEMO_USER.id, attributes: { full_name: DEMO_USER.name } } } },
    },
  ],
  meta: { total: 1, per_page: 10 },
};

// ---------------------------------------------------------------------------
// In-memory osfstorage
// ---------------------------------------------------------------------------

type Entry = { id: string; name: string; kind: 'file' | 'folder'; parent: string | null; bytes: Buffer; created: string; modified: string };
const entries = new Map<string, Entry>();
const newId = () => randomBytes(12).toString('hex');

function add(name: string, kind: Entry['kind'], parent: string | null, bytes = Buffer.alloc(0)): Entry {
  const at = new Date().toISOString().replace('Z', '000Z');
  const e: Entry = { id: newId(), name, kind, parent, bytes, created: at, modified: at };
  entries.set(e.id, e);
  return e;
}

function materialized(e: Entry): string {
  const parts: string[] = [];
  for (let cur: Entry | undefined = e; cur; cur = cur.parent ? entries.get(cur.parent) : undefined) parts.unshift(cur.name);
  return `/${parts.join('/')}${e.kind === 'folder' ? '/' : ''}`;
}

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  json: 'application/json',
};
const contentTypeOf = (name: string) => CONTENT_TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''] ?? 'application/octet-stream';
/** Project a file claims to belong to (test hook, see the header). */
const nodeOf = (e: Entry) => (e.name.startsWith('other-project-') ? `${DEMO_PROJECT_ID}other` : DEMO_PROJECT_ID);

/** v2 file record (GET /v2/files/<id>/ and listings). */
function fileRecord(e: Entry) {
  const wb = `${WB}/${e.id}${e.kind === 'folder' ? '/' : ''}`;
  return {
    id: e.id,
    type: 'files',
    attributes: {
      guid: null,
      checkout: null,
      name: e.name,
      kind: e.kind,
      path: `/${e.id}${e.kind === 'folder' ? '/' : ''}`,
      size: e.kind === 'file' ? e.bytes.length : null,
      provider: 'osfstorage',
      materialized_path: materialized(e),
      last_touched: null,
      date_modified: e.modified,
      date_created: e.created,
      extra: e.kind === 'file' ? { hashes: { md5: createHash('md5').update(e.bytes).digest('hex'), sha256: createHash('sha256').update(e.bytes).digest('hex') }, downloads: 0 } : {},
      tags: [],
      current_user_can_comment: true,
      current_version: 1,
    },
    relationships: {
      node: { links: { related: { href: `${API}/nodes/${nodeOf(e)}/`, meta: {} } }, data: { id: nodeOf(e), type: 'nodes' } },
      ...(e.kind === 'folder' ? { files: { links: { related: { href: `${API}/nodes/${DEMO_PROJECT_ID}/files/osfstorage/${e.id}/`, meta: {} } } } } : {}),
    },
    links: {
      info: `${API}/files/${e.id}/`,
      self: `${API}/files/${e.id}/`,
      move: wb,
      upload: wb,
      delete: wb,
      ...(e.kind === 'file' ? { download: wb, html: `${ORIGIN}/${DEMO_PROJECT_ID}/files/osfstorage/${e.id}` } : {}),
    },
  };
}

/** WaterButler v1 metadata (upload response). */
function wbRecord(e: Entry) {
  return {
    data: {
      id: `osfstorage/${e.id}`,
      type: 'files',
      attributes: {
        extra: { version: 1, downloads: 0, checkout: null, hashes: { md5: createHash('md5').update(e.bytes).digest('hex') } },
        kind: 'file',
        name: e.name,
        path: `/${e.id}`,
        provider: 'osfstorage',
        materialized: materialized(e),
        etag: createHash('sha256').update(e.id + e.modified).digest('hex'),
        contentType: null,
        modified: e.modified,
        modified_utc: e.modified,
        created_utc: e.created,
        size: e.bytes.length,
        sizeInt: e.bytes.length,
        resource: DEMO_PROJECT_ID,
      },
      links: { move: `${WB}/${e.id}`, upload: `${WB}/${e.id}?kind=file`, delete: `${WB}/${e.id}`, download: `${WB}/${e.id}` },
    },
  };
}

function listing(parent: string | null) {
  const data = [...entries.values()]
    .filter((e) => e.parent === parent)
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1))
    .map(fileRecord);
  return { data, links: { first: null, last: null, prev: null, next: null, meta: { total: data.length, per_page: 50 } }, meta: { total: data.length } };
}

/** Small PNG (vertical stripes, like lines of a document) without any image library. */
function demoPng(width = 120, height = 160): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      const ink = x % 16 > 11 && y > 12 && y < height - 12 && (y * 7 + x) % 23 > 4;
      const [r, g, b] = ink ? [70, 55, 40] : [236, 224, 196];
      raw.set([r, g, b], row + 1 + x * 3);
    }
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

if (process.env.MOCK_RDM_EMPTY !== '1') {
  const images = add('画像', 'folder', null);
  add('宗門人別改帳_天保5年_001.png', 'file', images.id, demoPng());
  add('翻刻_天保5年.txt', 'file', null, Buffer.from('宗門人別改帳（天保五年）\n一 高拾石 百姓 太郎兵衛\n（架空のデモ用翻刻です）\n'));
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/vnd.api+json' });
  res.end(JSON.stringify(body));
};
const notFound = (res: ServerResponse) => json(res, 404, { errors: [{ detail: 'Not found.' }] });

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', ORIGIN);
  const path = url.pathname;
  const token = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : null;
  // Stand-in for a non-RDM host (reached via *.redirect-external): serves the bytes to anyone, so a test notices if the app followed.
  const external = /^\/external\/([0-9a-f]{24})$/.exec(path);
  if (req.method === 'GET' && external) {
    const e = entries.get(external[1]);
    if (!e || e.kind !== 'file') return notFound(res);
    res.writeHead(200, { 'Content-Type': contentTypeOf(e.name), 'Content-Length': e.bytes.length, 'X-Mock-External': '1', 'X-Mock-Saw-Authorization': token ? '1' : '0' });
    return res.end(e.bytes);
  }
  const unauthenticated = () => json(res, 401, { errors: [{ detail: 'Authentication credentials were not provided.' }] });
  const forbidden = () => json(res, 403, { errors: [{ detail: 'You do not have permission to perform this action.' }] });
  if (token === EXPIRED_TOKEN) return json(res, 401, { errors: [{ detail: 'Invalid token.' }] });
  // Nodes readable without being a contributor (public ones), as anonymous / outsider see them.
  if (req.method === 'GET' && publicNode && path === `/v2/nodes/${publicNode.id}/`) return json(res, 200, { data: publicNode });
  if (!token || token === OUTSIDER_TOKEN) {
    if (req.method === 'GET' && path === `/v2/nodes/${DEMO_PROJECT_ID}/`) {
      return DEMO_PUBLIC ? json(res, 200, { data: asVisitor(node) }) : token ? forbidden() : unauthenticated();
    }
    if (!token) return unauthenticated();
    if (path === '/v2/users/me/') return json(res, 200, { data: { id: OUTSIDER.id, attributes: { full_name: OUTSIDER.name, email: null } } });
    if (path === '/v2/users/me/nodes/') return json(res, 200, { data: [], links: { next: null }, meta: { total: 0, per_page: 10 } });
    if (path.startsWith(`/v2/nodes/${DEMO_PROJECT_ID}/`) || path.startsWith('/v2/files/') || path.startsWith('/wb/')) return forbidden();
    return notFound(res);
  }
  if (path === '/v2/users/me/') return json(res, 200, { data: { id: DEMO_USER.id, attributes: { full_name: DEMO_USER.name, email: null } } });
  // Project creation (POST /api/projects): the new node is remembered and answered to GET /v2/nodes/<id>/ (and its
  // contributors) afterwards, so the permission check of later writes (rdf import …) works. It has no files.
  if (req.method === 'POST' && path === '/v2/nodes/') {
    const body = JSON.parse((await readBody(req)).toString() || '{}');
    const attrs = body?.data?.attributes ?? {};
    // MOCK_NEW_PROJECT_ID makes the first created project predictable (scripts and docs); later ones are random.
    const id = newProjectId ?? 'zz' + Math.random().toString(36).slice(2, 5);
    newProjectId = undefined;
    const created = {
      id,
      type: 'nodes',
      attributes: { title: attrs.title, description: attrs.description ?? '', category: 'project', public: false, date_created: now, date_modified: now, current_user_permissions: ['read', 'write', 'admin'] },
      links: { html: `https://rdm.example/${id}/` },
    };
    createdNodes.set(id, created);
    return json(res, 201, { data: created });
  }
  // Members of created (zz…) projects: kept in memory. GET lists them, POST adds one (409 when already a member).
  const createdPath = /^\/v2\/nodes\/(zz[a-z0-9]+)\/(contributors\/)?$/.exec(path);
  if (createdPath && createdNodes.has(createdPath[1])) {
    const pid = createdPath[1];
    if (createdPath[2]) {
      const list = (createdContributors.get(pid) ?? (createdContributors.set(pid, [contributorOf(pid, DEMO_USER.id, DEMO_USER.name, 'admin', 0)]), createdContributors.get(pid)!));
      if (req.method === 'GET') return json(res, 200, { data: list, links: { next: null }, meta: { total: list.length, per_page: 100 } });
      if (req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString() || '{}');
        const uid = body?.data?.relationships?.users?.data?.id as string | undefined;
        const attrs = body?.data?.attributes ?? {};
        const user = MOCK_USERS.find((u) => u.id === uid);
        if (!uid || !user) return json(res, 404, { errors: [{ detail: 'User not found.' }] });
        if (list.some((c) => (c.embeds as { users: { data: { id: string } } }).users.data.id === uid)) return json(res, 400, { errors: [{ detail: 'User is already a contributor.' }] });
        const c = contributorOf(pid, uid, user.full_name, attrs.permission ?? 'write', list.length, attrs.bibliographic !== false);
        list.push(c);
        return json(res, 201, { data: c });
      }
    } else if (req.method === 'GET') {
      return json(res, 200, { data: createdNodes.get(pid) });
    }
  }
  // User search: GET /v2/users/?filter[full_name]=<name> (contains match). Two accounts share the name 田中 一郎.
  if (req.method === 'GET' && path === '/v2/users/') {
    const q = url.searchParams.get('filter[full_name]') ?? '';
    const hits = MOCK_USERS.filter((u) => u.full_name.includes(q));
    return json(res, 200, { data: hits.map((u) => ({ id: u.id, type: 'users', attributes: { full_name: u.full_name, date_registered: u.date_registered, employment: u.employment } })), links: { next: null }, meta: { total: hits.length, per_page: 10 } });
  }
  if (path === '/v2/users/me/nodes/') {
    const all = [node, ...(process.env.MOCK_JDH_CASES === '1' ? [...createdNodes.values()] : [])];
    return json(res, 200, { data: all, links: { next: null }, meta: { total: all.length, per_page: 10 } });
  }
  if (path === `/v2/nodes/${DEMO_PROJECT_ID}/`) return json(res, 200, { data: node });
  if (path === `/v2/nodes/${DEMO_PROJECT_ID}/contributors/`) return json(res, 200, contributors);
  if (publicNode && path.startsWith(`/v2/nodes/${publicNode.id}/`)) return forbidden();
  if (path === `/v2/nodes/${DEMO_PROJECT_ID}/files/`) {
    return json(res, 200, {
      data: [
        {
          id: `${DEMO_PROJECT_ID}:osfstorage`,
          type: 'files',
          attributes: { name: 'osfstorage', kind: 'folder', node: DEMO_PROJECT_ID, path: '/', provider: 'osfstorage' },
          relationships: { files: { links: { related: { href: `${API}/nodes/${DEMO_PROJECT_ID}/files/osfstorage/` } } } },
          links: { upload: `${WB}/`, new_folder: `${WB}/?kind=folder`, storage_addons: `${API}/addons/?filter%5Bcategories%5D=storage` },
        },
      ],
      links: { first: null, last: null, prev: null, next: null },
    });
  }
  const folderList = new RegExp(`^/v2/nodes/${DEMO_PROJECT_ID}/files/osfstorage/(?:([0-9a-f]{24})/)?$`).exec(path);
  if (folderList) {
    const folderId = folderList[1] ?? null;
    if (folderId && entries.get(folderId)?.kind !== 'folder') return notFound(res);
    return json(res, 200, listing(folderId));
  }
  const detail = /^\/v2\/files\/([0-9a-f]{24})\/$/.exec(path);
  if (detail) {
    const e = entries.get(detail[1]);
    return e ? json(res, 200, { data: fileRecord(e) }) : notFound(res);
  }
  const wb = new RegExp(`^/wb/v1/resources/${DEMO_PROJECT_ID}/providers/osfstorage/(?:([0-9a-f]{24})/?)?$`).exec(path);
  if (wb) {
    const target = wb[1] ? entries.get(wb[1]) : null;
    if (wb[1] && !target) return notFound(res);
    if (req.method === 'GET') {
      if (!target || target.kind !== 'file') return json(res, 400, { message: 'Not a file' });
      if (url.searchParams.get('direct') !== '1') {
        if (/\.redirect-rdm\.[a-z0-9]+$/i.test(target.name)) {
          res.writeHead(302, { Location: `${WB}/${target.id}?direct=1` });
          return res.end();
        }
        if (/\.redirect-external\.[a-z0-9]+$/i.test(target.name)) {
          res.writeHead(302, { Location: `http://localhost:${PORT}/external/${target.id}` });
          return res.end();
        }
      }
      res.writeHead(200, { 'Content-Type': contentTypeOf(target.name), 'Content-Length': target.bytes.length, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(target.name)}` });
      return res.end(target.bytes);
    }
    if (req.method === 'PUT') {
      const body = await readBody(req);
      if (target?.kind === 'file') {
        // New version of an existing file.
        target.bytes = body;
        target.modified = new Date().toISOString().replace('Z', '000Z');
        return json(res, 200, wbRecord(target));
      }
      const name = url.searchParams.get('name');
      if (url.searchParams.get('kind') !== 'file' || !name) return json(res, 400, { code: 400, message: 'kind=file and name are required' });
      const parent = target?.id ?? null;
      if ([...entries.values()].some((e) => e.parent === parent && e.name === name)) {
        return json(res, 409, { code: 409, message: `Conflict: ${name} already exists` });
      }
      return json(res, 201, wbRecord(add(name, 'file', parent, body)));
    }
    if (req.method === 'DELETE') {
      if (!target) return json(res, 400, { message: 'Cannot delete the provider root' });
      const drop = (id: string) => {
        for (const e of [...entries.values()]) if (e.parent === id) drop(e.id);
        entries.delete(id);
      };
      drop(target.id);
      res.writeHead(204);
      return res.end();
    }
    return json(res, 405, { message: 'Method not allowed' });
  }
  return notFound(res);
}).listen(PORT, '127.0.0.1', () => console.log(`mock RDM on ${API} (${entries.size} files/folders in osfstorage)`));
