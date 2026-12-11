import { authorizeProjectRead } from '@/lib/auth-helper';
import { intParam } from '@/lib/store/search';
import { statsReport } from '@/lib/store/stats';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/stats?sample=20[&checkEndDates=1]
 *
 * 200 {
 *   project: { id, title, exists }, lastUpdatedAt,
 *   total,                                   // research records (activity + entity + agent), attached files not counted
 *   records:  { activity, entity, agent },   // entity = every entity row (compat)
 *   entityGroups: { source, place, file },   // entities split into 史料・成果物 / 場所・所蔵機関 / 添付ファイル
 *   settings: { profiles, vocabulary },      // profiles = sh:NodeShape count (same as the profile list)
 *   byKind: { activity, entity, agent, profile, schema, other },   // raw row counts
 *   byClass: [{ kind, type, typeLabel, count }],
 *   quality: {
 *     missingLabel:           { count, items: QualityItem[] },   // activity/entity/agent without a title
 *     activitiesMissingDates: { count, items },                  // no start date (and no end date with checkEndDates=1)
 *                                                                //   detail: { missingStartedAt, missingEndedAt }
 *     nonStandardDates:       { count, items },                  // a date value src/lib/dates cannot read as stored (e.g. 天保5年 typed directly)
 *                                                                //   detail: { predicate, value }
 *     danglingReferences:     { count, resources, items },       // detail: { predicate, target, targetDeleted }
 *   },
 *   options: { checkEndDates },
 *   tookMs
 * }
 * QualityItem = { id, uri, kind, displayLabel, typeLabels, detail? }
 * `sample` (0–200, default 20) caps each items list; counts are always totals.
 * Missing end dates are normal in historical research, so they are not flagged unless asked.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const sp = new URL(request.url).searchParams;
  const sample = intParam(sp.get('sample'), 20, 0, 200);
  const checkEndDates = ['1', 'true'].includes(sp.get('checkEndDates') ?? '');
  const t0 = performance.now();
  const report = await statsReport(projectId, sample, checkEndDates);
  return Response.json({ ...report, tookMs: Math.round(performance.now() - t0) });
}
