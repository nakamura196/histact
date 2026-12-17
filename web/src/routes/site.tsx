/** Work package P1 "site & account": about, API reference, profile. */
import type { RouteObject } from 'react-router';

export function siteRoutes(): RouteObject[] {
  return [
    { path: 'about', lazy: () => import('../pages/about/page').then((m) => ({ Component: m.default })) },
    { path: 'api-docs', lazy: () => import('../pages/api-docs/page').then((m) => ({ Component: m.default })) },
    { path: 'explore', lazy: () => import('../pages/explore/page').then((m) => ({ Component: m.default })) },
    { path: 'profile', lazy: () => import('../pages/profile/page').then((m) => ({ Component: m.default })) },
  ];
}
