/**
 * GET /api/me — who am I, and where can my API key write?
 *
 * 200 {
 *   user: { id, name, email },
 *   authMethod: "session" | "apikey" | "rdm_token",   // rdm_token: GakuNin RDM token as the bearer (checked live, no 7-day rule)
 *   apiKey: { id, prefix, label } | null,           // when authenticated by API key
 *   session: { rdmTokenExpiresAt: string|null } | null,
 *   policy: { apiKeyWriteTtlDays, apiKeyReadTtlDays },
 *   projects: Array<{
 *     id, title, rdmSyncedAt,
 *     permissions, verifiedAt, apiKeyCanWrite, apiKeyWriteExpiresAt
 *   }>
 * }
 *
 * `projects` comes from the Postgres cache of GakuNin RDM permissions, which
 * is refreshed whenever the user opens the project list or a project in a
 * browser. `apiKeyCanWrite: false` with `permissions` containing "write"
 * means the verification is older than 7 days: open the project in a browser.
 */
import { currentSession } from '@/lib/session-scope';
import { prisma } from '@/lib/db';
import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { API_KEY_PERMISSION_TTL_MS, API_KEY_READ_TTL_MS } from '@/lib/store/access';
import { membershipInfo } from '@/lib/rdm/projects';

export const dynamic = 'force-dynamic';

const DAY = 24 * 60 * 60 * 1000;

export async function GET(request: Request) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;

  let rdmTokenExpiresAt: string | null = null;
  if (user.authMethod === 'session') {
    const session = currentSession();
    if (session?.accessTokenExpires) rdmTokenExpiresAt = new Date(session.accessTokenExpires).toISOString();
  }

  const members = await prisma.projectMember.findMany({
    where: { userId: user.id, NOT: { permissions: { isEmpty: true } } },
    include: { project: { select: { title: true, rdmSyncedAt: true } } },
    orderBy: [{ verifiedAt: 'desc' }, { projectId: 'asc' }],
  });

  return Response.json({
    user: { id: user.id, name: user.authMethod === 'apikey' ? null : user.name, email: user.email },
    authMethod: user.authMethod,
    apiKey: user.apiKey ?? null,
    session: user.authMethod === 'session' ? { rdmTokenExpiresAt } : null,
    policy: { apiKeyWriteTtlDays: API_KEY_PERMISSION_TTL_MS / DAY, apiKeyReadTtlDays: API_KEY_READ_TTL_MS / DAY },
    projects: members.map((m) => ({
      id: m.projectId,
      title: m.project.title,
      rdmSyncedAt: m.project.rdmSyncedAt?.toISOString() ?? null,
      ...membershipInfo(m),
    })),
  });
}
