/**
 * Route params, search params and the router, on React Router (the API the
 * pages were written against when they ran on Next's `next/navigation`).
 *
 * Catch-all segments: a route declared as `storage/:storageId/*` with
 * `handle: { catchAll: 'path' }` exposes the rest of the URL as
 * `params.path: string[]`, like Next's `[[...path]]`.
 */
import { useMemo } from 'react';
import {
  useLocation,
  useMatches,
  useNavigate,
  useParams as useRouterParams,
  useSearchParams as useRouterSearchParams,
} from 'react-router';

export function useParams<T extends Record<string, string | string[]> = Record<string, string | string[]>>(): T {
  const params = useRouterParams();
  const matches = useMatches();
  return useMemo(() => {
    const out: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(params)) if (k !== '*' && v !== undefined) out[k] = v;
    const splat = params['*'];
    const name = [...matches].reverse().map((m) => (m.handle as { catchAll?: string } | undefined)?.catchAll).find(Boolean);
    if (name && splat) out[name] = splat.split('/').filter(Boolean);
    return out as T;
  }, [params, matches]);
}

export function useSearchParams(): URLSearchParams {
  return useRouterSearchParams()[0];
}

/** Full path, including the /en prefix (as Next's usePathname from next/navigation). */
export function usePathname(): string {
  return useLocation().pathname;
}

export function useRouter() {
  const navigate = useNavigate();
  return useMemo(
    () => ({
      push: (href: string) => navigate(href),
      replace: (href: string) => navigate(href, { replace: true }),
      back: () => navigate(-1),
      forward: () => navigate(1),
      // Pages fetch their data in effects; a reload is the faithful equivalent of re-running the server.
      refresh: () => window.location.reload(),
      prefetch: () => {},
    }),
    [navigate]
  );
}
