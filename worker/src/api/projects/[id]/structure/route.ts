import { authorizeProjectRead } from '@/lib/auth-helper';
import { jsonError } from '@/lib/store/http';
import { getStructure } from '@/lib/store/structure';

export const dynamic = 'force-dynamic';

/**
 * GET /api/projects/{id}/structure
 *
 * The research structure of a project: stages (HisRePO activity classes in research order) with their activities
 * and outputs, and the argument (questions ← descriptions ← findings, relations between findings).
 * Shape: see getStructure() in src/lib/store/structure.ts and the OpenAPI entry. Two reads of `resources`' rows
 * at most; no per-record lookups.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  try {
    return Response.json(await getStructure(projectId));
  } catch (error) {
    console.error('Structure API error:', error);
    return jsonError(500, error instanceof Error ? error.message : '研究の構造を取得できませんでした');
  }
}
