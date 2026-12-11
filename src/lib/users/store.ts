/**
 * Display names of users (table user_profiles). Server only.
 *
 * A cache of what GakuNin RDM calls each user, so screens can say
 * 「史料 花子 さんが」 instead of the stored user id. Filled at sign-in
 * (authOptions.ts) and from a project's RDM contributors (GET /api/users/names).
 */
import { prisma } from '@/lib/db';
import { createRdmClient } from '@/lib/rdm/client';

const MAX_NAME = 200;
/** Placeholders RDM / next-auth use when there is no real name. */
const NOT_A_NAME = new Set(['', 'No Name', 'unknown']);

export function cleanName(name: string | null | undefined): string | null {
  const n = (name ?? '').trim().slice(0, MAX_NAME);
  return NOT_A_NAME.has(n) ? null : n;
}

/** Remember (or update) one user's display name. Never throws. */
export async function rememberUserName(id: string | null | undefined, name: string | null | undefined): Promise<void> {
  const clean = cleanName(name);
  if (!id || !clean) return;
  try {
    await prisma.userProfile.upsert({ where: { id }, create: { id, name: clean }, update: { name: clean } });
  } catch (err) {
    console.error('Failed to store user name:', err);
  }
}

export async function getUserNames(ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const rows = await prisma.userProfile.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}

/** Per project, when contributors were last copied from RDM (per server process). */
const contributorsSyncedAt = new Map<string, number>();
const CONTRIBUTORS_TTL_MS = 10 * 60 * 1000;

/**
 * Copy the display names of a project's RDM contributors (first 100) using the
 * caller's RDM token. At most once per project every 10 minutes; failures are
 * ignored (names are only a nicety).
 */
export async function syncContributorNames(projectId: string, accessToken: string): Promise<void> {
  const last = contributorsSyncedAt.get(projectId);
  if (last && Date.now() - last < CONTRIBUTORS_TTL_MS) return;
  contributorsSyncedAt.set(projectId, Date.now());
  try {
    const rdm = await createRdmClient({ accessToken, timeoutMs: 5000 }).listContributors(projectId, { perPage: 100 });
    for (const c of rdm.data) {
      const user = c.embeds?.users?.data;
      if (user?.id) await rememberUserName(user.id, user.attributes?.full_name);
    }
  } catch (err) {
    console.warn('Could not read contributor names from RDM:', err instanceof Error ? err.message : err);
  }
}
