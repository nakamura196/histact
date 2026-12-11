import { authorizeProjectRead } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import { parseSearchParams, searchResources } from '@/lib/store/search';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/search?q=&kind=&type=&limit=&offset=
 *
 * Substring search over resource labels, IRI local names and every literal value, plus exact
 * subject-IRI match. Case-, width- (NFKC) and kana-insensitive (hiragana = katakana, small kana,
 * ー after kana); see src/lib/search/fold.ts. Kana does not find kanji unless a reading (よみ,
 * schema:alternateName) holds it.
 *
 * - q       search text, up to 200 chars. May be empty when kind or type is given (browse mode)
 * - kind    activity | entity | agent | profile | schema | other
 * - type    class IRI (rdf:type must contain it)
 * - limit   1–100 (default 20), offset >= 0 (default 0)
 *
 * 200 { query, total, limit, offset, tookMs, data: SearchHit[], facets: { kind, type } }
 *   SearchHit = { id, projectId, uri, kind, types, typeLabels, label, displayLabel,
 *                 updatedAt, matchedBy: ("uri"|"localName"|"label"|"reading"|"literal")[],
 *                 matches: [{ predicate, predicateLabel, fieldName, datePredicate, reading, snippet: { before, match, after } }] }
 * 400 { error } on a missing / invalid parameter.
 *
 * Read access follows GET /api/projects/{id}/resources (no auth required).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const parsed = parseSearchParams(new URL(request.url).searchParams);
  if (!parsed.ok) return jsonError(400, parsed.error);
  const t0 = performance.now();
  const result = await searchResources({ ...parsed.value, projectIds: [projectId] });
  return Response.json({
    query: { q: parsed.value.q, kind: parsed.value.kind ?? null, type: parsed.value.type ?? null },
    total: result.total,
    limit: parsed.value.limit,
    offset: parsed.value.offset,
    tookMs: Math.round(performance.now() - t0),
    data: result.hits,
    facets: result.facets,
    loose: result.loose ?? false,
  });
}
