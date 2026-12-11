/**
 * PATCH  /api/api-keys/:id  { label: string|null }  — rename a key (browser session only)
 * DELETE /api/api-keys/:id                          — revoke a key (browser session only)
 */
import { prisma } from '@/lib/db';
import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { deleteApiKey } from '@/lib/api-keys/store';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => Response.json({ error: 'Not found', code: 'not_found' }, { status: 404 });

const browserOnly = (action: string) =>
  Response.json({ error: `API キーの${action}はブラウザからのみ可能です`, code: 'session_required' }, { status: 403 });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  if (auth.user.authMethod !== 'session') return browserOnly('変更');
  const { id } = await params;
  if (!UUID_RE.test(id)) return notFound();

  const body = await request.json().catch(() => null);
  if (!body || !('label' in body) || (body.label !== null && typeof body.label !== 'string')) {
    return Response.json({ error: 'label (文字列または null) を指定してください', code: 'bad_request' }, { status: 400 });
  }
  const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 100) : null;

  try {
    const result = await prisma.apiKey.updateMany({ where: { id, userId: auth.user.id }, data: { label } });
    if (result.count === 0) return notFound();
    return Response.json({ ok: true, data: { id, label } });
  } catch (error) {
    console.error('Rename API key error:', error);
    return Response.json({ error: 'API キーの変更に失敗しました', code: 'internal_error' }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  if (auth.user.authMethod !== 'session') return browserOnly('失効');
  const { id } = await params;
  if (!UUID_RE.test(id)) return notFound();

  try {
    const removed = await deleteApiKey(auth.user.id, id);
    if (!removed) return notFound();
    return Response.json({ ok: true });
  } catch (error) {
    console.error('Delete API key error:', error);
    return Response.json({ error: 'API キーの失効に失敗しました', code: 'internal_error' }, { status: 500 });
  }
}
