/**
 * The page tree, mounted twice: at `/` (Japanese, no prefix) and at `/en`.
 * The page files are in web/src/pages/, in folders that mirror the URL
 * (`projects/[id]/timeline/page.tsx` ↔ `/projects/:id/timeline`).
 *
 * Every page is a lazy route, so each page is its own chunk. The routes are
 * grouped by area in web/src/routes/.
 */
import type { RouteObject } from 'react-router';
import { coreRoutes } from './routes/core';
import { siteRoutes } from './routes/site';
import { NotFound, NotPorted } from './pages/placeholders';

export function pageRoutes(): RouteObject[] {
  return [
    ...coreRoutes(),
    ...siteRoutes(),
    // Work packages: spread your routes here (one line each).
    { path: '*', element: <NotFound /> },
  ];
}

export { NotPorted };
