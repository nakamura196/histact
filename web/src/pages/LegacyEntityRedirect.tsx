import { Navigate, useLocation, useParams } from 'react-router';
import { useLocale } from 'use-intl';
import { localizePath } from '@/i18n/routing';
import { legacyDetailHref } from '@/lib/store/links';

/** Legacy URL (/projects/:id/entity/<resourceId | localName?uri=>): goes to the canonical detail page. */
export default function LegacyEntityRedirect() {
  const { id = '', entityId = '' } = useParams();
  const { search } = useLocation();
  const locale = useLocale();
  const uri = new URLSearchParams(search).get('uri') ?? undefined;
  const href = legacyDetailHref({ projectId: id, kind: 'entity', instanceId: entityId, uri });
  return <Navigate replace to={localizePath(href, locale)} />;
}
