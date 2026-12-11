import { authorizeProjectRead, authenticate, authFailureResponse } from '@/lib/auth-helper';
import { assertCanWrite } from '@/lib/store/access';
import { applyValues, isFieldValuesShape, isIri, stampTimestamps, validateValues, type FieldValues } from '@/lib/store/form-values';
import { jsonError, serializeResource } from '@/lib/store/http';
import { getProfileForClass } from '@/lib/store/profiles';
import {
  NotFoundError,
  VersionConflictError,
  getResourceById,
  softDeleteResource,
  updateResource,
} from '@/lib/store/resources';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; resourceId: string }> };

export async function GET(request: Request, { params }: Params) {
  const { id: projectId, resourceId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const resource = await getResourceById(projectId, resourceId);
  if (!resource) return jsonError(404, 'リソースが見つかりません');
  return Response.json({ resource: serializeResource(resource) });
}

/** PUT { version, types?, values } — 409 when someone else saved first. */
export async function PUT(request: Request, { params }: Params) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId, resourceId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;

  const body = await request.json().catch(() => null);
  const version = Number(body?.version);
  const values: FieldValues = body?.values ?? {};
  if (!Number.isInteger(version)) return jsonError(400, 'version（読み込んだ時点の版番号）が必要です');
  if (!isFieldValuesShape(values)) {
    return jsonError(400, 'values は { 述語IRI: 値の配列 } の形で指定してください（値は文字列か {value, type?, datatype?, lang?}）');
  }

  const current = await getResourceById(projectId, resourceId);
  if (!current) return jsonError(404, 'リソースが見つかりません');
  const types: string[] = Array.isArray(body?.types) && body.types.length ? body.types : current.types;
  if (!types.every(isIri)) return jsonError(400, 'types はクラス IRI の配列で指定してください');

  const profile = types[0] ? await getProfileForClass(projectId, types[0]) : null;
  const shapes = profile?.properties ?? [];
  const errors = validateValues(values, shapes);
  if (errors.length) return jsonError(400, errors[0].message, { fieldErrors: errors });

  try {
    const props = stampTimestamps(applyValues(current.props, values, shapes), { created: false });
    const updated = await updateResource({ projectId, id: resourceId, expectedVersion: version, types, props, userId: user.id });
    return Response.json({ resource: serializeResource(updated) });
  } catch (err) {
    if (err instanceof VersionConflictError) {
      return jsonError(409, '他の人が先に保存しました。最新の内容を読み込み直してから編集してください', { currentVersion: err.current });
    }
    if (err instanceof NotFoundError) return jsonError(404, 'リソースが見つかりません');
    throw err;
  }
}

/** DELETE ?version=N (soft delete; restorable from revisions). */
export async function DELETE(request: Request, { params }: Params) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId, resourceId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;

  const v = new URL(request.url).searchParams.get('version');
  try {
    await softDeleteResource({ projectId, id: resourceId, expectedVersion: v ? Number(v) : undefined, userId: user.id });
    return new Response(null, { status: 204 });
  } catch (err) {
    if (err instanceof VersionConflictError) {
      return jsonError(409, '他の人が先に保存しました。最新の内容を確認してから削除してください', { currentVersion: err.current });
    }
    if (err instanceof NotFoundError) return jsonError(404, 'リソースが見つかりません');
    throw err;
  }
}
