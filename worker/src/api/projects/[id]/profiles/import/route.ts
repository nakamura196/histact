import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { assertCanWrite } from '@/lib/store/access';
import { jsonError } from '@/lib/store/http';
import { importProfilesFromTurtle } from '@/lib/store/profiles';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 2 * 1024 * 1024;

/**
 * POST /api/projects/{id}/profiles/import[?dryRun=1]
 * Body: Turtle (Content-Type text/turtle), or JSON { turtle }.
 * Creates one new profile per sh:NodeShape with freshly minted IRIs.
 * → 201 { data: [{ sourceUri, label, targetClass, propertyCount, id?, errors? }], created }
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;

  const text = await request.text();
  if (text.length > MAX_BYTES) return jsonError(413, 'Turtle が大きすぎます（2MB まで）');
  let turtle = text;
  if ((request.headers.get('content-type') ?? '').includes('application/json')) {
    try {
      turtle = String(JSON.parse(text).turtle ?? '');
    } catch {
      return jsonError(400, 'JSON を読み取れませんでした');
    }
  }
  if (!turtle.trim()) return jsonError(400, 'Turtle が空です');

  const dryRun = ['1', 'true'].includes(new URL(request.url).searchParams.get('dryRun') ?? '');
  let data;
  try {
    data = await importProfilesFromTurtle(projectId, turtle, user.id, { dryRun });
  } catch (err) {
    return jsonError(400, `Turtle を解析できませんでした: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (data.length === 0) return jsonError(400, 'sh:NodeShape が見つかりませんでした');
  const created = data.filter((d) => d.id).length;
  return Response.json({ data, created, dryRun }, { status: dryRun ? 200 : 201 });
}
