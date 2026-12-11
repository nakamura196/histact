import { v4 as uuidv4 } from 'uuid';
import type { ResourceKind } from '@prisma/client';
import { authorizeProjectRead, authenticate, authFailureResponse } from '@/lib/auth-helper';
import { projectGraphUri } from '@/lib/rdf/terms';
import { assertCanWrite } from '@/lib/store/access';
import { applyValues, isFieldValuesShape, isIri, stampTimestamps, validateRequired, validateValues, type FieldValues } from '@/lib/store/form-values';
import { jsonError, serializeResource } from '@/lib/store/http';
import { getProfileForClass } from '@/lib/store/profiles';
import { createResource, listResources } from '@/lib/store/resources';

export const dynamic = 'force-dynamic';

const KINDS: ResourceKind[] = ['activity', 'entity', 'agent', 'profile', 'schema', 'other'];
const URI_SEGMENT: Partial<Record<ResourceKind, string>> = { activity: 'activities', entity: 'entities', agent: 'agents' };

/** GET ?kind=activity&type=<classIri> */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const kind = new URL(request.url).searchParams.get('kind') as ResourceKind | null;
  const type = new URL(request.url).searchParams.get('type') ?? undefined;
  if (kind && !KINDS.includes(kind)) return jsonError(400, `kind は ${KINDS.join(' / ')} のいずれかです`);
  const rows = await listResources(projectId, { kind: kind ?? undefined, type });
  return Response.json({ data: rows.map(serializeResource), count: rows.length });
}

/** POST { kind, types: [classIri], values: { [predicate]: string[] } } */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;

  const body = await request.json().catch(() => null);
  const kind = body?.kind as ResourceKind;
  const types: string[] = Array.isArray(body?.types) ? body.types : [];
  const values: FieldValues = body?.values ?? {};
  const segment = URI_SEGMENT[kind];
  if (!segment) return jsonError(400, 'kind は activity / entity / agent のいずれかです');
  if (types.length === 0 || !types.every(isIri)) return jsonError(400, 'types に 1 つ以上のクラス IRI を指定してください');
  if (!isFieldValuesShape(values)) {
    return jsonError(400, 'values は { 述語IRI: 値の配列 } の形で指定してください（値は文字列か {value, type?, datatype?, lang?}）');
  }

  const profile = await getProfileForClass(projectId, types[0]);
  const shapes = profile?.properties ?? [];
  const errors = [...validateRequired(values, shapes), ...validateValues(values, shapes)];
  if (errors.length) return jsonError(400, errors[0].message, { fieldErrors: errors });

  const id = uuidv4();
  const props = stampTimestamps(applyValues({}, values, shapes), { created: true });
  const resource = await createResource({
    projectId,
    id,
    uri: `${projectGraphUri(projectId)}${segment}/${id}`,
    types,
    props,
    userId: user.id,
  });
  return Response.json({ resource: serializeResource(resource) }, { status: 201 });
}
