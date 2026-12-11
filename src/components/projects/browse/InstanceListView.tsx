'use client';

import { useSearchParams } from '@/lib/navigation';
import { useTranslations } from 'use-intl';
import { Link, usePathname, useRouter } from '@/i18n/routing';
import { FaCalendarAlt, FaLink, FaMapMarkerAlt, FaPlus, FaUser, FaBuilding, FaCogs } from 'react-icons/fa';
import type { InstanceSummary, ValueRef } from '@/lib/store/queries';
import { resourceHref } from '@/lib/store/links';
import { NS } from '@/lib/rdf/terms';
import { KIND_TERMS, PREDICATE_TERMS, UI_TERMS, type Locale } from '@/lib/ui/glossary';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { formatDateWithText } from '@/lib/dates';
import {
  BackLink,
  EmptyState,
  ErrorBox,
  KIND_META,
  ResourceActions,
  SkeletonList,
  ValueLink,
  classLabel,
  decodeSegment,
  useGlossaryLocale,
  useJson,
  type BrowseKind,
} from './shared';

const PAGE_SIZE = 100;
const API_PATH: Record<BrowseKind, string> = { activity: 'activities', entity: 'entities', agent: 'agents' };

type ListResponse = {
  typeId: string;
  typeUri: string;
  typeLabel: string;
  typeCurie: string | null;
  includeSubclasses: boolean;
  data: InstanceSummary[];
  count: number;
  total: number;
  limit: number;
  offset: number;
};

function Refs({ projectId, refs }: { projectId: string; refs: ValueRef[] | undefined }) {
  if (!refs?.length) return null;
  return (
    <span className="min-w-0">
      {refs.map((r, i) => (
        <span key={`${r.value}-${i}`}>
          {i > 0 && '、'}
          <ValueLink projectId={projectId} {...r} />
        </span>
      ))}
    </span>
  );
}

function Field({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 min-w-0">
      <span className="text-gray-500 dark:text-gray-400 mt-0.5 shrink-0" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 break-words">
        <span className="text-gray-600 dark:text-gray-300">{label}: </span>
        {children}
      </span>
    </div>
  );
}

const P = NS.prov;
const S = NS.schema;
const fieldName = (uri: string, locale: Locale) => PREDICATE_TERMS[uri]?.[locale] ?? uri;

function KindFields({ projectId, kind, item, locale }: { projectId: string; kind: BrowseKind; item: InstanceSummary; locale: Locale }) {
  const list = (name: string) => item[`${name}List`] as ValueRef[] | undefined;
  const str = (name: string) => item[name] as string | null;
  /** 天保5年（1834年）: the date as written, with the reading (same as the detail page). */
  const date = (name: string) => formatDateWithText(str(name), str(`${name}Text`), locale);
  if (kind === 'activity') {
    return (
      <>
        {(str('startTime') || str('endTime')) && (
          <Field icon={<FaCalendarAlt />} label={UI_TERMS.period[locale]}>
            {str('startTime') ? date('startTime') : ''}
            {str('endTime') && str('endTime') !== str('startTime') && ` 〜 ${date('endTime')}`}
          </Field>
        )}
        {!!list('associatedWith')?.length && (
          <Field icon={<FaUser />} label={fieldName(`${P}wasAssociatedWith`, locale)}>
            <Refs projectId={projectId} refs={list('associatedWith')} />
          </Field>
        )}
        {!!list('location')?.length && (
          <Field icon={<FaMapMarkerAlt />} label={fieldName(`${P}atLocation`, locale)}>
            <Refs projectId={projectId} refs={list('location')} />
          </Field>
        )}
        {!!list('used')?.length && (
          <Field icon={<FaLink />} label={fieldName(`${P}used`, locale)}>
            <Refs projectId={projectId} refs={list('used')} />
          </Field>
        )}
      </>
    );
  }
  if (kind === 'entity') {
    return (
      <>
        {str('generatedAtTime') && (
          <Field icon={<FaCalendarAlt />} label={fieldName(`${P}generatedAtTime`, locale)}>
            {date('generatedAtTime')}
          </Field>
        )}
        {str('dateCreated') && (
          <Field icon={<FaCalendarAlt />} label={fieldName(`${S}dateCreated`, locale)}>
            {date('dateCreated')}
          </Field>
        )}
        {!!list('wasGeneratedBy')?.length && (
          <Field icon={<FaCogs />} label={fieldName(`${P}wasGeneratedBy`, locale)}>
            <Refs projectId={projectId} refs={list('wasGeneratedBy')} />
          </Field>
        )}
        {!!list('wasDerivedFrom')?.length && (
          <Field icon={<FaLink />} label={fieldName(`${P}wasDerivedFrom`, locale)}>
            <Refs projectId={projectId} refs={list('wasDerivedFrom')} />
          </Field>
        )}
        {!!list('wasAttributedTo')?.length && (
          <Field icon={<FaUser />} label={fieldName(`${P}wasAttributedTo`, locale)}>
            <Refs projectId={projectId} refs={list('wasAttributedTo')} />
          </Field>
        )}
      </>
    );
  }
  return (
    <>
      {str('name') && str('name') !== item.label && (
        <Field icon={<FaUser />} label={fieldName(`${S}name`, locale)}>
          {str('name')}
        </Field>
      )}
      {!!list('affiliation')?.length && (
        <Field icon={<FaBuilding />} label={fieldName(`${S}affiliation`, locale)}>
          <Refs projectId={projectId} refs={list('affiliation')} />
        </Field>
      )}
    </>
  );
}

export function InstanceListView({ projectId, kind, type }: { projectId: string; kind: BrowseKind; type: string }) {
  const t = useTranslations('Browse');
  const locale = useGlossaryLocale();
  const { advanced } = useAdvancedMode();
  const meta = KIND_META[kind];
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const includeSubclasses = searchParams.get('sub') === '1';
  const offset = Math.max(0, Number(searchParams.get('offset') ?? 0) || 0);

  const qs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (includeSubclasses) qs.set('includeSubclasses', '1');
  const result = useJson<ListResponse>(
    `/api/projects/${projectId}/${API_PATH[kind]}/by-type/${encodeURIComponent(decodeSegment(type))}?${qs}`
  );
  const { error, loading } = result;
  const data = result.data ?? (loading ? result.previous : null);

  const setQuery = (patch: Record<string, string | null>) => {
    const qs = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) qs.delete(k);
      else qs.set(k, v);
    }
    const s = qs.toString();
    router.replace(s ? `${pathname}?${s}` : pathname);
  };

  const backHref = `/projects/${projectId}/${meta.treePath}`;
  const from = data && data.total > 0 ? data.offset + 1 : 0;
  const to = data ? data.offset + data.count : 0;

  return (
    <div className="container mx-auto px-4 py-8">
      <BackLink href={backHref}>{t('backToByKind')}</BackLink>

      <div className="flex flex-wrap justify-between items-start gap-4 mb-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">
            {data ? classLabel(data.typeUri, locale, data.typeLabel) : '…'}
          </h1>
          <p className="text-sm text-gray-700 dark:text-gray-300">{KIND_TERMS[kind][locale]}</p>
          {data && advanced && (
            <p className="text-xs font-mono text-gray-700 dark:text-gray-300 break-all">{data.typeCurie ?? data.typeUri}</p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="px-3 py-1 bg-purple-100 dark:bg-purple-900/30 text-purple-900 dark:text-purple-100 rounded-full text-sm tabular-nums">
            {data ? UI_TERMS.count[locale](data.total) : '…'}
          </span>
          <Link
            href={`/projects/${projectId}/${meta.newPath}${data ? `?type=${encodeURIComponent(data.typeUri)}` : ''}`}
            className="inline-flex items-center gap-2 px-3 min-h-11 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800"
          >
            <FaPlus aria-hidden /> {t('newRecord', { kind: KIND_TERMS[kind].one[locale] })}
          </Link>
        </div>
      </div>

      <label className="inline-flex items-center gap-2 mb-6 min-h-11 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
        <input
          className="w-4 h-4"
          type="checkbox"
          checked={includeSubclasses}
          onChange={(e) => setQuery({ sub: e.target.checked ? '1' : null, offset: null })}
        />
        {t('includeSubkinds')}
      </label>

      {error && <ErrorBox message={`${t('loadFailed')} ${error}`} />}

      {!error && loading && !data && <SkeletonList rows={4} className="h-32" />}

      {!error && data && data.total === 0 && (
        <EmptyState>
          {t('noneOfKind')}
          {!includeSubclasses && ` ${t('tryIncludeSubkinds')}`}
        </EmptyState>
      )}

      {!error && data && data.total > 0 && (
        <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
          <div className="grid grid-cols-1 gap-4">
            {data.data.map((item) => {
              const href = resourceHref(projectId, { id: item.resourceId, kind: item.kind, types: item.types }, { from: `${meta.treePath}/${encodeURIComponent(decodeSegment(type))}` });
              const otherTypes = item.types.filter((t) => t !== data.typeUri);
              return (
                <div key={item.resourceId} className="bg-white dark:bg-gray-800 rounded-lg shadow-md p-5 hover:shadow-lg transition-shadow">
                  <div className="flex flex-wrap justify-between items-start gap-3 mb-2">
                    <div className="min-w-0">
                      <Link href={href} className="text-lg font-semibold text-blue-600 dark:text-blue-400 hover:underline break-words">
                        {item.displayLabel}
                      </Link>
                      {otherTypes.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {otherTypes.map((t) => (
                            <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200">
                              {classLabel(t, locale)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <ResourceActions projectId={projectId} kind={kind} resourceId={item.resourceId} size="sm" />
                  </div>

                  {item.description && item.description !== item.displayLabel && (
                    <p className="text-gray-600 dark:text-gray-300 mb-3 line-clamp-3">{item.description}</p>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm text-gray-600 dark:text-gray-400">
                    <KindFields projectId={projectId} kind={kind} item={item} locale={locale} />
                  </div>

                  {advanced && (
                    <p className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700 text-xs text-gray-700 dark:text-gray-300 font-mono truncate">
                      {UI_TERMS.identifier[locale]}: {item.uri}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {data.total > data.limit && (
            <div className="flex items-center justify-between mt-6 text-sm text-gray-700 dark:text-gray-300">
              <button
                type="button"
                disabled={data.offset === 0 || loading}
                onClick={() => setQuery({ offset: data.offset - data.limit > 0 ? String(data.offset - data.limit) : null })}
                className="px-4 min-h-11 rounded-lg border border-gray-400 dark:border-gray-500 disabled:opacity-40"
              >
                {t('prev')}
              </button>
              <span>{t('range', { from, to, total: data.total })}</span>
              <button
                type="button"
                disabled={to >= data.total || loading}
                onClick={() => setQuery({ offset: String(data.offset + data.limit) })}
                className="px-4 min-h-11 rounded-lg border border-gray-400 dark:border-gray-500 disabled:opacity-40"
              >
                {t('next')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
