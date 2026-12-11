import { authorizeProjectRead, authenticate, authFailureResponse } from '@/lib/auth-helper';
import { assertCanWrite } from '@/lib/store/access';
import { jsonError } from '@/lib/store/http';
import { parseProfileInput } from '@/lib/store/profile-input';
import { deleteProfile, getProfileDetail, updateProfile } from '@/lib/store/profiles';
import { NotFoundError, VersionConflictError } from '@/lib/store/resources';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; profileId: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => jsonError(404, 'プロファイルが見つかりません');

/** GET /api/projects/{id}/profiles/{profileId} → { profile: ProfileDetail } (profileId = Resource.id of the sh:NodeShape) */
export async function GET(request: Request, { params }: Params) {
  const { id: projectId, profileId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  if (!UUID_RE.test(profileId)) return notFound();
  const profile = await getProfileDetail(projectId, profileId);
  if (!profile) return notFound();
  return Response.json({ profile });
}

/**
 * PUT /api/projects/{id}/profiles/{profileId}
 * { version, label, targetClass?, description?, properties: [{ uri?, path, name, ... }] }
 * Replaces the whole profile. Pass each property's `uri` (from GET) to keep
 * its identity; rows are otherwise matched by path, and omitted ones are deleted.
 * → 200 { profile, stats }; 409 { error, currentVersion } when someone saved first.
 */
export async function PUT(request: Request, { params }: Params) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId, profileId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;
  if (!UUID_RE.test(profileId)) return notFound();

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return jsonError(400, 'JSON の本文が必要です');
  const version = Number(body.version);
  if (!Number.isInteger(version)) return jsonError(400, 'version（読み込んだ時点の版番号）が必要です');
  const parsed = parseProfileInput(body, { requireTargetClass: false });
  if (!parsed.ok) return jsonError(400, parsed.errors[0].message, { fieldErrors: parsed.errors });

  try {
    const stats = await updateProfile(projectId, profileId, version, parsed.value, user.id);
    return Response.json({ profile: await getProfileDetail(projectId, profileId), stats });
  } catch (err) {
    if (err instanceof VersionConflictError) {
      return jsonError(409, '他の人が先に保存しました。最新の内容を読み込み直してから編集してください', { currentVersion: err.current });
    }
    if (err instanceof NotFoundError) return notFound();
    throw err;
  }
}

/** DELETE /api/projects/{id}/profiles/{profileId}?version=N → 204 (soft delete of the NodeShape and its property shapes) */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId, profileId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;
  if (!UUID_RE.test(profileId)) return notFound();

  const v = new URL(request.url).searchParams.get('version');
  if (v !== null && !Number.isInteger(Number(v))) return jsonError(400, 'version は整数で指定してください');
  try {
    await deleteProfile(projectId, profileId, v !== null ? Number(v) : undefined, user.id);
    return new Response(null, { status: 204 });
  } catch (err) {
    if (err instanceof VersionConflictError) {
      return jsonError(409, '他の人が先に保存しました。最新の内容を確認してから削除してください', { currentVersion: err.current });
    }
    if (err instanceof NotFoundError) return notFound();
    throw err;
  }
}
