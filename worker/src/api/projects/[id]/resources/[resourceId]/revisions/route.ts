import { authorizeProjectRead } from '@/lib/auth-helper';
import { prisma } from '@/lib/db';
import { listRevisions } from '@/lib/store/resources';

export const dynamic = 'force-dynamic';

/**
 * `resource` describes the record itself (also when it is deleted), so the
 * first version of an imported record can show when and by whom it was added.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string; resourceId: string }> }) {
  const { id: projectId, resourceId } = await params;
  const read = await authorizeProjectRead(request, projectId);
  if (!read.ok) return read.response;
  const [revisions, resource] = await Promise.all([
    listRevisions(projectId, resourceId),
    prisma.resource
      .findFirst({
        where: { id: resourceId, projectId },
        select: { version: true, createdAt: true, createdBy: true, updatedAt: true, updatedBy: true, deletedAt: true },
      })
      .catch(() => null),
  ]);
  return Response.json({
    resource: resource && {
      version: resource.version,
      createdAt: resource.createdAt.toISOString(),
      createdBy: resource.createdBy,
      updatedAt: resource.updatedAt.toISOString(),
      updatedBy: resource.updatedBy,
      deletedAt: resource.deletedAt?.toISOString() ?? null,
    },
    data: revisions.map((r) => ({
      version: r.version,
      types: r.types,
      props: r.props,
      deleted: r.deleted,
      userId: r.userId,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}
