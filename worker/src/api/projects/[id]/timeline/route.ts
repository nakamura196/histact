import { authorizeProjectRead } from '@/lib/auth-helper';
import { projectGraphUri } from '@/lib/rdf/terms';
import { jsonError } from '@/lib/store/http';
import { getTimeline } from '@/lib/store/queries';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/timeline
 *
 * All activities (one row each), dated ones first in start/end order, then
 * undated ones (`hasDates: false`) by label. `agents` lists every
 * prov:wasAssociatedWith value with its label.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  try {
    const activities = await getTimeline(projectId);
    const withDates = activities.filter((a) => a.hasDates).length;
    return Response.json({
      projectId,
      graphUri: projectGraphUri(projectId),
      activities,
      total: activities.length,
      withDates,
      withoutDates: activities.length - withDates,
    });
  } catch (error) {
    console.error('Timeline API error:', error);
    return jsonError(500, error instanceof Error ? error.message : 'タイムラインを取得できませんでした');
  }
}
