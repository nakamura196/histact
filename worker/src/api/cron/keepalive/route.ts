import { timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

/**
 * GET /api/cron/keepalive — one trivial query a day, so the Supabase free plan does not pause the database
 * for inactivity (it did on 2026-09-28, two weeks after the switch to Postgres). Called by Vercel Cron (vercel.json).
 * Returns { ok, at } only; reads no data. When CRON_SECRET is set, requires `Authorization: Bearer ${CRON_SECRET}`
 * (Vercel Cron sends it); without it the endpoint stays open, since it exposes nothing.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const expected = Buffer.from(`Bearer ${secret}`);
    const given = Buffer.from(request.headers.get('authorization') ?? '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return Response.json({ error: '認証が必要です' }, { status: 401 });
    }
  }
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ ok: true, at: new Date().toISOString() });
  } catch (err) {
    console.error('keepalive: database unreachable', err);
    return Response.json({ ok: false, error: 'データベースに接続できません' }, { status: 503 });
  }
}
