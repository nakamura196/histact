import { authorizeProjectRead } from '@/lib/auth-helper';
import { NS } from '@/lib/rdf/terms';
import { getClassTree } from '@/lib/store/classes';
import { projectIdFromQuery } from '@/lib/store/legacy-project';

export const dynamic = 'force-dynamic';

/**
 * Legacy: GET /api/activity-classes?projectUri=https://api.rdm.nii.ac.jp/v2/nodes/<id>/
 * Activity classes in the HisRePO namespace (add all=1 for every activity
 * class, e.g. prov:* subclasses). Prefer GET /api/projects/{id}/classes?kind=activity.
 * → { data: [{ id, uri, label, description, superClass, instanceCount }], filtered }
 */
export async function GET(request: Request) {
  // Without a project only the built-in HisRePO classes are returned.
  const projectId = projectIdFromQuery(new URL(request.url).searchParams) ?? '';
  if (projectId) {
    const read = await authorizeProjectRead(request, projectId);
    if (!read.ok) return read.response;
  }
  const all = ['1', 'true'].includes(new URL(request.url).searchParams.get('all') ?? '');

  const { roots, classes } = await getClassTree(projectId, 'activity');
  const data = classes
    .filter((c) => !roots.includes(c.uri) && (all || c.uri.startsWith(NS.hisrepo)))
    .map((c) => ({
      id: (c.uri.split(/[/#]/).pop() || 'unknown').toLowerCase(),
      uri: c.uri,
      label: c.label,
      description: c.comment ?? '',
      superClass: c.superClasses[0] ?? c.parents[0] ?? `${NS.prov}Activity`,
      instanceCount: c.instanceCount,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return Response.json({ data, filtered: !all });
}
