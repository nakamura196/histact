import { authorizeProjectRead } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import { projectIdFromQuery } from '@/lib/store/legacy-project';
import { listProfiles } from '@/lib/store/profiles';

export const dynamic = 'force-dynamic';

/**
 * Legacy: GET /api/profiles/list?projectId=<id>. Prefer GET /api/projects/{id}/profiles.
 * → { data: [{ uri, id, label, targetClass, targetClassLabel, propertyCount, ...ProfileSummary }], count }
 * `id` is now the Resource.id of the NodeShape (used by /api/projects/{id}/profiles/{profileId}).
 */
export async function GET(request: Request) {
  const projectId = projectIdFromQuery(new URL(request.url).searchParams);
  if (!projectId) return jsonError(400, 'projectId parameter is required');
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const data = await listProfiles(projectId);
  return Response.json({ data, count: data.length });
}
