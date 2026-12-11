'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from '@/lib/navigation';
import { useSession } from '@/lib/session-client';
import { useLocale, useTranslations } from 'use-intl';
import type { ResourceKind } from '@prisma/client';
import { FaHistory, FaPen, FaSearch, FaSpinner } from 'react-icons/fa';
import { Link, usePathname, useRouter } from '@/i18n/routing';
import { resourceEditHref, resourceHistoryHref, resourceHref } from '@/lib/store/links';
import KindBadge from './_components/KindBadge';
import { ENTITY_GROUP_TERMS, KIND_TERMS, PREDICATE_TERMS, UI_TERMS, asLocale, classLabel } from '@/lib/ui/glossary';
import { FileIcon } from '@/components/resources/attachments/FileIcon';
import { MEDIA_OBJECT } from '@/lib/attachments/model';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { curie } from '@/lib/rdf/display';
import { isKanaOnly } from '@/lib/search/fold';

type Hit = {
  id: string;
  projectId: string;
  uri: string;
  kind: ResourceKind;
  types: string[];
  typeLabels: string[];
  displayLabel: string;
  updatedAt: string;
  matchedBy: Array<'uri' | 'localName' | 'label' | 'reading' | 'literal'>;
  matches: Match[];
};

type Match = {
  predicate: string;
  predicateLabel: string;
  fieldName?: string | null;
  datePredicate?: string | null;
  /** The value is a reading (よみ). */
  reading?: boolean;
  snippet: { before: string; match: string; after: string };
};

type Response = {
  total: number;
  limit: number;
  offset: number;
  tookMs: number;
  data: Hit[];
  facets: { kind: Partial<Record<ResourceKind, number>>; type: Array<{ type: string; typeLabel: string; count: number }> };
  projects?: Array<{ id: string; title: string | null }>;
  loose?: boolean;
};

/** Research records: the default search scope. Settings and vocabularies only in 詳しい表示. */
const RECORD_KINDS: ResourceKind[] = ['activity', 'entity', 'agent'];
const SETTING_KINDS: ResourceKind[] = ['profile', 'schema', 'other'];
const PAGE_SIZE = 20;
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const SCHEMA_NAME = 'http://schema.org/name';
const SCHEMA_ALTERNATE_NAME = 'http://schema.org/alternateName';

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-12">
          <FaSpinner className="animate-spin text-2xl text-blue-600 dark:text-blue-400" />
        </div>
      }
    >
      <SearchView />
    </Suspense>
  );
}

function SearchView() {
  const t = useTranslations('SearchPage');
  const locale = asLocale(useLocale());
  const { advanced } = useAdvancedMode();
  const params = useParams();
  const projectId = params.id as string;
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { status } = useSession();

  const q = searchParams.get('q') ?? '';
  const kind = (searchParams.get('kind') ?? '') as ResourceKind | '';
  const type = searchParams.get('type') ?? '';
  const scope = searchParams.get('scope') === 'all' ? 'all' : 'project';
  const offset = Math.max(0, Number(searchParams.get('offset')) || 0);
  const hasQuery = Boolean(q || kind || type);

  const [input, setInput] = useState(q);
  const [syncedQ, setSyncedQ] = useState(q);
  if (syncedQ !== q) {
    // URL changed (e.g. header search box) -> reflect it in the input.
    setSyncedQ(q);
    setInput(q);
  }

  const [result, setResult] = useState<{ key: string; data: Response | null; error: string | null } | null>(null);
  // Without an explicit kind, researchers search their records only.
  const kindParam = kind || (advanced ? '' : RECORD_KINDS.join(','));
  const requestKey = `${scope}|${q}|${kindParam}|${type}|${offset}`;
  const loading = hasQuery && result?.key !== requestKey;

  useEffect(() => {
    if (!hasQuery) return;
    const controller = new AbortController();
    const sp = new URLSearchParams();
    if (q) sp.set('q', q);
    if (kindParam) sp.set('kind', kindParam);
    if (type) sp.set('type', type);
    sp.set('limit', String(PAGE_SIZE));
    sp.set('offset', String(offset));
    const url = scope === 'all' ? `/api/search?${sp}` : `/api/projects/${projectId}/search?${sp}`;
    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
        setResult({ key: requestKey, data: body as Response, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, data: null, error: err instanceof Error ? err.message : String(err) });
      });
    return () => controller.abort();
  }, [hasQuery, q, kindParam, type, offset, scope, projectId, requestKey]);

  const navigate = (next: Partial<Record<'q' | 'kind' | 'type' | 'scope' | 'offset', string>>) => {
    const sp = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    if (!('offset' in next)) sp.delete('offset');
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    navigate({ q: input.trim() });
  };

  /**
   * On-screen name of a matched field, never an internal name: the form setting's name
   * (English screens prefer the glossary), else the glossary; the written text of a date
   * (…Text) is named after its date field. Null when there is no name for it.
   */
  const fieldNameOf = (m: Match): string | null => {
    // A reading always says よみ (「よみに一致」), whatever the form setting calls the field.
    if (m.reading) return PREDICATE_TERMS[SCHEMA_ALTERNATE_NAME][locale];
    const base = m.datePredicate ?? m.predicate;
    const glossary = PREDICATE_TERMS[base]?.[locale];
    return (locale === 'en' ? (glossary ?? m.fieldName) : (m.fieldName ?? glossary)) ?? null;
  };
  const shownFieldName = (m: Match) => fieldNameOf(m) ?? (advanced ? m.predicateLabel : t('otherField'));

  const current = result?.key === requestKey ? result : null;
  const data = current?.data ?? null;
  const visibleKinds = advanced ? [...RECORD_KINDS, ...SETTING_KINDS] : RECORD_KINDS;
  const facetTotal = data ? visibleKinds.reduce((a, k) => a + (data.facets.kind[k] ?? 0), 0) : 0;
  const projectTitles = new Map((data?.projects ?? []).map((p) => [p.id, p.title]));

  return (
    <div className="container mx-auto px-4 py-6 max-w-5xl">
      <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">{t('title')}</h1>
      <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">{advanced ? t('descriptionAdvanced') : t('description')}</p>

      <form onSubmit={onSubmit} role="search" className="mt-4 flex gap-2">
        <div className="relative flex-1">
          <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden />
          <input
            data-primary-search
            autoFocus
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={advanced ? t('placeholderAdvanced') : t('placeholder')}
            aria-label={t('placeholder')}
            maxLength={200}
            className="w-full pl-10 pr-3 min-h-11 rounded-lg border border-gray-400 dark:border-gray-500 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 placeholder-gray-600 dark:placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <button type="submit" className="px-4 min-h-11 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white">
          {t('submit')}
        </button>
      </form>

      {/* Filters */}
      <div className="mt-4 flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-gray-700 dark:text-gray-300 w-24 shrink-0">{t('scope')}</span>
          {(['project', 'all'] as const).map((s) => {
            const disabled = s === 'all' && status !== 'authenticated';
            return (
              <button
                key={s}
                type="button"
                disabled={disabled}
                title={disabled ? t('scopeAllNeedsLogin') : undefined}
                onClick={() => navigate({ scope: s === 'all' ? 'all' : '' })}
                className={`px-3 min-h-11 sm:min-h-9 rounded-full border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  scope === s
                    ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-500'
                    : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                {s === 'all' ? t('scopeAll') : t('scopeProject')}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-gray-700 dark:text-gray-300 w-24 shrink-0">{t('kind')}</span>
          {(['', ...visibleKinds] as const).map((k) => {
            const count = data ? (k ? data.facets.kind[k] ?? 0 : facetTotal) : null;
            if (k && data && !count && kind !== k) return null;
            return (
              <button
                key={k || 'all'}
                type="button"
                onClick={() => navigate({ kind: k, type: '' })}
                className={`px-3 min-h-11 sm:min-h-9 rounded-full border transition-colors ${
                  kind === k
                    ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-500'
                    : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                {k ? KIND_TERMS[k][locale] : advanced ? t('allKinds') : t('allRecords')}
                {count !== null && <span className="ml-1 opacity-75 tabular-nums">{count}</span>}
              </button>
            );
          })}
        </div>

        {(data?.facets.type.length || type) && (
          <label className="flex flex-wrap items-center gap-2">
            <span className="text-gray-700 dark:text-gray-300 w-24 shrink-0">{UI_TERMS.kindOfRecord[locale]}</span>
            <select
              value={type}
              onChange={(e) => navigate({ type: e.target.value })}
              className="max-w-full px-2 min-h-11 sm:min-h-9 rounded border border-gray-400 dark:border-gray-500 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100"
            >
              <option value="">{t('allClasses')}</option>
              {type && !data?.facets.type.some((f) => f.type === type) && <option value={type}>{classLabel(type, locale)}</option>}
              {data?.facets.type.map((f) => (
                <option key={f.type} value={f.type} title={advanced ? f.type : undefined}>
                  {classLabel(f.type, locale)}
                  {advanced && curie(f.type) ? ` [${curie(f.type)}]` : ''} ({f.count})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Results */}
      <div className="mt-6">
        {!hasQuery && <p className="text-gray-700 dark:text-gray-300">{t('enterQuery')}</p>}
        {loading && (
          <div className="flex justify-center py-8">
            <FaSpinner className="animate-spin text-2xl text-blue-600 dark:text-blue-400" />
          </div>
        )}
        {current?.error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4 text-red-800 dark:text-red-200">
            {t('error')}: {current.error}
          </div>
        )}
        {data && (
          <>
            <div className="flex justify-between text-sm text-gray-700 dark:text-gray-300 mb-2" role="status">
              <span>
                {data.total > data.data.length
                  ? t('resultsRange', { total: data.total, from: data.offset + 1, to: data.offset + data.data.length })
                  : t('results', { total: data.total })}
              </span>
              {advanced && <span>{t('tookMs', { ms: data.tookMs })}</span>}
            </div>
            {q && isKanaOnly(q) && data.data.length > 0 && (
              <p className="mb-2 text-sm text-gray-700 dark:text-gray-300">{t('readingNote')}</p>
            )}
            {data.loose && data.data.length > 0 && (
              <p role="status" className="mb-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-sm text-amber-900 dark:text-amber-100">
                {t('looseResults', { q })}
              </p>
            )}
            {data.data.length === 0 ? (
              <div className="py-6 text-gray-700 dark:text-gray-300">
                <p>{t('noResults')}</p>
                {q && isKanaOnly(q) && <p className="mt-1 text-sm">{t('noResultsReading')}</p>}
              </div>
            ) : (
              <ul className="divide-y divide-gray-200 dark:divide-gray-700 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
                {data.data.map((hit) => {
                  const edit = resourceEditHref(hit.projectId, hit);
                  const isFile = hit.types.includes(MEDIA_OBJECT);
                  // The same text under two fields (a file's name and title) is shown once; a file shows its name only.
                  const seen = new Set<string>();
                  const matches = hit.matches.filter((m) => {
                    const key = `${m.snippet.before}\u0000${m.snippet.match}\u0000${m.snippet.after}`;
                    if (seen.has(key) || (isFile && !advanced && m.predicate !== SCHEMA_NAME && m.predicate !== RDFS_LABEL)) return false;
                    seen.add(key);
                    return true;
                  });
                  const fields = [...new Set(matches.map(shownFieldName))];
                  if (!fields.length && hit.matches.length) fields.push(t('otherField'));
                  if (!fields.length && hit.matchedBy.includes('label')) fields.push(PREDICATE_TERMS[RDFS_LABEL][locale]);
                  const typeNames = isFile ? [] : [...new Set(hit.types.map((ty) => classLabel(ty, locale)))];
                  return (
                    <li key={`${hit.projectId}|${hit.id}`} className="p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {isFile ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs whitespace-nowrap bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100">
                            <FileIcon name={hit.displayLabel} className="text-sm" /> {ENTITY_GROUP_TERMS.file[locale]}
                          </span>
                        ) : (
                          <KindBadge kind={hit.kind} />
                        )}
                        <Link
                          href={resourceHref(hit.projectId, hit)}
                          className="inline-block py-2.5 sm:py-0 font-medium text-blue-700 dark:text-blue-300 hover:underline break-words"
                        >
                          {hit.displayLabel}
                        </Link>
                        {typeNames.length > 0 && (
                          <span className="text-sm text-gray-700 dark:text-gray-300" title={advanced ? hit.types.join('\n') : undefined}>
                            {typeNames.join(locale === 'ja' ? '、' : ', ')}
                          </span>
                        )}
                        {scope === 'all' && (
                          <span className="text-xs px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200">
                            {projectTitles.get(hit.projectId) || hit.projectId}
                          </span>
                        )}
                        {fields.map((f) => (
                          <span key={f} className="text-xs text-green-800 dark:text-green-200">
                            {UI_TERMS.matchedIn[locale](f)}
                          </span>
                        ))}
                        {advanced && hit.matchedBy.includes('uri') && (
                          <span className="text-xs text-green-800 dark:text-green-200">{t('matchedUri')}</span>
                        )}
                        <span className="ml-auto flex gap-3 text-xs">
                          {edit && !isFile && (
                            <Link href={edit} className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 text-gray-700 dark:text-gray-200 hover:underline">
                              <FaPen /> {t('edit')}
                            </Link>
                          )}
                          <Link
                            href={resourceHistoryHref(hit.projectId, hit)}
                            className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 text-gray-700 dark:text-gray-200 hover:underline"
                          >
                            <FaHistory /> {t('history')}
                          </Link>
                        </span>
                      </div>
                      {advanced && <div className="mt-1 font-mono text-xs text-gray-700 dark:text-gray-300 break-all">{hit.uri}</div>}
                      {matches.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {matches.map((m, i) => (
                            <li key={i} className="text-sm text-gray-700 dark:text-gray-300">
                              <span className="text-xs text-gray-700 dark:text-gray-300 mr-2" title={advanced ? m.predicate : undefined}>
                                {shownFieldName(m)}
                                {advanced && fieldNameOf(m) && <span className="ml-1 font-mono">({m.predicateLabel})</span>}
                              </span>
                              {m.snippet.before}
                              <mark className="bg-yellow-200 dark:bg-yellow-600/60 dark:text-white rounded px-0.5">{m.snippet.match}</mark>
                              {m.snippet.after}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {data.total > PAGE_SIZE && (
              <div className="mt-4 flex justify-between">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => navigate({ offset: String(Math.max(0, offset - PAGE_SIZE)) })}
                  className="px-3 min-h-11 rounded border border-gray-400 dark:border-gray-500 text-gray-800 dark:text-gray-200 disabled:opacity-40"
                >
                  {t('prev')}
                </button>
                <button
                  type="button"
                  disabled={offset + PAGE_SIZE >= data.total}
                  onClick={() => navigate({ offset: String(offset + PAGE_SIZE) })}
                  className="px-3 min-h-11 rounded border border-gray-400 dark:border-gray-500 text-gray-800 dark:text-gray-200 disabled:opacity-40"
                >
                  {t('next')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
