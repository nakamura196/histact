/**
 * Work package P7 "import / export": pages under /projects/:id. The pages
 * parse and write Excel / Turtle in the browser; exceljs and n3 load as their
 * own chunks only when a file is read or written.
 */
import type { RouteObject } from 'react-router';

export function importExportRoutes(): RouteObject[] {
  return [
    { path: 'convert', lazy: () => import('../pages/projects/[id]/convert/page').then((m) => ({ Component: m.default })) },
    { path: 'import', lazy: () => import('../pages/projects/[id]/import/page').then((m) => ({ Component: m.default })) },
    { path: 'export', lazy: () => import('../pages/projects/[id]/export/page').then((m) => ({ Component: m.default })) },
  ];
}
