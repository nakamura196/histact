/**
 * GET /api/users/names?ids=a,b[&project=<RDM node id>]
 *
 * Display names for user ids (created_by / updated_by / revision user_id), so
 * screens can show 「史料 花子 さんが」 instead of an id. Unknown ids are left
 * out of `names`.
 *
 * With `project`, a browser session and some ids still unknown, the project's
 * GakuNin RDM contributors are read once (at most every 10 minutes) to fill
 * the gaps. The caller's own name is also remembered from the session.
 *
 * Auth: session or `Authorization: Bearer <API key>`. 401 without auth.
 *
 * 200 { names: { [id]: string } }
 */
import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import { getUserNames, rememberUserName, syncContributorNames } from '@/lib/users/store';

export const dynamic = 'force-dynamic';

const MAX_IDS = 200;
const ID_RE = /^[A-Za-z0-9_.@:-]{1,128}$/;
const PROJECT_RE = /^[A-Za-z0-9_-]{1,64}$/;

export async function GET(request: Request) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;

  const sp = new URL(request.url).searchParams;
  const ids = [...new Set((sp.get('ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
  if (ids.length > MAX_IDS) return jsonError(400, `ids は ${MAX_IDS} 件までです`);
  if (ids.some((id) => !ID_RE.test(id))) return jsonError(400, 'ids に使えない文字が含まれています');
  const project = sp.get('project');
  if (project && !PROJECT_RE.test(project)) return jsonError(400, 'project が不正です');

  if (user.authMethod === 'session' && ids.includes(user.id)) await rememberUserName(user.id, user.name);

  let names = await getUserNames(ids);
  if (project && user.accessToken && ids.some((id) => !(id in names))) {
    await syncContributorNames(project, user.accessToken);
    names = await getUserNames(ids);
  }
  return Response.json({ names }, { headers: { 'Cache-Control': 'private, no-store' } });
}
