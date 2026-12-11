import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { errors, json } from '../responses';
import { z } from '../zod';

const TAG = 'API keys';
const SESSION_ONLY: Array<Record<string, string[]>> = [{ sessionCookie: [] }];

const ApiKey = z
  .object({
    id: z.string(),
    prefix: z.string().openapi({ description: '識別用の先頭部分（hisrepo_xxxx）' }),
    label: z.string().nullable(),
    createdAt: z.string(),
    lastUsedAt: z.string().nullable(),
  })
  .catchall(z.unknown())
  .openapi('ApiKey');

export function registerApiKeyPaths(registry: OpenAPIRegistry) {
  registry.registerPath({
    method: 'get',
    path: '/api/api-keys',
    tags: [TAG],
    summary: 'API キー一覧 / List API keys',
    security: [{ bearerApiKey: [] }, ...SESSION_ONLY],
    responses: { 200: json('一覧（平文のキーは含みません）', z.object({ data: z.array(ApiKey) })), ...errors(401) },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/api-keys',
    tags: [TAG],
    summary: 'API キー発行 / Create an API key（ブラウザのみ）',
    description: '平文のキーは応答の `plaintext` に一度だけ含まれます。1Password などに保存してください。',
    security: SESSION_ONLY,
    request: {
      body: { content: { 'application/json': { schema: z.object({ label: z.string().optional() }), example: { label: '研究室 PC の CLI' } } } },
    },
    responses: {
      200: json('発行しました', z.object({ data: ApiKey.extend({ plaintext: z.string() }) })),
      ...errors(401, 403),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/api-keys/{keyId}',
    tags: [TAG],
    summary: 'API キー失効 / Revoke an API key（ブラウザのみ）',
    security: SESSION_ONLY,
    request: { params: z.object({ keyId: z.string().openapi({ param: { name: 'keyId', in: 'path' } }) }) },
    responses: { 200: json('失効しました', z.object({ ok: z.boolean() })), ...errors(401, 403, 404) },
  });
}
