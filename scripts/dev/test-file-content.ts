/**
 * End-to-end test of file previews (GET /api/projects/:id/files/:fileId/content)
 * against a RUNNING demo app + mock RDM. LOCAL ONLY — never point this at real GakuNin RDM.
 *
 * Prerequisites (this script starts nothing itself):
 *   DEMO_PROJECT_ID=zzimg npm run -s demo:reset
 *   DEMO_PROJECT_ID=zzimg MOCK_RDM_PORT=4151 npx tsx scripts/demo/mock-rdm.ts
 *   WORKER_PORT=4051 MOCK_RDM_PORT=4151 npm run demo:app
 *
 * Usage:
 *   HISREPO_URL=http://localhost:4051 MOCK_RDM_URL=http://127.0.0.1:4151 npx tsx scripts/dev/test-file-content.ts [project]
 *   HISREPO_API_KEY=$(npm run -s dev:key -- zzimg) … also checks that API keys get 403 rdm_token_required.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const BASE = (process.env.HISREPO_URL ?? 'http://localhost:4051').replace(/\/+$/, '');
const MOCK = (process.env.MOCK_RDM_URL ?? 'http://127.0.0.1:4151').replace(/\/+$/, '');
const PROJECT = process.argv[2] ?? 'zzimg';
const API_KEY = process.env.HISREPO_API_KEY?.trim() || null;
if (!/^zz/.test(PROJECT)) throw new Error(`refusing non-test project ${PROJECT} (ids must start with zz)`);
for (const u of [BASE, MOCK]) if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(u)) throw new Error(`refusing non-local URL ${u}`);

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

type Got = { status: number; type: string; headers: Headers; bytes: Buffer; json: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function get(path: string, auth: 'session' | 'none' | 'key' = 'session'): Promise<Got> {
  const headers: Record<string, string> = {};
  if (auth === 'session') headers.Cookie = cookie;
  if (auth === 'key' && API_KEY) headers.Authorization = `Bearer ${API_KEY}`;
  const res = await fetch(`${BASE}${path}`, { headers, redirect: 'manual' });
  const bytes = Buffer.from(await res.arrayBuffer());
  let json: unknown = null;
  try {
    json = JSON.parse(bytes.toString('utf8'));
  } catch {
    /* binary */
  }
  return { status: res.status, type: res.headers.get('content-type') ?? '', headers: res.headers, bytes, json };
}

/** Upload through the app (like the attach dialog). Returns the RDM file id. */
async function upload(name: string, bytes: Buffer, type = 'application/octet-stream'): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type }), name);
  const res = await fetch(`${BASE}/api/projects/${PROJECT}/storage/osfstorage/upload`, { method: 'POST', headers: { Cookie: cookie }, body: form });
  const body = (await res.json().catch(() => ({}))) as { data?: { id?: string } };
  if (!res.ok || !body.data?.id) throw new Error(`upload ${name} failed: ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  return body.data.id.split('/').pop()!;
}

/** Upload straight to the mock (for files too large to send through the app quickly). */
async function uploadToMock(name: string, bytes: Buffer): Promise<string> {
  const res = await fetch(`${MOCK}/wb/v1/resources/${PROJECT}/providers/osfstorage/?kind=file&name=${encodeURIComponent(name)}`, {
    method: 'PUT',
    headers: { Authorization: 'Bearer demo-token' },
    body: new Uint8Array(bytes),
  });
  const body = (await res.json()) as { data?: { id?: string } };
  if (!res.ok || !body.data?.id) throw new Error(`mock upload ${name} failed: ${res.status}`);
  return body.data.id.split('/').pop()!;
}

/** 1x1 PNG. */
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8cfc0f01f0005fe02fea7d6a4a60000000049454e44ae426082', 'hex');

async function main() {
  const p = `/api/projects/${PROJECT}`;
  const c = (fileId: string, variant = 'thumb') => `${p}/files/${fileId}/content?variant=${variant}`;
  const stamp = Date.now();
  console.log(`HISREPO_URL=${BASE} MOCK_RDM_URL=${MOCK} project=${PROJECT}${API_KEY ? ' (+API key checks)' : ''}`);

  const openapi = await get('/api/openapi.json', 'none');
  check('openapi documents /files/{fileId}/content', openapi.status === 200 && '/api/projects/{id}/files/{fileId}/content' in (openapi.json?.paths ?? {}));

  // Seeded image in the 画像 folder (a real 120x160 PNG).
  const root = await get(`${p}/storage/osfstorage`);
  const folder = (root.json?.data ?? []).find((f: { attributes: { kind: string } }) => f.attributes.kind === 'folder');
  const inFolder = folder ? await get(`${p}/storage/osfstorage?fid=${folder.id}`) : null;
  const seeded = (inFolder?.json?.data ?? []).find((f: { attributes: { name: string } }) => f.attributes.name.endsWith('.png'));
  check('seeded PNG exists in the mock', !!seeded, inFolder?.json);
  if (!seeded) throw new Error('no seeded image; is the mock RDM running (without MOCK_RDM_EMPTY)?');
  const mockBytes = Buffer.from(await (await fetch(seeded.links.download, { headers: { Authorization: 'Bearer demo-token' } })).arrayBuffer());

  // 1. Member gets image bytes with the right type.
  const thumb = await get(c(seeded.id));
  check('thumb → 200 image/*', thumb.status === 200 && /^image\/(webp|png)$/.test(thumb.type), { status: thumb.status, type: thumb.type, body: thumb.json });
  check('thumb is a real image (RIFF/WEBP or PNG signature)', thumb.bytes.subarray(8, 12).toString() === 'WEBP' || thumb.bytes.subarray(1, 4).toString() === 'PNG');
  check('thumb headers: nosniff, private cache, inline', thumb.headers.get('x-content-type-options') === 'nosniff' && /private/.test(thumb.headers.get('cache-control') ?? '') && /^inline/.test(thumb.headers.get('content-disposition') ?? ''), Object.fromEntries(thumb.headers));
  console.log(`    (thumb served as ${thumb.type}, ${thumb.bytes.length} bytes, X-HistAct-Preview: ${thumb.headers.get('x-histact-preview')})`);
  const full = await get(c(seeded.id, 'full'));
  check('full (small image) → 200 image/png, bytes identical to RDM', full.status === 200 && full.type === 'image/png' && full.bytes.equals(mockBytes), { status: full.status, type: full.type, len: full.bytes.length, mock: mockBytes.length });
  const defVariant = await get(`${p}/files/${seeded.id}/content`);
  check('no variant → thumb', defVariant.status === 200 && defVariant.bytes.equals(thumb.bytes));

  const uploadedId = await upload(`test-preview-${stamp}.png`, PNG, 'image/png');
  const up = await get(c(uploadedId, 'full'));
  check('uploaded PNG → 200 image/png', up.status === 200 && up.type === 'image/png' && up.bytes.equals(PNG), { status: up.status, type: up.type });

  // 2. Who may see it.
  const anon = await get(c(seeded.id), 'none');
  check('anonymous → 401, not cached', anon.status === 401 && anon.headers.get('cache-control') === 'no-store', { status: anon.status, body: anon.json });
  if (API_KEY) {
    const key = await get(c(seeded.id), 'key');
    check('API key → 403 rdm_token_required', key.status === 403 && key.json?.code === 'rdm_token_required', key.json);
  }
  const otherId = await upload(`other-project-${stamp}.png`, PNG, 'image/png');
  const other = await get(c(otherId));
  check("other project's file → 403 other_project", other.status === 403 && other.json?.code === 'other_project', { status: other.status, body: other.json });
  const notMember = await get(`/api/projects/zzimgnotmine/files/${seeded.id}/content`);
  check('project the user cannot read → 403/404', [403, 404].includes(notMember.status), { status: notMember.status, body: notMember.json });

  // 3. Types.
  const svgId = await upload(`test-${stamp}.svg`, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'image/svg+xml');
  for (const v of ['thumb', 'full']) {
    const svg = await get(c(svgId, v));
    check(`svg (${v}) → 415 unsupported_type`, svg.status === 415 && svg.json?.code === 'unsupported_type' && !svg.bytes.includes('<script>'), { status: svg.status, body: svg.json });
  }
  const txtId = await upload(`test-${stamp}.txt`, Buffer.from('hello'), 'text/plain');
  const txt = await get(c(txtId, 'full'));
  check('text file → 415', txt.status === 415 && txt.json?.code === 'unsupported_type', txt.json);
  const fake = await upload(`test-fake-${stamp}.png`, Buffer.from('<html><script>alert(1)</script></html>'), 'image/png');
  const fakeRes = await get(c(fake, 'full'));
  check('.png that is not an image → 415 not_an_image', fakeRes.status === 415 && fakeRes.json?.code === 'not_an_image', { status: fakeRes.status, body: fakeRes.json });
  const pdfBytes = Buffer.from('%PDF-1.4\n%demo\n');
  const pdfId = await upload(`test-${stamp}.pdf`, pdfBytes, 'application/pdf');
  const pdf = await get(c(pdfId, 'full'));
  check('pdf full → 200 application/pdf as attachment', pdf.status === 200 && pdf.type === 'application/pdf' && /^attachment/.test(pdf.headers.get('content-disposition') ?? '') && pdf.bytes.equals(pdfBytes), { status: pdf.status, type: pdf.type, cd: pdf.headers.get('content-disposition') });
  const pdfThumb = await get(c(pdfId, 'thumb'));
  check('pdf thumb → 415', pdfThumb.status === 415, pdfThumb.json);

  // 4. Redirects.
  const inRdm = await upload(`test-${stamp}.redirect-rdm.png`, PNG, 'image/png');
  const inRdmRes = await get(c(inRdm, 'full'));
  check('redirect within RDM host → followed, 200', inRdmRes.status === 200 && inRdmRes.bytes.equals(PNG), { status: inRdmRes.status, body: inRdmRes.json });
  const ext = await upload(`test-${stamp}.redirect-external.png`, PNG, 'image/png');
  const extRes = await get(c(ext, 'full'));
  check('redirect to a non-RDM host → 502 redirect_refused', extRes.status === 502 && extRes.json?.code === 'redirect_refused', { status: extRes.status, body: extRes.json });

  // 5. Size.
  const bigId = await uploadToMock(`test-big-${stamp}.jpg`, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(21 * 1024 * 1024)]));
  const big = await get(c(bigId, 'thumb'));
  check('21 MB image thumb → 413 too_large', big.status === 413 && big.json?.code === 'too_large', { status: big.status, body: big.json });

  // 6. Bad input.
  const badVariant = await get(`${p}/files/${seeded.id}/content?variant=original`);
  check('unknown variant → 400', badVariant.status === 400, badVariant.json);
  if (folder) {
    const f = await get(c(folder.id));
    check('folder → 400 not_a_file', f.status === 400 && f.json?.code === 'not_a_file', f.json);
  }
  const missing = await get(c('000000000000000000000000'));
  check('unknown file → 404', missing.status === 404, missing.json);
  const badId = await get(c('bad%21id'));
  check('malformed fileId → 400', badId.status === 400, { status: badId.status, body: badId.json });

  console.log(`\n${pass} passed, ${failures.length} failed${failures.length ? `:\n  - ${failures.join('\n  - ')}` : ''}`);
  process.exitCode = failures.length ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
