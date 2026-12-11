import { authorizeProjectRead } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import { expandCurie, isIriString } from '@/lib/store/profile-input';
import { getProfileForClass, listProfiles } from '@/lib/store/profiles';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/profiles/for-class?class=<classIri>
 * → { profile: Profile | null, profileId, candidates: [{ id, label, updatedAt, active }] }
 * `profile` is the one forms and POST/PUT /resources validation use:
 * the most recently updated profile whose sh:targetClass equals the class.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const raw = new URL(request.url).searchParams.get('class')?.trim();
  if (!raw) return jsonError(400, 'class パラメータ（クラス IRI）が必要です');
  const classUri = expandCurie(raw);
  if (!isIriString(classUri)) return jsonError(400, `class が IRI ではありません: ${classUri}`);

  const [profile, all] = await Promise.all([getProfileForClass(projectId, classUri), listProfiles(projectId)]);
  const candidates = all
    .filter((p) => p.targetClasses.includes(classUri))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((p) => ({ id: p.id, uri: p.uri, label: p.label, updatedAt: p.updatedAt, active: p.activeFor.includes(classUri) }));
  return Response.json({
    class: classUri,
    profile,
    profileId: candidates.find((c) => c.active)?.id ?? null,
    candidates,
  });
}
