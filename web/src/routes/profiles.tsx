/**
 * Work package P4 "form settings": profile list, new and edit pages.
 * The existing client pages are reused as they are.
 */
import type { RouteObject } from 'react-router';

export function profilesRoutes(): RouteObject[] {
  return [
    { path: 'profiles', lazy: () => import('../pages/projects/[id]/profiles/page').then((m) => ({ Component: m.default })) },
    { path: 'profiles/new', lazy: () => import('../pages/projects/[id]/profiles/new/page').then((m) => ({ Component: m.default })) },
    { path: 'profiles/:profileId/edit', lazy: () => import('../pages/projects/[id]/profiles/[profileId]/edit/page').then((m) => ({ Component: m.default })) },
  ];
}
