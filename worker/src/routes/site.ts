/**
 * Work package P1 "site & account": GET /api/openapi.json.
 *
 * The document is generated at build time (scripts/build/static-assets.ts,
 * run by `npm run web:build`) into web/dist/openapi.json. This route returns
 * that asset, so the zod-based generator never runs (or ships) in the Worker.
 * /api/me, /api/api-keys and the pages about, api-docs and profile need no
 * route of their own here (the first two are in core.ts).
 */
import { Hono } from 'hono';
import type { Env } from '../env';

export const site = new Hono<{ Bindings: Env }>();

site.get('/openapi.json', async (c) => {
  const res = await c.env.ASSETS.fetch(new URL('/openapi.json', c.req.url));
  // A missing asset would otherwise come back as the SPA's index.html.
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) {
    return c.json({ error: 'OpenAPI document not built (run npm run web:build)', code: 'not_built' }, 503);
  }
  return new Response(res.body, {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=300',
      'Access-Control-Allow-Origin': '*',
    },
  });
});
