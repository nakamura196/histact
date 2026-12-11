/**
 * Work package P6 "files & storage": pages under /projects/:id.
 */
import type { RouteObject } from 'react-router';

export function filesRoutes(): RouteObject[] {
  return [
    { path: 'files/:fileId', lazy: () => import('../pages/projects/[id]/files/[fileId]/page').then((m) => ({ Component: m.default })) },
    { path: 'storage', lazy: () => import('../pages/projects/[id]/storage/page').then((m) => ({ Component: m.default })) },
    {
      path: 'storage/:storageId/*',
      handle: { catchAll: 'path' },
      lazy: () => import('../pages/projects/[id]/storage/[storageId]/[[...path]]/page').then((m) => ({ Component: m.default })),
    },
  ];
}
