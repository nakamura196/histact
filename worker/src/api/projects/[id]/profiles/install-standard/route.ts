import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { assertCanWrite } from '@/lib/store/access';
import { jsonError } from '@/lib/store/http';
import { installStandardProfiles } from '@/lib/store/profiles';

export const dynamic = 'force-dynamic';

/**
 * POST /api/projects/{id}/profiles/install-standard[?dryRun=1]
 * Body (optional JSON): { locale?: "ja"|"en", only?: string[] }  (`only` = standard ids or class IRIs)
 *
 * Installs 標準の入力項目 (一次史料, 人, 場所・所蔵機関, 歴史的知見, and the work kinds)
 * for every class that has no profile yet. Idempotent.
 * → 200 (dryRun or nothing created) / 201 { created: [{ id, label, targetClass }], skipped: [{ targetClass, label, profileId, reason }], dryRun }
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;
  const { id: projectId } = await params;
  const access = await assertCanWrite(user, projectId);
  if (!access.ok) return access.response;

  const body = (await request.json().catch(() => ({}))) as { locale?: unknown; only?: unknown } | null;
  const locale = body?.locale === 'en' ? 'en' : 'ja';
  if (body?.only !== undefined && !(Array.isArray(body.only) && body.only.every((v) => typeof v === 'string'))) {
    return jsonError(400, 'only は文字列の配列で指定してください');
  }
  const dryRun = ['1', 'true'].includes(new URL(request.url).searchParams.get('dryRun') ?? '');
  const result = await installStandardProfiles(projectId, user.id, { locale, dryRun, only: body?.only as string[] | undefined });
  return Response.json({ ...result, dryRun }, { status: !dryRun && result.created.length ? 201 : 200 });
}
