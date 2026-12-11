/**
 * Work package P2 "records": activities, entities, agents, history and the
 * legacy entity redirect. Registered under /projects/:id (see project-children.ts).
 */
import type { RouteObject } from 'react-router';

const page = (loader: () => Promise<{ default: React.ComponentType }>): Pick<RouteObject, 'lazy'> => ({
  lazy: () => loader().then((m) => ({ Component: m.default })),
});

export function recordsRoutes(): RouteObject[] {
  return [
    { path: 'activities', ...page(() => import('../pages/projects/[id]/activities/page')) },
    { path: 'activities/new', ...page(() => import('../pages/projects/[id]/activities/new/page')) },
    { path: 'activities/:activityId', ...page(() => import('../pages/projects/[id]/activities/[activityId]/page')) },
    { path: 'activities/:activityId/edit', ...page(() => import('../pages/projects/[id]/activities/[activityId]/edit/page')) },
    { path: 'entities', ...page(() => import('../pages/projects/[id]/entities/page')) },
    { path: 'entities/new', ...page(() => import('../pages/projects/[id]/entities/new/page')) },
    { path: 'entities/:resourceId', ...page(() => import('../pages/projects/[id]/entities/[resourceId]/page')) },
    { path: 'entities/:resourceId/edit', ...page(() => import('../pages/projects/[id]/entities/[resourceId]/edit/page')) },
    { path: 'agents', ...page(() => import('../pages/projects/[id]/agents/page')) },
    { path: 'agents/new', ...page(() => import('../pages/projects/[id]/agents/new/page')) },
    { path: 'agents/:resourceId', ...page(() => import('../pages/projects/[id]/agents/[resourceId]/page')) },
    { path: 'agents/:resourceId/edit', ...page(() => import('../pages/projects/[id]/agents/[resourceId]/edit/page')) },
    { path: 'resources/:resourceId/history', ...page(() => import('../pages/projects/[id]/resources/[resourceId]/history/page')) },
    { path: 'entity/:entityId', ...page(() => import('../pages/LegacyEntityRedirect')) },
  ];
}
