/** Work package P5 "search, timeline, trash": pages under /projects/:id. */
import type { RouteObject } from 'react-router';

export function searchRoutes(): RouteObject[] {
  return [
    { path: 'search', lazy: () => import('../pages/projects/[id]/search/page').then((m) => ({ Component: m.default })) },
    { path: 'timeline', lazy: () => import('../pages/projects/[id]/timeline/page').then((m) => ({ Component: m.default })) },
    { path: 'structure', lazy: () => import('../pages/projects/[id]/structure/page').then((m) => ({ Component: m.default })) },
    { path: 'trash', lazy: () => import('../pages/projects/[id]/trash/page').then((m) => ({ Component: m.default })) },
  ];
}
