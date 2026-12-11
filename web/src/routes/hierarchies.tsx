/**
 * Work package P3 "hierarchies": class hierarchy pages for activities, agents
 * and entities, under /projects/:id. The `[type]/[instanceId]` URLs are
 * old addresses; they render <Navigate> to the record's detail page.
 */
import { Navigate, useParams, useSearchParams } from 'react-router';
import { useLocale } from 'use-intl';
import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router';
import { legacyDetailHref } from '@/lib/store/links';
import { localizePath } from '@/i18n/routing';

type Kind = 'activity' | 'agent' | 'entity';
type Page = () => Promise<{ default: ComponentType }>;

function LegacyDetailRedirect({ kind }: { kind: Kind }) {
  const { id = '', type = '', instanceId = '' } = useParams();
  const [search] = useSearchParams();
  const locale = useLocale();
  const href = legacyDetailHref({ projectId: id, kind, instanceId, uri: search.getAll('uri')[0], hierarchyType: type });
  return <Navigate replace to={localizePath(href, locale)} />;
}

function group(kind: Kind, listPage: Page, typePage: Page): RouteObject[] {
  const seg = `${kind}-hierarchy`;
  const lazy = (load: Page) => () => load().then((m) => ({ Component: m.default }));
  return [
    { path: seg, lazy: lazy(listPage) },
    { path: `${seg}/:type`, lazy: lazy(typePage) },
    { path: `${seg}/:type/:instanceId`, element: <LegacyDetailRedirect kind={kind} /> },
  ];
}

export function hierarchyRoutes(): RouteObject[] {
  return [
    ...group(
      'activity',
      () => import('../pages/projects/[id]/activity-hierarchy/page'),
      () => import('../pages/projects/[id]/activity-hierarchy/[type]/page')
    ),
    ...group(
      'agent',
      () => import('../pages/projects/[id]/agent-hierarchy/page'),
      () => import('../pages/projects/[id]/agent-hierarchy/[type]/page')
    ),
    ...group(
      'entity',
      () => import('../pages/projects/[id]/entity-hierarchy/page'),
      () => import('../pages/projects/[id]/entity-hierarchy/[type]/page')
    ),
  ];
}
