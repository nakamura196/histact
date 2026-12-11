import { authorizeProjectRead } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import { projectIdFromQuery } from '@/lib/store/legacy-project';
import { getProfileForClass } from '@/lib/store/profiles';

export const dynamic = 'force-dynamic';

/**
 * Legacy: GET /api/profiles?targetClass=<classIri>&projectUri=https://api.rdm.nii.ac.jp/v2/nodes/<id>/
 * (projectId=<id> is accepted too). Prefer GET /api/projects/{id}/profiles/for-class?class=.
 * → { profile: { uri, label, targetClass, properties } } or { profile: null, message }
 */
export async function GET(request: Request) {
  const targetClass = new URL(request.url).searchParams.get('targetClass');
  if (!targetClass) return jsonError(400, 'targetClass parameter is required');
  const projectId = projectIdFromQuery(new URL(request.url).searchParams);
  if (!projectId) return jsonError(400, 'projectUri parameter is required');
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;

  const profile = await getProfileForClass(projectId, targetClass);
  if (!profile) {
    return Response.json({ profile: null, message: 'No profile found for the specified targetClass' });
  }
  return Response.json({ profile: { ...profile, targetClass } });
}
