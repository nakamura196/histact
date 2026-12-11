/**
 * GET  /api/api-keys                     — list the caller's keys { data: ApiKeyRecord[] } (lastUsedAt included)
 * POST /api/api-keys { label?: string }  — create a key (browser session only); plaintext is returned once
 */
import { authenticate, authFailureResponse } from '@/lib/auth-helper';
import { generateApiKey } from '@/lib/api-keys/generator';
import { listApiKeysByUser, createApiKey } from '@/lib/api-keys/store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;

  try {
    const keys = await listApiKeysByUser(user.id);
    return Response.json({ data: keys });
  } catch (error) {
    console.error('List API keys error:', error);
    return Response.json(
      { error: error instanceof Error ? error.message : 'Failed to list API keys' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await authenticate(request);
  if (!auth.user) return authFailureResponse(auth.failure);
  const user = auth.user;

  if (user.authMethod !== 'session') {
    return Response.json(
      { error: 'API キーの発行はブラウザからのみ可能です', code: 'session_required' },
      { status: 403 }
    );
  }

  let label: string | null = null;
  try {
    const body = await request.json().catch(() => ({}));
    if (typeof body.label === 'string' && body.label.trim()) {
      label = body.label.trim().slice(0, 100);
    }
  } catch {
    // ignore — body is optional
  }

  try {
    const generated = generateApiKey();
    const record = await createApiKey({
      userId: user.id,
      hash: generated.hash,
      prefix: generated.prefix,
      label,
    });

    return Response.json({
      data: { ...record, plaintext: generated.plaintext },
    });
  } catch (error) {
    console.error('Create API key error:', error);
    return Response.json(
      { error: error instanceof Error ? error.message : 'Failed to create API key' },
      { status: 500 }
    );
  }
}
