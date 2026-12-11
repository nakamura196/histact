/**
 * Locale-aware links and navigation on React Router.
 *
 * Japanese has no prefix (`/projects/x`), English is under `/en`
 * (`/en/projects/x`); the same URLs as the earlier Next app. `href`s given to
 * Link / router are locale-less paths.
 */
import { forwardRef, useMemo, type AnchorHTMLAttributes } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router';
import { useLocale } from 'use-intl';

export const routing = {
  locales: ['en', 'ja'] as const,
  defaultLocale: 'ja' as const,
  localePrefix: 'as-needed' as const,
};

export type AppLocale = (typeof routing.locales)[number];

type Href = string | { pathname: string; query?: Record<string, string | number | boolean | undefined> };

function hrefToString(href: Href): string {
  if (typeof href === 'string') return href;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(href.query ?? {})) if (v !== undefined) q.set(k, String(v));
  const qs = q.toString();
  return qs ? `${href.pathname}?${qs}` : href.pathname;
}

/** `/projects/x` → `/en/projects/x` for English; absolute URLs and hashes pass through. */
export function localizePath(path: string, locale: string): string {
  if (!path.startsWith('/')) return path;
  if (locale === routing.defaultLocale) return path;
  return path === '/' ? `/${locale}` : `/${locale}${path}`;
}

/** Strip the locale prefix: `/en/projects/x` → `/projects/x`. */
export function stripLocale(pathname: string): string {
  const m = pathname.match(/^\/(en|ja)(\/.*)?$/);
  return m ? m[2] || '/' : pathname;
}

export function getPathname({ href, locale }: { href: Href; locale: string }): string {
  return localizePath(hrefToString(href), locale);
}

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: Href;
  locale?: string;
  replace?: boolean;
};

export const Link = forwardRef<HTMLAnchorElement, LinkProps>(function Link(
  { href, locale, replace, ...rest },
  ref
) {
  const current = useLocale();
  const to = localizePath(hrefToString(href), locale ?? current);
  if (/^[a-z]+:/i.test(to)) return <a ref={ref} href={to} {...rest} />;
  return <RouterLink ref={ref} to={to} replace={replace} {...rest} />;
});

/** Path without the locale prefix (as next-intl's usePathname). */
export function usePathname(): string {
  return stripLocale(useLocation().pathname);
}

export function useRouter() {
  const navigate = useNavigate();
  const current = useLocale();
  return useMemo(
    () => ({
      push: (href: Href, opts?: { locale?: string }) => navigate(localizePath(hrefToString(href), opts?.locale ?? current)),
      replace: (href: Href, opts?: { locale?: string }) =>
        navigate(localizePath(hrefToString(href), opts?.locale ?? current), { replace: true }),
      back: () => navigate(-1),
      forward: () => navigate(1),
      refresh: () => window.location.reload(),
      prefetch: () => {},
    }),
    [navigate, current]
  );
}
