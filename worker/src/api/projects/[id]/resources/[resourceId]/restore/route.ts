import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { assertCanWrite } from '@/lib/store/access';
import { jsonError, serializeResource } from '@/lib/store/http';
import { NotFoundError, VersionConflictError, restoreResource } from '@/lib/store/resources';

export const dynamic = 'force-dynamic';

/**
 * POST { toVersion?, version?, keep? }
 * Undelete the resource and/or roll it back to the snapshot `toVersion`
 * (a version listed by GET .../revisions). `version` = the current version you
 * last saw; 409 if it has changed. `keep` = predicate IRIs whose current values
 * are kept instead of the snapshot's (the web UI sends schema:associatedMedia so
 * attached files are not detached by a roll-back).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string; resourceId: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId, resourceId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;

  const body = await request.json().catch(() => ({}));
  const toVersion = body?.toVersion === undefined ? undefined : Number(body.toVersion);
  const version = body?.version === undefined ? undefined : Number(body.version);
  if ((toVersion !== undefined && !Number.isInteger(toVersion)) || (version !== undefined && !Number.isInteger(version))) {
    return jsonError(400, 'toVersion / version は整数で指定してください');
  }
  const keep: unknown = body?.keep;
  if (keep !== undefined && !(Array.isArray(keep) && keep.every((p) => typeof p === 'string' && /^[a-z][a-z0-9+.-]*:\S+$/i.test(p)))) {
    return jsonError(400, 'keep は述語の IRI の配列で指定してください');
  }
  try {
    const resource = await restoreResource({ projectId, id: resourceId, toVersion, expectedVersion: version, userId: user.id, keep: keep as string[] | undefined });
    return Response.json({ resource: serializeResource(resource) });
  } catch (err) {
    if (err instanceof VersionConflictError) {
      return jsonError(409, '他の人が先に変更しました。履歴を読み込み直してください', { currentVersion: err.current });
    }
    if (err instanceof NotFoundError) return jsonError(404, 'リソースまたは指定の版が見つかりません');
    if (err instanceof Error && err.message.includes('復元できません')) return jsonError(409, err.message);
    throw err;
  }
}
