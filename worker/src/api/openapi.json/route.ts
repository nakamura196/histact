import { buildOpenApiDocument } from '@/lib/openapi';

let cached: ReturnType<typeof buildOpenApiDocument> | null = null;

/** GET /api/openapi.json — OpenAPI 3.1 document (public, no auth). */
export function GET() {
  cached ??= buildOpenApiDocument();
  return Response.json(cached, {
    headers: { 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' },
  });
}
