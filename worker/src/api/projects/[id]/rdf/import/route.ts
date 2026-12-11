import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { previewImport } from '@/lib/rdf/import-preview';
import { countTriples, type ParsedSubject } from '@/lib/rdf/serialize';
import { projectGraphUri, type RdfTerm } from '@/lib/rdf/terms';
import { assertCanWrite } from '@/lib/store/access';
import { jsonError } from '@/lib/store/http';
import { findIdClashes, ingestSubjects } from '@/lib/store/resources';
import { IMPORT_BATCH_LIMITS } from '@/lib/import/batches';

export const dynamic = 'force-dynamic';

const { maxBytes: MAX_BODY_BYTES, maxSubjects: MAX_SUBJECTS, maxContext: MAX_CONTEXT } = IMPORT_BATCH_LIMITS;

const ABSOLUTE_IRI = /^[a-z][a-z0-9+.-]*:\S*$/i;
const isSubjectId = (v: unknown): v is string => typeof v === 'string' && (v.startsWith('_:') ? v.length > 2 : ABSOLUTE_IRI.test(v));

function checkTerm(t: unknown): t is RdfTerm {
  if (!t || typeof t !== 'object') return false;
  const term = t as Record<string, unknown>;
  if (typeof term.value !== 'string') return false;
  if (term.type === 'uri') return ABSOLUTE_IRI.test(term.value);
  if (term.type === 'bnode') return term.value.startsWith('_:');
  if (term.type !== 'literal') return false;
  if (term.datatype !== undefined && (typeof term.datatype !== 'string' || !ABSOLUTE_IRI.test(term.datatype))) return false;
  return term['xml:lang'] === undefined || typeof term['xml:lang'] === 'string';
}

/** Returns an error message (Japanese) for the first malformed subject, or null. */
function checkSubjects(list: unknown, field: string): string | null {
  if (!Array.isArray(list)) return `${field} は配列にしてください`;
  for (let i = 0; i < list.length; i++) {
    const s = list[i] as Partial<ParsedSubject> | null;
    const at = `${field}[${i}]`;
    if (!s || typeof s !== 'object') return `${at} がオブジェクトではありません`;
    if (!isSubjectId(s.uri)) return `${at}.uri は絶対 IRI か "_:" で始まる空白ノードにしてください`;
    if (!Array.isArray(s.types) || !s.types.every((t) => typeof t === 'string' && ABSOLUTE_IRI.test(t))) return `${at}.types は IRI の配列にしてください`;
    if (!s.props || typeof s.props !== 'object' || Array.isArray(s.props)) return `${at}.props はオブジェクトにしてください`;
    for (const [p, values] of Object.entries(s.props)) {
      if (!ABSOLUTE_IRI.test(p)) return `${at}.props のキー「${p}」が IRI ではありません`;
      if (!Array.isArray(values) || !values.every(checkTerm)) return `${at}.props「${p}」の値の形が正しくありません`;
    }
  }
  return null;
}

/**
 * POST /api/projects/{id}/rdf/import[?dryRun=1]
 *
 * Merges parsed RDF into the project in Postgres (graph union: existing
 * triples are kept, nothing is deleted). Idempotent, so a batch that failed
 * can simply be sent again.
 *
 * Body (application/json, at most 4 MB):
 *   { subjects: ParsedSubject[],   // ≤ 500; ParsedSubject = { uri, types: IRI[], props: { <predicate IRI>: Term[] } }
 *     context?: ParsedSubject[] }  // ≤ 5000; rdfs:subClassOf declarations from other batches, read but not written
 * Term = { type: 'uri' | 'bnode' | 'literal', value, datatype?, 'xml:lang'? } (src/lib/rdf/terms.ts)
 *
 * Turtle / N-Triples are parsed by the caller (browser: the 取り込み page; CLI:
 * `hisrepo rdf import`), relative IRIs resolved against the project graph URI,
 * and sent in batches (src/lib/import/batches.ts). The API no longer accepts
 * Turtle bodies (415), so that the Worker never parses whole files.
 *
 * Response 200 (per batch):
 *   { dryRun, projectId, graphUri, input: { subjects, triples },
 *     stats: { subjects, created, updated, unchanged, reclassified },
 *     preview: { byKind, entityGroups, addedTriples, created: [...], updated: [...], truncated } }
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;

  const dryRunParam = new URL(request.url).searchParams.get('dryRun');
  const dryRun = dryRunParam === '1' || dryRunParam === 'true';
  const graphUri = projectGraphUri(projectId);

  const contentType = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return jsonError(
      415,
      'Turtle のファイルを直接送る形はやめました。ブラウザの取り込み画面か CLI（hisrepo rdf import）を使うと、手元で読み取ってから送ります。API では { "subjects": [...] } の JSON を送ってください',
      { code: 'json_batches_only' }
    );
  }
  if (Number(request.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) {
    return jsonError(413, `1 回に送れるのは ${MAX_BODY_BYTES / 1024 / 1024} MB までです。分けて送ってください`);
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return jsonError(413, `1 回に送れるのは ${MAX_BODY_BYTES / 1024 / 1024} MB までです。分けて送ってください`);
  }
  let body: { subjects?: unknown; context?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return jsonError(400, 'JSON として読めませんでした');
  }
  const problem = checkSubjects(body?.subjects, 'subjects') ?? (body.context === undefined ? null : checkSubjects(body.context, 'context'));
  if (problem) return jsonError(400, problem);
  const subjects = body.subjects as ParsedSubject[];
  const context = (body.context ?? []) as ParsedSubject[];
  if (subjects.length === 0) return jsonError(400, 'トリプルが 1 つも含まれていません');
  if (subjects.length > MAX_SUBJECTS) return jsonError(413, `1 回に送れる subjects は ${MAX_SUBJECTS} 件までです`);
  if (context.length > MAX_CONTEXT) return jsonError(413, `context は ${MAX_CONTEXT} 件までです`);
  if (new Set(subjects.map((s) => s.uri)).size !== subjects.length) return jsonError(400, '同じ uri が subjects に 2 回出てきます。1 つにまとめてください');

  try {
    const clashes = await findIdClashes(projectId, subjects);
    if (clashes.length) {
      return jsonError(
        409,
        `${clashes.length} 件の IRI の末尾の UUID が、別のプロジェクトの記録の ID と重なっています（例: ${clashes[0]}）。他のプロジェクト用に作った Turtle の IRI を書き換えて送っていないか確かめてください。このプロジェクト用に作り直すか、UUID を新しくします`,
        { code: 'resource_id_in_use', count: clashes.length, examples: clashes.slice(0, 5) }
      );
    }
    const preview = await previewImport(projectId, subjects, 20, context);
    const stats = await ingestSubjects(projectId, subjects, user.id, { dryRun, context });
    return Response.json({
      dryRun,
      projectId,
      graphUri,
      input: { subjects: subjects.length, triples: countTriples(subjects) },
      stats,
      preview,
    });
  } catch (error) {
    console.error('RDF import error:', error);
    return jsonError(500, 'インポートに失敗しました');
  }
}
