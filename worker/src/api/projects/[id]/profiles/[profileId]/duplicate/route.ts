import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { assertCanWrite } from '@/lib/store/access';
import { jsonError } from '@/lib/store/http';
import { expandCurie, isIriString } from '@/lib/store/profile-input';
import { duplicateProfile, getProfileDetail } from '@/lib/store/profiles';
import { NotFoundError } from '@/lib/store/resources';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; profileId: string }> };

/**
 * POST /api/projects/{id}/profiles/{profileId}/duplicate
 * { label?, targetClass? } → 201 { profile: ProfileDetail } (a copy with new IRIs)
 */
export async function POST(request: Request, { params }: Params) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId, profileId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;

  const body = (await request.json().catch(() => ({}))) ?? {};
  const label = typeof body.label === 'string' ? body.label : undefined;
  let targetClass: string | null | undefined;
  if (typeof body.targetClass === 'string' && body.targetClass.trim()) {
    targetClass = expandCurie(body.targetClass.trim());
    if (!isIriString(targetClass)) return jsonError(400, `対象クラスが IRI ではありません: ${targetClass}`);
  }

  try {
    const newId = await duplicateProfile(projectId, profileId, user.id, { label, targetClass });
    return Response.json({ profile: await getProfileDetail(projectId, newId) }, { status: 201 });
  } catch (err) {
    if (err instanceof NotFoundError) return jsonError(404, 'プロファイルが見つかりません');
    throw err;
  }
}
