/**
 * Cron Triggers (wrangler.jsonc `triggers.crons`), replacing Vercel Cron.
 *
 * - keepalive: one trivial query a day so the Supabase free plan does not
 *   pause the database (same as /api/cron/keepalive).
 */
import { prisma, runWithDatabase } from '@/lib/db';
import { databaseUrl, type Env } from './env';

export const CRON_KEEPALIVE = '17 3 * * *';

export async function keepalive(env: Env): Promise<void> {
  const { close } = await runWithDatabase(databaseUrl(env), async () => {
    await prisma.$queryRaw`SELECT 1`;
  });
  await close();
}

export async function scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
  switch (controller.cron) {
    case CRON_KEEPALIVE:
      ctx.waitUntil(keepalive(env).catch((err) => console.error('keepalive: database unreachable', err)));
      break;
    default:
      console.warn('unknown cron', controller.cron);
  }
}
