/**
 * GET /api/bibliography?id=<DOI or ISBN> — 書誌情報を引く
 *
 * 200 { bibliography: Bibliography, fields: [{ field, predicate, values }] }
 * 400 the id is neither a DOI nor an ISBN (with a wrong check digit, too)
 * 401 not signed in (the lookup is for people filling in a record; it is not an open proxy)
 * 404 the DOI / ISBN is not registered, or the services know nothing about it
 * 502 a service did not answer
 *
 * Reads only public services (doi.org, JaLC, NDL Search, Open Library);
 * nothing is stored. The record is filled on screen and saved as usual.
 * See src/lib/bibliography and docs/design/architecture.md「書誌情報の自動入力」.
 */
import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { bibliographyValues, parseIdentifier } from '@/lib/bibliography';
import { lookup, LookupError } from '@/lib/bibliography/lookup';
import { jsonError } from '@/lib/store/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);

  const raw = new URL(request.url).searchParams.get('id') ?? '';
  const id = parseIdentifier(raw.slice(0, 300));
  if (!id) return jsonError(400, 'DOI（10. で始まる番号）か ISBN（10 桁か 13 桁）を入れてください', { code: 'unrecognized_identifier' });

  try {
    const bibliography = await lookup(id);
    return Response.json({ bibliography, fields: bibliographyValues(bibliography) });
  } catch (e) {
    if (e instanceof LookupError && e.reason === 'not_found') {
      return jsonError(404, id.type === 'doi' ? 'この DOI の書誌情報は見つかりませんでした' : 'この ISBN の本は見つかりませんでした', { code: 'not_found' });
    }
    console.error('[bibliography]', id, e);
    return jsonError(502, '書誌情報の提供元から返事がありませんでした。時間をおいて再度お試しください', { code: 'upstream' });
  }
}
