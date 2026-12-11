'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from '@/lib/navigation';
import { useLocale, useTranslations } from 'use-intl';
import { FaClock, FaEdit, FaPlus } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { resourceEditHref, resourceHref } from '@/lib/store/links';
import { ENTITY_GROUP_TERMS, kindLabel } from '@/lib/ui/glossary';
import { dateSortKey, formatDateWithText, writtenDateText } from '@/lib/dates';
import { NS } from '@/lib/rdf/terms';
import { entityGroup, type EntityGroup } from '@/lib/store/classify';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { useUserNames, userLabel } from '@/lib/users/useUserNames';
import { DeletedToastHost } from './DeleteResourceButton';
import { resourcesApi } from './lib/api';
import { KIND_INFO, formatDateTime, resourceLabel, typeLabel } from './lib/labels';
import type { ApiResource, EditableKind } from './lib/types';
import { ErrorBox, KindIcon, Loading, Page, TypeBadge, buttonClass, inputClass } from './ui';

type SortKey = 'updated' | 'updatedAsc' | 'created' | 'createdAsc' | 'started' | 'startedAsc' | 'dated' | 'datedAsc' | 'label';

const STARTED = `${NS.prov}startedAtTime`;
const ENDED = `${NS.prov}endedAtTime`;
const DATE_CREATED = `${NS.schema}dateCreated`;
const GROUPS: EntityGroup[] = ['source', 'place', 'file'];

const firstValue = (r: ApiResource, p: string) => r.props[p]?.[0]?.value ?? null;

const SORT_LABEL_KEYS: Record<SortKey, 'sortUpdated' | 'sortUpdatedAsc' | 'sortCreated' | 'sortCreatedAsc' | 'sortStarted' | 'sortStartedAsc' | 'sortDated' | 'sortDatedAsc' | 'sortLabel'> = {
  updated: 'sortUpdated',
  updatedAsc: 'sortUpdatedAsc',
  created: 'sortCreated',
  createdAsc: 'sortCreatedAsc',
  started: 'sortStarted',
  startedAsc: 'sortStartedAsc',
  dated: 'sortDated',
  datedAsc: 'sortDatedAsc',
  label: 'sortLabel',
};

/** Start dates only mean something for work records (作業). */
function sortsFor(kind: EditableKind): SortKey[] {
  return kind === 'activity'
    ? ['started', 'startedAsc', 'updated', 'updatedAsc', 'created', 'createdAsc', 'label']
    : kind === 'entity'
      ? ['updated', 'updatedAsc', 'datedAsc', 'dated', 'created', 'createdAsc', 'label']
      : ['updated', 'updatedAsc', 'created', 'createdAsc', 'label'];
}

function sortValue(r: ApiResource, key: SortKey, locale: string): string | null {
  switch (key) {
    case 'updated':
    case 'updatedAsc':
      return r.updatedAt;
    case 'created':
    case 'createdAsc':
      return r.createdAt;
    case 'started':
    case 'startedAsc':
      // A key that sorts ISO / EDTF forms ("2019-07", "1834~", "-0043", "0101/0200") in time order.
      return r.startedAt ? dateSortKey(r.startedAt) : null;
    case 'dated':
    case 'datedAsc': {
      const dated = firstValue(r, DATE_CREATED);
      return dated ? dateSortKey(dated) : null;
    }
    case 'label':
      return resourceLabel(r).toLocaleLowerCase(locale);
  }
}

const descending = (key: SortKey) => key === 'updated' || key === 'created' || key === 'started' || key === 'dated';

export default function ResourceList({ projectId, kind }: { projectId: string; kind: EditableKind }) {
  const info = KIND_INFO[kind];
  const t = useTranslations('DetailList');
  const tc = useTranslations('DetailCommon');
  const locale = useLocale();
  const lang = locale === 'en' ? 'en' : 'ja';
  const { advanced } = useAdvancedMode();
  const [items, setItems] = useState<ApiResource[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [sort, setSort] = useState<SortKey>(kind === 'activity' ? 'started' : 'updated');
  /** 史料・成果物 lists leave out places and attached files unless asked (they have their own counts). */
  const groupParam = useSearchParams().get('group');
  const [group, setGroup] = useState<EntityGroup>(GROUPS.includes(groupParam as EntityGroup) ? (groupParam as EntityGroup) : 'source');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems((await resourcesApi.list(projectId, kind)).data);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : '');
    } finally {
      setLoading(false);
    }
  }, [projectId, kind]);

  useEffect(() => {
    load();
  }, [load]);

  const kindName = kindLabel(kind, lang);
  const types = useMemo(
    () =>
      [...new Set((items ?? []).filter((r) => kind !== 'entity' || entityGroup(r.types) === group).flatMap((r) => r.types))]
        .map((uri) => ({ uri, label: typeLabel(uri, locale) }))
        .sort((a, b) => a.label.localeCompare(b.label, locale)),
    [items, locale, kind, group]
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = (items ?? []).filter((r) => {
      if (kind === 'entity' && entityGroup(r.types) !== group) return false;
      if (type && !r.types.includes(type)) return false;
      if (!q) return true;
      const desc = Object.values(r.props)
        .flat()
        .filter((term) => term.type === 'literal')
        .map((term) => term.value)
        .join('\n');
      return resourceLabel(r).toLowerCase().includes(q) || desc.toLowerCase().includes(q) || (advanced && r.uri.toLowerCase().includes(q));
    });
    return filtered.sort((a, b) => {
      const va = sortValue(a, sort, locale);
      const vb = sortValue(b, sort, locale);
      if (va === vb) return 0;
      if (va === null) return 1; // missing values last in both directions
      if (vb === null) return -1;
      // Date keys compare as plain strings (localeCompare would ignore the order of "-" and digits).
      const cmp = sort === 'label' ? va.localeCompare(vb, locale) : va < vb ? -1 : 1;
      return descending(sort) ? -cmp : cmp;
    });
  }, [items, query, type, sort, locale, advanced, kind, group]);
  const groupCounts = useMemo(() => {
    const counts: Record<EntityGroup, number> = { source: 0, place: 0, file: 0 };
    for (const r of items ?? []) counts[entityGroup(r.types)]++;
    return counts;
  }, [items]);
  const inGroup = kind === 'entity' ? groupCounts[group] : (items?.length ?? 0);

  const userName = useUserNames(useMemo(() => (items ?? []).map((r) => r.updatedBy), [items]), projectId);

  return (
    <Page>
      <DeletedToastHost projectId={projectId} kind={kind} onRestored={load} />
      <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100 mb-2">{t('title', { kind: kindName })}</h1>
          <p className="text-gray-600 dark:text-gray-400">{t('subtitle', { kind: kindName })}</p>
        </div>
        <Link href={`/projects/${projectId}/${info.segment}/new`} className={buttonClass.primary}>
          <FaPlus aria-hidden /> {t('new')}
        </Link>
      </div>

      {kind === 'entity' && items && (groupCounts.place > 0 || groupCounts.file > 0) && (
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label={t('group')}>
          {GROUPS.filter((g) => g === 'source' || groupCounts[g] > 0).map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={group === g}
              onClick={() => {
                setGroup(g);
                setType('');
              }}
              className={`min-h-11 px-4 rounded-full border text-sm ${
                group === g
                  ? 'border-blue-700 bg-blue-700 text-white dark:border-blue-500 dark:bg-blue-600'
                  : 'border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
            >
              {ENTITY_GROUP_TERMS[g][lang]} <span className="tabular-nums opacity-80">{groupCounts[g]}</span>
            </button>
          ))}
        </div>
      )}

      <div className="mb-4 grid gap-3 md:grid-cols-4">
        <input
          type="search"
          className={`${inputClass} min-h-11 md:col-span-2`}
          placeholder={advanced ? t('filterPlaceholderAdvanced') : t('filterPlaceholder')}
          aria-label={advanced ? t('filterPlaceholderAdvanced') : t('filterPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select className={`${inputClass} min-h-11`} value={type} onChange={(e) => setType(e.target.value)} aria-label={t('filterType')}>
          <option value="">{t('allTypes')}</option>
          {types.map((ty) => (
            <option key={ty.uri} value={ty.uri}>
              {ty.label}
            </option>
          ))}
        </select>
        <select className={`${inputClass} min-h-11`} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label={t('sort')}>
          {sortsFor(kind).map((key) => (
            <option key={key} value={key}>
              {t(SORT_LABEL_KEYS[key])}
            </option>
          ))}
        </select>
      </div>

      {loading && !items && <Loading text={t('loading')} />}
      {error !== null && <ErrorBox title={t('loadFailed')} message={error || null} />}

      {items && error === null && (
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg dark:shadow-gray-900">
          {visible.length === 0 ? (
            <div className="text-center py-12 px-4">
              <KindIcon kind={kind} className="mx-auto text-6xl text-gray-400 dark:text-gray-500 mb-4" />
              <p className="text-gray-600 dark:text-gray-400 text-lg font-medium">
                {inGroup === 0 ? t('empty', { kind: kind === 'entity' ? ENTITY_GROUP_TERMS[group][lang] : kindName }) : t('noMatch')}
              </p>
            </div>
          ) : (
            <>
              <p className="px-4 sm:px-6 pt-4 text-xs text-gray-600 dark:text-gray-400" aria-live="polite">
                {visible.length !== inGroup ? t('countOf', { count: visible.length, total: inGroup }) : t('count', { count: visible.length })}
              </p>
              <ul className="divide-y divide-gray-200 dark:divide-gray-700">
                {visible.map((r) => {
                  const name = userLabel(r.updatedBy, userName(r.updatedBy), advanced, tc('unknownUser'));
                  const date = formatDateTime(r.updatedAt, locale);
                  const version = tc('version', { n: r.version });
                  const label = resourceLabel(r);
                  return (
                    <li key={r.id} className="p-4 sm:p-6 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <Link href={resourceHref(projectId, r)} className="flex-1 basis-56 min-w-0">
                          <div className="flex items-center gap-3 mb-2">
                            <KindIcon kind={kind} />
                            <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100 hover:text-blue-600 dark:hover:text-blue-400 break-words min-w-0">
                              {label}
                            </h3>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                            {r.types.map((ty) => (
                              <span key={ty} title={advanced ? ty : undefined}>
                                <TypeBadge>{typeLabel(ty, locale)}</TypeBadge>
                              </span>
                            ))}
                            {kind === 'activity' && (r.startedAt || r.endedAt) && (
                              <span className="inline-flex items-center gap-1">
                                <FaClock className="text-gray-400" aria-hidden />
                                {r.startedAt ? formatDateWithText(r.startedAt, writtenDateText(r.props, STARTED, r.startedAt), locale) : ''}
                                {r.endedAt && r.endedAt !== r.startedAt
                                  ? ` ${lang === 'en' ? '–' : '〜'} ${formatDateWithText(r.endedAt, writtenDateText(r.props, ENDED, r.endedAt), locale)}`
                                  : ''}
                              </span>
                            )}
                            {kind === 'entity' && firstValue(r, DATE_CREATED) && (
                              <span className="inline-flex items-center gap-1">
                                <FaClock className="text-gray-400" aria-hidden />
                                {t('dated', {
                                  date: formatDateWithText(firstValue(r, DATE_CREATED), writtenDateText(r.props, DATE_CREATED, firstValue(r, DATE_CREATED)), locale),
                                })}
                              </span>
                            )}
                          </div>
                          <div className="mt-2 text-xs text-gray-600 dark:text-gray-400">
                            {name ? t('updatedLineBy', { version, date, name }) : t('updatedLine', { version, date })}
                          </div>
                        </Link>
                        <Link href={resourceEditHref(projectId, r) ?? resourceHref(projectId, r)} className={buttonClass.compact} aria-label={t('editLabel', { label })}>
                          <FaEdit aria-hidden /> {t('edit')}
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </Page>
  );
}
