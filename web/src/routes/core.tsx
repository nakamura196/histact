/**
 * Work package P0 "core" (skeleton): home, project list, the project layout
 * and the project overview page.
 */
import type { RouteObject } from 'react-router';
import { projectChildren } from './project-children';

export function coreRoutes(): RouteObject[] {
  return [
    { index: true, lazy: () => import('../pages/Home').then((m) => ({ Component: m.default })) },
    { path: 'projects', lazy: () => import('../pages/projects/page').then((m) => ({ Component: m.default })) },
    {
      path: 'projects/:id',
      lazy: () => import('../pages/ProjectLayout').then((m) => ({ Component: m.default })),
      children: [
        { index: true, lazy: () => import('../pages/projects/[id]/page').then((m) => ({ Component: m.default })) },
        // Other project pages: web/src/routes/project-children.ts
        ...projectChildren(),
      ],
    },
  ];
}
