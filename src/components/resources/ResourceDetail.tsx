'use client';

import { useCanWrite } from '@/components/layout/ProjectAccess';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from '@/lib/navigation';
import { useLocale, useTranslations } from 'use-intl';
import { FaChevronDown, FaCopy, FaEdit, FaEllipsisH, FaExternalLinkAlt, FaHistory, FaLink, FaPlay, FaTrash } from 'react-icons/fa';
import { Link, useRouter } from '@/i18n/routing';
import { ActivityNetworkGraph } from '@/components/projects/ActivityNetworkGraph';
import { SkeletonList, ValueLink, isUuid } from '@/components/projects/browse/shared';
import { ASSOCIATED_MEDIA, MEDIA_OBJECT } from '@/lib/attachments/model';
import { NS, RDF_TYPE } from '@/lib/rdf/terms';
import { DETAIL_SEGMENT, isSafeFrom, resourceEditHref, resourceHistoryHref, resourceHref } from '@/lib/store/links';
import type { IncomingRelation, PropertyItem, RelatedItem, ResourceDetail as Detail } from '@/lib/store/queries';
import { CLASS_TERMS, asLocale, kindLabel } from '@/lib/ui/glossary';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { dateTextPredicate, isDateTextPredicate, textForValue } from '@/lib/dates';
import { useUserNames, userLabel } from '@/lib/users/useUserNames';
import type { Profile } from '@/types/activity';
import AttachedFileDetail from './attachments/AttachedFileDetail';
import AttachedFiles from './attachments/AttachedFiles';
import DeleteResourceButton from './DeleteResourceButton';
import UsedInWork, { PROV_USED } from './UsedInWork';
import { entityGroup } from '@/lib/store/classify';
import { deriveNotebookLinks } from '@/lib/notebook/binder';
import { ApiError, fetchProfile, loadResource } from './lib/api';
import { RDFS_LABEL, SCHEMA_DESCRIPTION, buildFields } from './lib/fields';
import {
  KIND_INFO,
  SYSTEM_PREDICATES,
  compactIri,
  fieldLabel,
  formatDateTime,
  formatDateValue,
  isDateValue,
  isEditableKind,
  typeLabel,
} from './lib/labels';
import type { EditableKind } from './lib/types';
import { BackLink, Card, ErrorBox, KindIcon, NoticeBox, Page, TypeBadge, buttonClass } from './ui';

/** Shown in the "related" sections of an activity instead of the property tables. */
const ACTIVITY_RELATED = new Set([`${NS.prov}used`, `${NS.prov}generated`, `${NS.prov}influenced`]);
const PLAIN_DATATYPES = new Set([`${NS.xsd}string`, `${NS.rdf}langString`]);

const RELATED_SECTIONS: Array<{ key: keyof NonNullable<Detail['related']>; title: 'relatedGenerated' | 'relatedUsed' | 'relatedInfluenced'; hint: string }> = [
  { key: 'used', title: 'relatedUsed', hint: 'prov:used' },
  { key: 'generated', title: 'relatedGenerated', hint: 'prov:generated / prov:wasGeneratedBy' },
  { key: 'influenced', title: 'relatedInfluenced', hint: 'prov:influenced / prov:wasInfluencedBy' },
];

/** `inverseOf`: the value is not stored here but read from the other record's inverse property (INVERSE_PREDICATES). */
type ShownItem = PropertyItem & { written?: string; inverseOf?: string };
type Row = { key: string; profileName: string | null; serverLabel: string | null; predicate: string; items: ShownItem[]; required?: boolean };
type Loaded = { detail: Detail; profile: Profile | null };
type LoadError = { status: number | null; message: string };

async function fetchDetail(projectId: string, query: string): Promise<Detail> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/entity?${query}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, { error: body?.error || `HTTP ${res.status}` });
  return body as Detail;
}

/**
 * The detail page of a project resource: /projects/{id}/{activities|entities|agents}/{resourceId}.
 * `resourceId` may also be a local name (with or without ?uri=) from links minted from IRIs;
 * the page then replaces the URL with the canonical one.
 */
export default function ResourceDetail({ projectId, resourceId, kind: routeKind }: { projectId: string; resourceId: string; kind: EditableKind }) {
  const canWrite = useCanWrite();
  const router = useRouter();
  const t = useTranslations('DetailPage');
  const tc = useTranslations('DetailCommon');
  const locale = useLocale();
  const { advanced } = useAdvancedMode();
  const searchParams = useSearchParams();
  const uriParam = searchParams.get('uri');
  const from = searchParams.get('from');
  const [state, setState] = useState<{ key: string; data: Loaded | null; error: LoadError | null } | null>(null);
  const loadKey = `${projectId}|${resourceId}|${uriParam ?? ''}`;
  // Bumped after an in-page change (e.g. attaching a file) to re-read the detail without clearing the page.
  const [refreshTick, setRefreshTick] = useState(0);
  const refresh = useCallback(() => setRefreshTick((n) => n + 1), []);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const decoded = decodeURIComponent(resourceId);
        const query = isUuid(decoded)
          ? `resourceId=${encodeURIComponent(decoded)}`
          : uriParam
            ? `uri=${encodeURIComponent(uriParam)}`
            : `resourceId=${encodeURIComponent((await loadResource(projectId, decoded)).id)}`;
        const detail = await fetchDetail(projectId, query);
        const canonical = resourceHref(projectId, { id: detail.resourceId, kind: detail.kind, types: detail.types }, { from });
        const segment = isEditableKind(detail.kind) ? DETAIL_SEGMENT[detail.kind] : DETAIL_SEGMENT.entity;
        if (detail.kind === 'profile' || segment !== KIND_INFO[routeKind].segment || decoded !== detail.resourceId) {
          router.replace(canonical);
          if (detail.kind === 'profile') return;
        }
        const profile = detail.types[0] ? await fetchProfile(projectId, detail.types[0]) : null;
        if (alive) setState({ key: loadKey, data: { detail, profile }, error: null });
      } catch (err) {
        if (!alive) return;
        const status = err instanceof ApiError ? err.status : null;
        setState({ key: loadKey, data: null, error: { status, message: err instanceof Error ? err.message : '' } });
      }
    })();
    return () => {
      alive = false;
    };
    // `from` only affects the back link; `routeKind` / router are stable for a mounted page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadKey, refreshTick]);

  const current = state?.key === loadKey ? state : null;
  const data = current?.data ?? null;
  const detail = data?.detail;
  const kind: EditableKind = detail && isEditableKind(detail.kind) ? detail.kind : routeKind;
  const userName = useUserNames([detail?.createdBy, detail?.updatedBy], projectId);

  const back = isSafeFrom(from) ? (
    <BackLink href={`/projects/${projectId}/${from}`}>{from === 'timeline' ? t('backToTimeline') : t('backToList')}</BackLink>
  ) : detail?.types.includes(MEDIA_OBJECT) ? (
    <BackLink href={`/projects/${projectId}/entities?group=file`}>{t('backToFiles')}</BackLink>
  ) : detail && !isEditableKind(detail.kind) ? (
    <BackLink href={`/projects/${projectId}/search?kind=${detail.kind}`}>{t('backToSearch')}</BackLink>
  ) : (
    <BackLink href={`/projects/${projectId}/${KIND_INFO[kind].segment}`}>{t('backToKindList', { kind: kindLabel(kind, lc(locale)) })}</BackLink>
  );

  const sections = useMemo(() => (data ? buildSections(data) : null), [data]);

  const notebookLinks = useMemo(() => {
    if (!detail) return [];
    const urlPreds = new Set([`${NS.schema}codeRepository`, `${NS.schema}url`, `${NS.schema}sameAs`, 'https://schema.org/codeRepository', 'https://schema.org/url', 'https://schema.org/sameAs']);
    const urls = detail.properties.filter((p) => urlPreds.has(p.predicate)).map((p) => p.value);
    const version = detail.properties.find((p) => p.predicate === `${NS.schema}version` || p.predicate === 'https://schema.org/version')?.value ?? null;
    return deriveNotebookLinks({ urls, types: detail.types, version, label: detail.label });
  }, [detail]);

  if (current?.error) {
    const { status, message } = current.error;
    return (
      <Page back={back}>
        {status === 404 && isUuid(decodeURIComponent(resourceId)) ? (
          <NoticeBox tone="warn">
            <p>{t('notViewable')}</p>
            <p className="mt-2">
              {t.rich('notViewableRestore', {
                link: (chunks) => (
                  <Link href={`/projects/${projectId}/trash`} className="underline">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          </NoticeBox>
        ) : (
          <ErrorBox message={message || tc('loadFailed')} />
        )}
      </Page>
    );
  }
  if (!detail || !sections) {
    return (
      <Page back={back}>
        <SkeletonList rows={1} className="h-36 mb-6" />
        <SkeletonList rows={6} className="h-10" />
      </Page>
    );
  }

  const edit = resourceEditHref(projectId, { id: detail.resourceId, kind: detail.kind, types: detail.types });
  // Sources (not places or files) get 「この記録を使った作業」, which lists the prov:used links itself.
  const isSource = detail.kind === 'entity' && entityGroup(detail.types) === 'source';
  const usedBy = isSource ? detail.incomingRelations.filter((r) => r.predicate === PROV_USED && r.kind === 'activity') : [];
  // Links already shown under a field through the inverse property (an activity's できた成果 → どの作業から生まれたか).
  const shownInverse = (r: IncomingRelation) => detail.inferredProperties.some((i) => i.value === r.uri && i.inverseOf === r.predicate);
  const incoming =
    detail.kind === 'activity'
      ? detail.incomingRelations.filter((r) => r.predicate !== `${NS.prov}wasGeneratedBy` && r.predicate !== `${NS.prov}wasInfluencedBy`)
      : detail.incomingRelations.filter((r) => !usedBy.includes(r) && !shownInverse(r));
  const unknownUser = tc('unknownUser');
  const updatedName = userLabel(detail.updatedBy, userName(detail.updatedBy), advanced, unknownUser);
  const updatedDate = formatDateTime(detail.updatedAt, locale);
  const createdName = userLabel(detail.createdBy, userName(detail.createdBy), advanced, unknownUser);
  const createdDate = formatDateTime(detail.createdAt, locale);
  const createdLine = createdName ? t('createdBy', { date: createdDate, name: createdName }) : t('createdAt', { date: createdDate });
  const historyAndCopy: MenuItem[] = [
    { key: 'history', icon: <FaHistory aria-hidden />, label: t('history'), href: resourceHistoryHref(projectId, { id: detail.resourceId }) },
    { key: 'copy', icon: <FaCopy aria-hidden />, label: t('copyIdentifier'), copy: detail.uri },
  ];

  if (detail.types.includes(MEDIA_OBJECT)) {
    return (
      <Page back={back}>
        <AttachedFileDetail
          projectId={projectId}
          detail={detail}
          onChanged={refresh}
          actions={<MoreActions label={t('moreActions')} items={historyAndCopy} />}
          details={<PropertyTable projectId={projectId} rows={sections.otherRows} />}
        />
      </Page>
    );
  }

  return (
    <Page back={back}>
      <div className="space-y-6">
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 basis-72">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                {isEditableKind(detail.kind) && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300">
                    <KindIcon kind={detail.kind} className="text-blue-600 dark:text-blue-400" />
                    {kindLabel(detail.kind, lc(locale), true)}
                  </span>
                )}
                {detail.typeInfo.map((ti) => (
                  <span key={ti.uri} title={advanced ? ti.uri : undefined}>
                    <TypeBadge>{typeLabel(ti.uri, locale, ti.label)}</TypeBadge>
                  </span>
                ))}
              </div>
              <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100 break-words">{detail.label}</h1>
              {detail.description && detail.description !== detail.label && (
                <p className="mt-3 text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words">{detail.description}</p>
              )}
              {advanced && (
                <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                  <code className="font-mono break-all" data-testid="resource-iri">
                    {detail.uri}
                  </code>
                  <CopyButton text={detail.uri} label={t('copyIdentifier')} compact />
                </p>
              )}
              <p className="mt-2 text-sm text-gray-600 dark:text-gray-400" data-testid="detail-updated">
                {tc('version', { n: detail.version })}
                {' ・ '}
                {detail.version === 1
                  ? createdLine
                  : updatedName
                    ? t('updatedBy', { date: updatedDate, name: updatedName })
                    : t('updatedAt', { date: updatedDate })}
                {advanced && <span className="ml-2 font-mono text-xs text-gray-400">{detail.updatedAt}</span>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canWrite && edit && (
                <Link href={edit} className={buttonClass.primary}>
                  <FaEdit aria-hidden /> {t('edit')}
                </Link>
              )}
              <MoreActions
                label={t('moreActions')}
                items={[
                  ...historyAndCopy,
                  ...(canWrite && isEditableKind(detail.kind)
                    ? [{ key: 'delete', icon: <FaTrash aria-hidden />, label: t('delete'), onSelect: () => setDeleting(true) }]
                    : []),
                ]}
              />
            </div>
          </div>
          {isEditableKind(detail.kind) && deleting && (
            <div className="mt-4">
              <DeleteResourceButton
                projectId={projectId}
                kind={detail.kind}
                open={deleting}
                onCancel={() => setDeleting(false)}
                resource={{ id: detail.resourceId, version: detail.version, uri: detail.uri, label: detail.label, props: {} }}
              />
            </div>
          )}
        </Card>

        <Card>
          <SectionTitle hint={advanced && !data.profile && isEditableKind(detail.kind) ? t('noProfileHint') : undefined}>{t('fields')}</SectionTitle>
          {data.profile ? (
            <>
              <PropertyTable projectId={projectId} rows={sections.profileRows} />
              {sections.otherRows.length > 0 && (
                <div className="mt-8">
                  <SectionTitle hint={t('otherFieldsHint')}>{t('otherFields')}</SectionTitle>
                  <PropertyTable projectId={projectId} rows={sections.otherRows} />
                </div>
              )}
            </>
          ) : sections.otherRows.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">{t('noFields')}</p>
          ) : (
            <PropertyTable projectId={projectId} rows={sections.otherRows} />
          )}
          <SystemDates
            createdAt={detail.createdAt}
            updatedAt={detail.updatedAt}
            createdBy={createdName}
            updatedBy={updatedName}
          />
        </Card>

        {notebookLinks.length > 0 && (
          <Card>
            <SectionTitle hint={t('notebookLaunchHint')}>{t('notebookLaunchTitle')}</SectionTitle>
            <div className="flex flex-wrap gap-2">
              {notebookLinks.map((nb) => (
                <a
                  key={`${nb.provider}-${nb.url}`}
                  href={nb.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 min-h-11 px-4 rounded-lg border border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 dark:border-emerald-500 text-sm font-medium hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
                >
                  <FaPlay className="text-xs" aria-hidden />
                  <span>{nb.provider === 'binder' ? t('openInBinder') : t('openInColab')}</span>
                  <FaExternalLinkAlt className="text-xs" aria-hidden />
                </a>
              ))}
            </div>
          </Card>
        )}

        {isSource && <UsedInWork projectId={projectId} source={{ uri: detail.uri, label: detail.label }} usedBy={usedBy} onChanged={refresh} />}

        {isEditableKind(detail.kind) && !detail.types.includes(MEDIA_OBJECT) && (
          <AttachedFiles projectId={projectId} resourceId={detail.resourceId} onChanged={refresh} />
        )}

        {detail.related &&
          RELATED_SECTIONS.map(({ key, title, hint }) =>
            detail.related![key].length > 0 ? (
              <Card key={key}>
                <SectionTitle hint={advanced ? hint : undefined}>{t(title)}</SectionTitle>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {detail.related![key].map((item) => (
                    <RelatedCard key={item.uri} projectId={projectId} item={item} />
                  ))}
                </div>
              </Card>
            ) : null
          )}

        {incoming.length > 0 && (
          <Card>
            <SectionTitle hint={t('count', { count: incoming.length })}>{t('incoming')}</SectionTitle>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {incoming.map((item) => (
                <RelatedCard key={`${item.uri}|${item.predicate}`} projectId={projectId} item={item} />
              ))}
            </div>
          </Card>
        )}

        <ActivityNetworkGraph projectId={projectId} centerUri={detail.uri} />
      </div>
    </Page>
  );
}

const lc = (locale: string) => (locale === 'en' ? 'en' : 'ja');

const SOURCE_LOCATOR = `${NS.hisrepo}sourceLocator`;
const DCTERMS_SOURCE = `${NS.dcterms}source`;

/** Split the properties into profile fields (in profile order), the rest, and server timestamps. */
function buildSections({ detail, profile }: Loaded) {
  const byPredicate = new Map<string, PropertyItem[]>();
  for (const p of detail.properties) {
    if (p.predicate === RDF_TYPE) continue;
    byPredicate.set(p.predicate, [...(byPredicate.get(p.predicate) ?? []), p]);
  }
  // どの作業から生まれたか also lists activities whose できた成果 names this record (not stored here).
  for (const p of detail.inferredProperties ?? []) {
    byPredicate.set(p.predicate, [...(byPredicate.get(p.predicate) ?? []), p]);
  }
  // Single label / description are already in the header; activity links are in the related sections;
  // attached files have their own section; server timestamps are shown at the bottom.
  // The written form of a historical date (天保5年) is shown next to its value, not as a row of its own.
  const withWritten = (predicate: string, items: PropertyItem[]): ShownItem[] => {
    const texts = (byPredicate.get(dateTextPredicate(predicate)) ?? []).map((t) => t.value);
    if (texts.length === 0) return items;
    return items.map((it) => {
      const written = textForValue(it.value, texts) ?? (items.length === 1 && texts.length === 1 ? texts[0] : undefined);
      return written ? { ...it, written } : it;
    });
  };
  const hidden = (predicate: string) =>
    isDateTextPredicate(predicate) ||
    predicate === ASSOCIATED_MEDIA ||
    SYSTEM_PREDICATES.has(predicate) ||
    ((predicate === RDFS_LABEL || predicate === SCHEMA_DESCRIPTION) && byPredicate.get(predicate)?.length === 1) ||
    (detail.kind === 'activity' && ACTIVITY_RELATED.has(predicate));

  const covered = new Set<string>();
  const profileRows: Row[] = [];
  if (profile) {
    const kind = isEditableKind(detail.kind) ? detail.kind : 'entity';
    for (const f of buildFields(profile, kind)) {
      if (f.source !== 'profile') continue;
      covered.add(f.path);
      if (hidden(f.path)) continue;
      const items = withWritten(f.path, byPredicate.get(f.path) ?? []);
      profileRows.push({ key: f.path, profileName: f.label, serverLabel: items[0]?.predicateLabel ?? null, predicate: f.path, items, required: f.minCount > 0 });
    }
  }
  const otherRows: Row[] = [];
  for (const [predicate, items] of byPredicate) {
    if (!covered.has(predicate) && !hidden(predicate)) {
      otherRows.push({ key: predicate, profileName: null, serverLabel: items[0].predicateLabel, predicate, items: withWritten(predicate, items) });
    }
  }
  // Where in the source (hisrepo:sourceLocator) belongs under the source itself (dcterms:source). Without a
  // form for the class (e.g. a relation record), rows come in stored order and the two end up apart.
  const at = (p: string) => otherRows.findIndex((r) => r.predicate === p);
  const loc = at(SOURCE_LOCATOR);
  if (loc >= 0 && at(DCTERMS_SOURCE) >= 0) {
    const [row] = otherRows.splice(loc, 1);
    otherRows.splice(at(DCTERMS_SOURCE) + 1, 0, row);
  }
  return { profileRows, otherRows };
}

function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-3">
      <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{children}</h2>
      {hint && <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">{hint}</p>}
    </div>
  );
}

function PropertyTable({ projectId, rows }: { projectId: string; rows: Row[] }) {
  const locale = useLocale();
  const tc = useTranslations('DetailCommon');
  const { advanced } = useAdvancedMode();
  return (
    <dl className="divide-y divide-gray-200 dark:divide-gray-700">
      {rows.map((row) => (
        <div key={row.key} className="py-3 grid md:grid-cols-3 gap-1 md:gap-4">
          <dt className="text-sm min-w-0">
            <span className="font-medium text-gray-700 dark:text-gray-300">
              {fieldLabel(row.predicate, locale, row.profileName, row.serverLabel)}
              {row.required && (
                // Same badge as the input form (FieldInput), not a bare 「*」.
                <span className="ml-2 whitespace-nowrap align-middle text-xs font-medium px-1.5 py-0.5 rounded bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300">
                  {tc('required')}
                </span>
              )}
            </span>
            {advanced && <code className="block text-xs text-gray-500 dark:text-gray-400 break-all">{compactIri(row.predicate)}</code>}
          </dt>
          <dd className="md:col-span-2 min-w-0 space-y-1 text-gray-800 dark:text-gray-200 break-words">
            {row.items.length === 0 ? (
              <span className="text-gray-400">-</span>
            ) : (
              row.items.map((p, i) => <PropertyValue key={`${p.value}-${i}`} projectId={projectId} prop={p} />)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function PropertyValue({ projectId, prop }: { projectId: string; prop: ShownItem }) {
  const t = useTranslations('DetailPage');
  const locale = useLocale();
  const { advanced } = useAdvancedMode();
  if (!prop.isUri && isDateValue(prop.predicate, prop.datatype)) {
    const shown = formatDateValue(prop.value, locale);
    return (
      <div>
        {prop.written && prop.written !== shown ? (
          <>
            {prop.written}
            <span className="ml-2 text-sm text-gray-600 dark:text-gray-400">（{shown}）</span>
          </>
        ) : (
          shown
        )}
        {advanced && shown !== prop.value && <span className="ml-2 text-xs font-mono text-gray-500 dark:text-gray-400 break-all">{prop.value}</span>}
      </div>
    );
  }
  if (!prop.isUri && prop.datatype === `${NS.xsd}anyURI` && /^https?:\/\//i.test(prop.value)) {
    // URL fields (置き場所（URL）, URL): open the address as written (docs/usability/2026-09-persona-c.md C-06).
    return (
      <a href={prop.value} target="_blank" rel="noopener noreferrer" className="text-blue-700 dark:text-blue-300 hover:underline break-all inline-flex items-center gap-1">
        {prop.value} <FaExternalLinkAlt className="text-xs shrink-0" aria-hidden />
      </a>
    );
  }
  // A class named by the glossary (e.g. the kind of a relation: したがって) is a word, not a link to a page.
  const glossaryWord = prop.isUri && !prop.valueResourceId && !prop.valueLabel ? CLASS_TERMS[prop.value]?.[asLocale(locale)] : undefined;
  if (glossaryWord) {
    return (
      <div>
        {glossaryWord}
        {advanced && <p className="text-xs text-gray-500 dark:text-gray-400 font-mono mt-0.5 break-all">{prop.value}</p>}
      </div>
    );
  }
  return (
    <div className="whitespace-pre-wrap">
      <ValueLink
        projectId={projectId}
        value={prop.value}
        isUri={prop.isUri}
        label={prop.valueLabel}
        resourceId={prop.valueResourceId}
        kind={prop.valueKind}
        types={prop.valueTypes}
      />
      {advanced && prop.lang && <span className="ml-2 text-xs text-gray-500">@{prop.lang}</span>}
      {advanced && prop.datatype && !PLAIN_DATATYPES.has(prop.datatype) && (
        <span className="ml-2 text-xs text-gray-500">({compactIri(prop.datatype)})</span>
      )}
      {advanced && prop.isUri && prop.valueLabel && <p className="text-xs text-gray-500 dark:text-gray-400 font-mono mt-0.5 break-all">{prop.value}</p>}
      {advanced && prop.inverseOf && (
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5" data-testid="inferred-value">
          {t('inferredFrom', { predicate: compactIri(prop.inverseOf) })}
        </p>
      )}
    </div>
  );
}

/** 作成 / 更新 at the bottom, in the viewer's time zone (same as the header); raw values only in 詳しい表示. */
function SystemDates({ createdAt, updatedAt, createdBy, updatedBy }: { createdAt: string; updatedAt: string; createdBy: string | null; updatedBy: string | null }) {
  const t = useTranslations('DetailPage');
  const locale = useLocale();
  const { advanced } = useAdvancedMode();
  const line = (at: string, by: string | null, withName: 'createdBy' | 'updatedBy', without: 'createdAt' | 'updatedAt') => (
    <p>
      {by ? t(withName, { date: formatDateTime(at, locale), name: by }) : t(without, { date: formatDateTime(at, locale) })}
      {advanced && <span className="ml-2 font-mono text-gray-400">{at}</span>}
    </p>
  );
  return (
    <div className="mt-6 pt-4 border-t border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-400 space-y-1" data-testid="system-dates">
      {line(createdAt, createdBy, 'createdBy', 'createdAt')}
      {!sameMinute(updatedAt, createdAt) && line(updatedAt, updatedBy, 'updatedBy', 'updatedAt')}
    </div>
  );
}

function RelatedCard({ projectId, item }: { projectId: string; item: RelatedItem | IncomingRelation }) {
  const t = useTranslations('DetailPage');
  const locale = useLocale();
  const { advanced } = useAdvancedMode();
  const href = item.resourceId ? resourceHref(projectId, { id: item.resourceId, kind: item.kind, types: item.types }) : null;
  const kindText = item.type ? typeLabel(item.type, locale, item.typeLabel) : item.resourceId ? '' : t('externalRecord');
  const body = (
    <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-3 hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors h-full min-h-11">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className="font-medium text-blue-700 dark:text-blue-300 break-words">{item.label || (advanced ? compactIri(item.uri) : t('externalRecord'))}</p>
          {item.description && item.description !== item.label && !item.label?.endsWith('…') && (
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-1 line-clamp-2">{item.description}</p>
          )}
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">
            {kindText}
            {'predicateLabel' in item && ` ・ ${fieldLabel(item.predicate, locale, null, item.predicateLabel)}`}
          </p>
          {advanced && <p className="text-xs text-gray-500 dark:text-gray-400 font-mono mt-1 truncate">{item.uri}</p>}
          {advanced && 'direction' in item && item.direction === 'incoming' && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1" data-testid="inferred-value">
              {t('inferredFromOther', { predicate: item.relationType === 'generated' ? 'prov:wasGeneratedBy' : 'prov:wasInfluencedBy' })}
            </p>
          )}
        </div>
        {href ? <FaLink className="text-gray-400 shrink-0" aria-hidden /> : <FaExternalLinkAlt className="text-gray-400 shrink-0" aria-hidden />}
      </div>
    </div>
  );
  if (href) return <Link href={href}>{body}</Link>;
  return /^https?:\/\//.test(item.uri) ? (
    <a href={item.uri} target="_blank" rel="noopener noreferrer">
      {body}
    </a>
  ) : (
    body
  );
}

const sameMinute = (a: string, b: string) => a.slice(0, 16) === b.slice(0, 16);

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function CopyButton({ text, label, compact }: { text: string; label: string; compact?: boolean }) {
  const tc = useTranslations('DetailCommon');
  const [done, setDone] = useState<boolean | null>(null);
  useEffect(() => {
    if (done === null) return;
    const timer = window.setTimeout(() => setDone(null), 2000);
    return () => window.clearTimeout(timer);
  }, [done]);
  return (
    <button type="button" className={compact ? buttonClass.compact : buttonClass.secondary} onClick={async () => setDone(await copyText(text))}>
      <FaCopy aria-hidden /> <span aria-live="polite">{done === true ? tc('copied') : done === false ? tc('copyFailed') : label}</span>
    </button>
  );
}

type MenuItem = { key: string; icon: ReactNode; label: string; href?: string; copy?: string; onSelect?: () => void };

/** 「その他の操作」: a small menu button (keyboard: Enter/Space opens, arrows move, Esc closes). */
function MoreActions({ label, items }: { label: string; items: MenuItem[] }) {
  const tc = useTranslations('DetailCommon');
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    wrapRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 2000);
    return () => window.clearTimeout(timer);
  }, [note]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const els = [...(wrapRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement);
    els[(i + (e.key === 'ArrowDown' ? 1 : els.length - 1)) % els.length]?.focus();
  };

  const itemClass =
    'flex w-full items-center gap-3 min-h-11 px-4 text-left text-sm text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700 focus:bg-gray-100 dark:focus:bg-gray-700 focus:outline-none';

  return (
    <div className="relative" ref={wrapRef} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        className={buttonClass.secondary}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-testid="more-actions"
      >
        <FaEllipsisH aria-hidden /> {note ?? label} <FaChevronDown className="text-xs" aria-hidden />
      </button>
      {open && (
        <div role="menu" aria-label={label} className="absolute left-0 sm:left-auto sm:right-0 z-30 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xl py-1">
          {items.map((item) =>
            item.href ? (
              <Link key={item.key} role="menuitem" href={item.href} className={itemClass} onClick={() => setOpen(false)}>
                {item.icon} {item.label}
              </Link>
            ) : (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                className={itemClass}
                data-testid={`menu-${item.key}`}
                onClick={async () => {
                  setOpen(false);
                  if (item.copy !== undefined) setNote((await copyText(item.copy)) ? tc('copied') : tc('copyFailed'));
                  item.onSelect?.();
                }}
              >
                {item.icon} {item.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
