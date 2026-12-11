/**
 * End-to-end test of file attachments against a RUNNING demo app + mock RDM.
 * LOCAL ONLY — never point this at real GakuNin RDM.
 *
 * Prerequisites (this script starts nothing itself):
 *   DEMO_PROJECT_ID=zzfile npm run -s demo:reset
 *   DEMO_PROJECT_ID=zzfile MOCK_RDM_PORT=4031 npm run demo:rdm
 *   WORKER_PORT=3401 MOCK_RDM_PORT=4031 npm run demo:app
 *
 * Usage:
 *   HISREPO_URL=http://localhost:3401 npx tsx scripts/dev/test-attachments.ts [project]
 *   HISREPO_API_KEY=$(npm run -s dev:key -- zzfile) … also checks the API-key paths (403 on RDM calls, CLI attach/detach).
 *
 * Flow: upload (session) → duplicate name → register (201) → again (200, same) → folder (400)
 *       → link to a PrimarySource → list → RDF export has schema:associatedMedia
 *       → [API key: register 403, CLI attach/detach] → unlink → list empty, MediaObject and RDM file kept.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const BASE = (process.env.HISREPO_URL ?? 'http://localhost:3401').replace(/\/+$/, '');
const PROJECT = process.argv[2] ?? 'zzfile';
const API_KEY = process.env.HISREPO_API_KEY?.trim() || null;
if (!/^zz/.test(PROJECT)) throw new Error(`refusing non-test project ${PROJECT} (ids must start with zz)`);
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error(`refusing non-local URL ${BASE}`);

const SCHEMA = 'http://schema.org/';
const ASSOCIATED_MEDIA = `${SCHEMA}associatedMedia`;
const PRIMARY_SOURCE = 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#PrimarySource';

const cookie = `histact_session=${execFileSync(join(ROOT, 'node_modules/.bin/tsx'), [join(ROOT, 'scripts/demo/session-cookie.ts')], {
  encoding: 'utf8',
}).trim()}`;

let pass = 0;
const failures: string[] = [];
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    pass++;
    console.log(`  PASS ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`}`);
  }
}

type Res<T = any> = { status: number; body: T; text: string }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function api<T = any>(method: string, path: string, init: { json?: unknown; form?: FormData; auth?: 'session' | 'key' | 'none' } = {}): Promise<Res<T>> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const headers: Record<string, string> = {};
  const auth = init.auth ?? 'session';
  if (auth === 'session') headers.Cookie = cookie;
  if (auth === 'key' && API_KEY) headers.Authorization = `Bearer ${API_KEY}`;
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.json);
  } else if (init.form) body = init.form;
  const res = await fetch(`${BASE}${path}`, { method, headers, body, redirect: 'manual' });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, body: parsed as T, text };
}

/** 1x1 PNG. */
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cfc0f01f0005fe02fea7d6a4a60000000049454e44ae426082', 'hex');

async function main() {
  const p = `/api/projects/${PROJECT}`;
  console.log(`HISREPO_URL=${BASE} project=${PROJECT}${API_KEY ? ' (+API key checks)' : ''}`);

  const openapi = await api('GET', '/api/openapi.json', { auth: 'none' });
  check('openapi documents /attachments', openapi.status === 200 && `${p}/attachments`.replace(PROJECT, '{id}') in (openapi.body.paths ?? {}));

  // 1. Upload from "the computer" through the app (session).
  const name = `test-attach-${Date.now()}.png`;
  const form = () => {
    const f = new FormData();
    f.append('file', new Blob([PNG], { type: 'image/png' }), name);
    return f;
  };
  const up = await api('POST', `${p}/storage/osfstorage/upload`, { form: form() });
  const rawId: string | undefined = up.body?.data?.id;
  check('upload → 200 with data.id', up.status === 200 && typeof rawId === 'string', up.text);
  if (!rawId) throw new Error('upload failed; is the mock RDM running and RDM_API_BASE pointing at it?');
  const fileId = rawId.split('/').pop()!;

  const dup = await api('POST', `${p}/storage/osfstorage/upload`, { form: form() });
  check('same name again → 409 conflict with upstreamStatus 409', dup.status === 409 && dup.body?.upstreamStatus === 409, dup.text);

  // 2. Register (find-or-create the MediaObject).
  const reg1 = await api('POST', `${p}/attachments`, { json: { fileId: rawId } });
  check('register (osfstorage/<id> form) → 201 created', reg1.status === 201 && reg1.body?.created === true, reg1.text);
  const media = reg1.body?.resource;
  const props = media?.props ?? {};
  check('MediaObject type and kind entity', media?.types?.includes(`${SCHEMA}MediaObject`) && media?.kind === 'entity', media);
  check('schema:name / rdfs:label = file name', props[`${SCHEMA}name`]?.[0]?.value === name && media?.label === name, props);
  check('schema:contentUrl is the RDM page (uri)', props[`${SCHEMA}contentUrl`]?.[0]?.type === 'uri' && props[`${SCHEMA}contentUrl`][0].value.endsWith(`/files/osfstorage/${fileId}`), props);
  check('schema:encodingFormat image/png', props[`${SCHEMA}encodingFormat`]?.[0]?.value === 'image/png', props);
  check('schema:contentSize xsd:integer', props[`${SCHEMA}contentSize`]?.[0]?.value === String(PNG.length) && props[`${SCHEMA}contentSize`][0].datatype === 'http://www.w3.org/2001/XMLSchema#integer', props);
  check('dcterms:identifier = RDM file id', props['http://purl.org/dc/terms/identifier']?.[0]?.value === fileId, props);
  check('schema:isPartOf = project IRI', props[`${SCHEMA}isPartOf`]?.[0]?.value === `https://api.rdm.nii.ac.jp/v2/nodes/${PROJECT}/`, props);
  check('schema:dateModified present', !!props[`${SCHEMA}dateModified`]?.[0]?.value, props);

  const reg2 = await api('POST', `${p}/attachments`, { json: { fileId } });
  check('register again → 200, same resource (idempotent)', reg2.status === 200 && reg2.body?.created === false && reg2.body?.resource?.id === media.id, reg2.text);
  const race = new FormData();
  race.append('file', new Blob(['race'], { type: 'text/plain' }), `test-race-${Date.now()}.txt`);
  const raceId = (await api('POST', `${p}/storage/osfstorage/upload`, { form: race })).body?.data?.id;
  const parallel = await Promise.all([1, 2, 3].map(() => api('POST', `${p}/attachments`, { json: { fileId: raceId } })));
  check(
    'parallel registers of a new file → one 201, all the same resource',
    parallel.filter((r) => r.status === 201).length === 1 && new Set(parallel.map((r) => r.body?.resource?.id)).size === 1,
    parallel.map((r) => r.status)
  );

  const root = await api('GET', `${p}/storage/osfstorage`);
  const folder = (root.body?.data ?? []).find((f: { attributes: { kind: string } }) => f.attributes.kind === 'folder');
  if (folder) {
    const regFolder = await api('POST', `${p}/attachments`, { json: { fileId: folder.id } });
    check('register a folder → 400 not_a_file', regFolder.status === 400 && regFolder.body?.code === 'not_a_file', regFolder.text);
  }
  const missing = await api('POST', `${p}/attachments`, { json: {} });
  check('register without fileId → 400', missing.status === 400, missing.text);
  const anon = await api('POST', `${p}/attachments`, { json: { fileId }, auth: 'none' });
  check('register without login → 401', anon.status === 401, anon.text);

  // 3. Link to a PrimarySource with the normal resources PUT.
  const sources = await api('GET', `${p}/resources?type=${encodeURIComponent(PRIMARY_SOURCE)}`);
  const source = sources.body?.data?.[0];
  check('demo PrimarySource exists', !!source, sources.text);
  if (!source) throw new Error('no PrimarySource; run DEMO_PROJECT_ID=zzfile npm run -s demo:reset');
  const existing: string[] = (source.props[ASSOCIATED_MEDIA] ?? []).map((t: { value: string }) => t.value);
  const put = await api('PUT', `${p}/resources/${source.id}`, {
    json: { version: source.version, values: { [ASSOCIATED_MEDIA]: [...existing, media.uri].map((value) => ({ value, type: 'uri' })) } },
  });
  check('link via PUT schema:associatedMedia → 200', put.status === 200, put.text);
  const linked = put.body?.resource;
  check('other values kept (label unchanged)', linked?.label === source.label, { before: source.label, after: linked?.label });

  const anonList = await api('GET', `${p}/attachments?resourceId=${source.id}`, { auth: 'none' });
  check('GET attachments of a private project without login → 401 unauthorized', anonList.status === 401 && anonList.body?.code === 'unauthorized', anonList.text);
  const list = await api('GET', `${p}/attachments?resourceId=${source.id}`);
  const item = list.body?.data?.find((a: { uri: string }) => a.uri === media.uri);
  check('GET attachments lists the file', list.status === 200 && !!item && item.name === name && item.contentSize === PNG.length && item.fileId === fileId && item.id === media.id, list.text);
  const noRes = await api('GET', `${p}/attachments?resourceId=00000000-0000-4000-8000-000000000000`);
  check('GET attachments of unknown record → 404', noRes.status === 404, noRes.text);

  const ttl = await api('GET', `${p}/rdf/export?format=turtle`);
  check('RDF export has schema:associatedMedia', ttl.status === 200 && /associatedMedia/.test(ttl.text) && ttl.text.includes(media.uri), ttl.text.slice(0, 300));
  check('RDF export has schema:MediaObject and contentUrl', /MediaObject/.test(ttl.text) && /contentUrl/.test(ttl.text));

  // 4. API key: RDM calls refused, linking allowed (CLI).
  if (API_KEY) {
    const keyReg = await api('POST', `${p}/attachments`, { json: { fileId }, auth: 'key' });
    check('API key: register → 403 rdm_token_required', keyReg.status === 403 && keyReg.body?.code === 'rdm_token_required', keyReg.text);
    const txt = (root.body?.data ?? []).find((f: { attributes: { kind: string; name: string } }) => f.attributes.kind === 'file' && f.attributes.name.endsWith('.txt'));
    if (txt) {
      const reg = await api('POST', `${p}/attachments`, { json: { fileId: txt.id } });
      const cli = (args: string[]) => {
        try {
          return { code: 0, out: execFileSync(join(ROOT, 'node_modules/.bin/tsx'), [join(ROOT, 'cli/hisrepo.ts'), ...args], { env: { ...process.env, HISREPO_URL: BASE, HISREPO_API_KEY: API_KEY }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
        } catch (err) {
          const e = err as { status?: number; stdout?: string; stderr?: string };
          return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
        }
      };
      const a = cli(['attach', PROJECT, source.id, '--media', reg.body.resource.id, '--json']);
      const after = JSON.parse(a.code === 0 ? a.out : '{}')?.resource?.props?.[ASSOCIATED_MEDIA]?.map((t: { value: string }) => t.value) ?? [];
      check('CLI attach (API key) adds and keeps existing', a.code === 0 && after.includes(media.uri) && after.includes(reg.body.resource.uri), a.out);
      const again = cli(['attach', PROJECT, source.id, '--media', reg.body.resource.uri]);
      check('CLI attach again → nothing to change', again.code === 0 && /変更はありません/.test(again.out), again.out);
      const listed = cli(['attachments', PROJECT, source.id]);
      check('CLI attachments lists 2 files', listed.code === 0 && listed.out.includes(name) && listed.out.includes(txt.attributes.name), listed.out);
      const d = cli(['detach', PROJECT, source.id, '--media', reg.body.resource.id, '--json']);
      const afterD = JSON.parse(d.code === 0 ? d.out : '{}')?.resource?.props?.[ASSOCIATED_MEDIA]?.map((t: { value: string }) => t.value) ?? [];
      check('CLI detach removes only that file', d.code === 0 && afterD.includes(media.uri) && !afterD.includes(reg.body.resource.uri), d.out);
      const fl = cli(['files', 'list', PROJECT]);
      check('CLI files list with API key → exit 3 and explains browser login', fl.code === 3 && /ブラウザ/.test(fl.out) && /rdm_token_required/.test(fl.out), fl.out);
    }
  }

  // 5. Unlink (keeps other values; never deletes the MediaObject or the RDM file).
  const cur = (await api('GET', `${p}/resources/${source.id}`)).body.resource;
  const rest = (cur.props[ASSOCIATED_MEDIA] ?? []).map((t: { value: string }) => t.value).filter((u: string) => u !== media.uri);
  const unlink = await api('PUT', `${p}/resources/${source.id}`, { json: { version: cur.version, values: { [ASSOCIATED_MEDIA]: rest } } });
  check('unlink via PUT → 200', unlink.status === 200 && !(unlink.body?.resource?.props?.[ASSOCIATED_MEDIA] ?? []).some((t: { value: string }) => t.value === media.uri), unlink.text);
  const list2 = await api('GET', `${p}/attachments?resourceId=${source.id}`);
  check('GET attachments no longer lists it', list2.status === 200 && !list2.body.data.some((a: { uri: string }) => a.uri === media.uri), list2.text);
  const ttl2 = await api('GET', `${p}/rdf/export?format=ntriples`);
  check('RDF export no longer links the record to it', !ttl2.text.split('\n').some((l) => l.includes(`<${source.uri}>`) && l.includes(ASSOCIATED_MEDIA) && l.includes(media.uri)));
  const mediaStill = await api('GET', `${p}/resources/${media.id}`);
  check('MediaObject resource still exists', mediaStill.status === 200);
  const rdmStill = await api('GET', `${p}/files/${fileId}`);
  check('RDM file still exists', rdmStill.status === 200 && rdmStill.body?.data?.attributes?.name === name, rdmStill.text);

  console.log(`\n${pass} passed, ${failures.length} failed${failures.length ? `:\n  - ${failures.join('\n  - ')}` : ''}`);
  process.exitCode = failures.length ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
