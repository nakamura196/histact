/**
 * Mount a route handler (worker/src/api/**\/route.ts) on Hono.
 *
 * A handler is `(request: Request, { params: Promise<P> }) => Response`, the
 * shape the API was written in when it ran on Next's App Router. Keeping it
 * means each handler stays a plain Request → Response function that does not
 * depend on Hono.
 */
import type { Context, Handler } from 'hono';

// Each handler declares its own params shape ({ id: string }, …); the adapter cannot know it statically.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteHandler = (request: Request, ctx: { params: Promise<any> }) => Promise<Response> | Response;

/**
 * @param catchAll name of a catch-all segment; Hono matches it as `*`, and it
 *   is handed to the handler as a string[] (`storage/:storageId/*` → `path`).
 */
export function mount(handler: RouteHandler, opts: { catchAll?: string } = {}): Handler {
  return async (c: Context) => {
    const params: Record<string, string | string[]> = { ...c.req.param() };
    if (opts.catchAll) {
      const prefix = c.req.routePath.replace(/\/\*$/, '');
      const resolved = prefix.replace(/:([A-Za-z0-9_]+)/g, (_, k: string) => encodeURIComponent(String(params[k] ?? '')));
      const rest = new URL(c.req.url).pathname.slice(resolved.length).replace(/^\/+/, '');
      if (rest) params[opts.catchAll] = rest.split('/').map(decodeURIComponent);
    }
    return handler(c.req.raw, { params: Promise.resolve(params) });
  };
}
