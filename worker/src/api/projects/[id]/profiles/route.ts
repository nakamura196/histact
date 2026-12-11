import { authorizeProjectRead, authenticate, authFailureResponse } from '@/lib/auth-helper';
import { assertCanWrite } from '@/lib/store/access';
import { jsonError } from '@/lib/store/http';
import { parseProfileInput } from '@/lib/store/profile-input';
import { createProfile, getProfileDetail, listProfiles } from '@/lib/store/profiles';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/projects/{id}/profiles
 * → { data: ProfileSummary[], count }
 * Each summary carries `activeFor` (classes this profile is used for) and
 * `sameTargetProfiles` (other profiles with the same sh:targetClass).
 */
export async function GET(request: Request, { params }: Params) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const data = await listProfiles(projectId);
  return Response.json({ data, count: data.length });
}

/**
 * POST /api/projects/{id}/profiles
 * { label, targetClass, description?, properties: [{ path, name, description?, datatype?, nodeKind?, class?, minCount?, maxCount?, order? }] }
 * → 201 { profile: ProfileDetail }; 400 { error, fieldErrors }
 * IRIs may be written as prefixed names for well-known prefixes (hisrepo:, prov:, xsd:, sh:, ...).
 */
export async function POST(request: Request, { params }: Params) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return jsonError(400, 'JSON の本文が必要です');
  const parsed = parseProfileInput(body, { requireTargetClass: true });
  if (!parsed.ok) return jsonError(400, parsed.errors[0].message, { fieldErrors: parsed.errors });

  const profileId = await createProfile(projectId, parsed.value, user.id);
  return Response.json({ profile: await getProfileDetail(projectId, profileId) }, { status: 201 });
}
