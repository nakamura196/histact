'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { FaExternalLinkAlt, FaProjectDiagram, FaSearch, FaTable } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { EmptyState, ErrorBox, SkeletonList } from '@/components/projects/browse/shared';
import { resourceHref } from '@/lib/store/links';
import { asLocale, kindLabel } from '@/lib/ui/glossary';
import type {
  CrossProjectCategory,
  CrossProjectCompareResult,
  MatchBasis,
  SharedEntityGroup,
} from '@/lib/cross-project/match';
import type { SearchHit } from '@/lib/store/search';

type Tab = 'compare' | 'network' | 'search';

type CompareApiResponse = CrossProjectCompareResult & {
  query: { q: string; category: string | null; minProjects: number };
  tookMs: number;
};

type SearchApiResponse = {
  total: number;
  loose?: boolean;
  projects: Array<{ id: string; title: string | null }>;
  data: SearchHit[];
};

const CATEGORIES: Array<{ key: '' | CrossProjectCategory; msg: string }> = [
  { key: '', msg: 'categoryAll' },
  { key: 'software', msg: 'categorySoftware' },
  { key: 'source', msg: 'categorySource' },
  { key: 'cited', msg: 'categoryCited' },
  { key: 'place', msg: 'categoryPlace' },
  { key: 'agent', msg: 'categoryAgent' },
  { key: 'activity', msg: 'categoryActivity' },
  { key: 'other', msg: 'categoryOther' },
];

const BASIS_BADGE: Record<MatchBasis, { msg: string; cls: string }> = {
  doi: { msg: 'matchByDoi', cls: 'bg-purple-100 text-purple-900 dark:bg-purple-900/40 dark:text-purple-200' },
  url: { msg: 'matchByUrl', cls: 'bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-200' },
  label: { msg: 'matchByLabel', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200' },
};

const CAT_COLOR: Record<CrossProjectCategory, string> = {
  software: '#7c3aed',
  source: '#059669',
  cited: '#2563eb',
  place: '#0284c7',
  agent: '#ea580c',
  activity: '#6366f1',
  other: '#64748b',
};

function shortText(s: string, max = 30): string {
  const chars = [...s.replace(/\s+/g, ' ').trim()];
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
}

export default function CrossProjectExplorer() {
  const t = useTranslations('Explore');
  const locale = asLocale(useLocale());
  const [tab, setTab] = useState<Tab>('compare');

  // Compare & Network shared state
  const [compareQueryInput, setCompareQueryInput] = useState('');
  const [compareQuery, setCompareQuery] = useState('');
  const [category, setCategory] = useState<'' | CrossProjectCategory>('');
  const [minProjects, setMinProjects] = useState(2);
  const [compareData, setCompareData] = useState<CompareApiResponse | null>(null);
  const [compareLoading, setCompareLoading] = useState(true);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);

  const loadCompare = useCallback(async () => {
    setCompareLoading(true);
    setCompareError(null);
    setUnauthorized(false);
    const sp = new URLSearchParams();
    if (compareQuery) sp.set('q', compareQuery);
    if (category) sp.set('category', category);
    sp.set('minProjects', String(minProjects));
    try {
      const res = await fetch(`/api/cross-project/compare?${sp.toString()}`);
      if (res.status === 401) {
        setUnauthorized(true);
        setCompareData(null);
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setCompareError(body?.error ?? t('loadFailed'));
        return;
      }
      setCompareData((await res.json()) as CompareApiResponse);
    } catch {
      setCompareError(t('loadFailed'));
    } finally {
      setCompareLoading(false);
    }
  }, [compareQuery, category, minProjects, t]);

  useEffect(() => {
    void loadCompare();
  }, [loadCompare]);

  // Cross-project search state
  const [searchInput, setSearchInput] = useState('');
  const [searchKind, setSearchKind] = useState('');
  const [searchData, setSearchData] = useState<SearchApiResponse | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const runSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q && !searchKind) return;
    setSearchLoading(true);
    setSearchError(null);
    const sp = new URLSearchParams();
    if (q) sp.set('q', q);
    if (searchKind) sp.set('kind', searchKind);
    sp.set('limit', '50');
    try {
      const res = await fetch(`/api/search?${sp.toString()}`);
      if (res.status === 401) {
        setUnauthorized(true);
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setSearchError(body?.error ?? t('loadFailed'));
        return;
      }
      setSearchData((await res.json()) as SearchApiResponse);
    } catch {
      setSearchError(t('loadFailed'));
    } finally {
      setSearchLoading(false);
    }
  };

  const submitCompareQuery = (e: FormEvent) => {
    e.preventDefault();
    setCompareQuery(compareQueryInput.trim());
  };

  if (unauthorized) {
    return <EmptyState>{t('signInRequired')}</EmptyState>;
  }

  const tabs: Array<{ key: Tab; label: string; icon: typeof FaTable }> = [
    { key: 'compare', label: t('tabCompare'), icon: FaTable },
    { key: 'network', label: t('tabNetwork'), icon: FaProjectDiagram },
    { key: 'search', label: t('tabSearch'), icon: FaSearch },
  ];

  return (
    <div className="space-y-5">
      {/* Tabs */}
      <div role="tablist" aria-label={t('tabsLabel')} className="flex flex-wrap gap-2 border-b border-gray-200 dark:border-gray-700">
        {tabs.map((x) => (
          <button
            key={x.key}
            type="button"
            role="tab"
            id={`explore-tab-${x.key}`}
            aria-selected={tab === x.key}
            aria-controls={`explore-panel-${x.key}`}
            onClick={() => setTab(x.key)}
            className={`min-h-11 px-4 -mb-px border-b-2 text-sm font-medium inline-flex items-center gap-2 ${
              tab === x.key
                ? 'border-blue-600 text-blue-800 dark:border-blue-400 dark:text-blue-200'
                : 'border-transparent text-gray-700 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
            }`}
          >
            <x.icon aria-hidden className="text-xs" />
            <span>{x.label}</span>
          </button>
        ))}
      </div>

      {/* Shared filter bar for Compare & Network */}
      {(tab === 'compare' || tab === 'network') && (
        <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-3">
          <form onSubmit={submitCompareQuery} className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={compareQueryInput}
              onChange={(e) => setCompareQueryInput(e.target.value)}
              placeholder={t('queryPlaceholder')}
              aria-label={t('queryPlaceholder')}
              className="min-h-11 flex-1 min-w-60 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 text-sm text-gray-900 dark:text-gray-100"
            />
            <label className="inline-flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
              <span>{t('minProjectsLabel')}</span>
              <select
                value={minProjects}
                onChange={(e) => setMinProjects(Number(e.target.value))}
                className="min-h-11 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-2 text-sm"
              >
                {[2, 3, 1].map((n) => (
                  <option key={n} value={n}>
                    {t('minProjectsOption', { count: n })}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="min-h-11 px-4 rounded-md bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
            >
              {t('searchButton')}
            </button>
          </form>

          {/* Category filter chips */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('categoryLabel')}>
            {CATEGORIES.map((c) => {
              const count =
                c.key === ''
                  ? Object.values(compareData?.countsByCategory ?? {}).reduce((a, b) => a + (b ?? 0), 0)
                  : (compareData?.countsByCategory[c.key] ?? 0);
              const active = category === c.key;
              return (
                <button
                  key={c.key || 'all'}
                  type="button"
                  onClick={() => setCategory(c.key)}
                  aria-pressed={active}
                  className={`min-h-9 px-3 rounded-full text-xs font-medium transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-600'
                  }`}
                >
                  {t(c.msg)}
                  {compareData ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Panel: Compare */}
      {tab === 'compare' && (
        <div role="tabpanel" id="explore-panel-compare" aria-labelledby="explore-tab-compare" className="space-y-4">
          {compareError && <ErrorBox message={compareError} />}
          {compareLoading && <SkeletonList rows={3} className="h-32" />}
          {!compareLoading && !compareError && compareData && (
            <>
              <p className="text-sm text-gray-700 dark:text-gray-300">
                {t('summaryCompare', { projects: compareData.projects.length, groups: compareData.totalGroups })}
              </p>
              {compareData.groups.length === 0 ? (
                <EmptyState>{t('emptyCompare')}</EmptyState>
              ) : (
                <div className="space-y-4">
                  {compareData.groups.map((g) => (
                    <SharedGroupCard key={g.key} group={g} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Panel: Cross-project network */}
      {tab === 'network' && (
        <div role="tabpanel" id="explore-panel-network" aria-labelledby="explore-tab-network" className="space-y-4">
          {compareError && <ErrorBox message={compareError} />}
          {compareLoading && <SkeletonList rows={2} className="h-64" />}
          {!compareLoading && !compareError && compareData && (
            <CrossProjectNetworkView data={compareData} />
          )}
        </div>
      )}

      {/* Panel: Cross-project search */}
      {tab === 'search' && (
        <div role="tabpanel" id="explore-panel-search" aria-labelledby="explore-tab-search" className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">{t('searchLead')}</p>
          <form onSubmit={runSearch} className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('queryPlaceholder')}
              aria-label={t('queryPlaceholder')}
              className="min-h-11 flex-1 min-w-60 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 text-sm text-gray-900 dark:text-gray-100"
            />
            <select
              value={searchKind}
              onChange={(e) => setSearchKind(e.target.value)}
              aria-label={t('categoryLabel')}
              className="min-h-11 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 text-sm"
            >
              <option value="">{t('kindAll')}</option>
              <option value="activity">{kindLabel('activity', locale)}</option>
              <option value="entity">{kindLabel('entity', locale)}</option>
              <option value="agent">{kindLabel('agent', locale)}</option>
            </select>
            <button
              type="submit"
              className="min-h-11 px-4 rounded-md bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
            >
              {t('searchButton')}
            </button>
          </form>

          {searchError && <ErrorBox message={searchError} />}
          {searchLoading && <SkeletonList rows={4} className="h-20" />}
          {!searchLoading && !searchError && !searchData && <EmptyState>{t('searchPrompt')}</EmptyState>}
          {!searchLoading && !searchError && searchData && (
            <div className="space-y-3">
              <p className="text-sm text-gray-700 dark:text-gray-300">
                {t('searchSummary', { projects: searchData.projects.length, total: searchData.total })}
              </p>
              {searchData.loose && (
                <p className="text-xs text-amber-800 dark:text-amber-200">{t('searchLooseNotice')}</p>
              )}
              {searchData.data.length === 0 ? (
                <EmptyState>{t('searchNoResults')}</EmptyState>
              ) : (
                <ul className="divide-y divide-gray-200 dark:divide-gray-700 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
                  {searchData.data.map((hit) => {
                    const projectTitle =
                      searchData.projects.find((p) => p.id === hit.projectId)?.title ?? hit.projectId;
                    return (
                      <li key={`${hit.projectId}-${hit.id}`} className="p-4">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
                          <Link
                            href={`/projects/${hit.projectId}`}
                            className="rounded bg-gray-100 dark:bg-gray-700 px-2 py-0.5 font-medium text-gray-800 dark:text-gray-200 hover:underline"
                          >
                            {projectTitle}
                          </Link>
                          <span>{kindLabel(hit.kind, locale, true)}</span>
                        </div>
                        <div className="mt-1">
                          <Link
                            href={resourceHref(hit.projectId, { id: hit.id, kind: hit.kind, types: hit.types })}
                            className="text-base font-semibold text-blue-700 dark:text-blue-300 hover:underline"
                          >
                            {hit.displayLabel}
                          </Link>
                        </div>
                        {hit.matches.length > 0 && (
                          <p className="mt-1 text-xs text-gray-600 dark:text-gray-400 line-clamp-2">
                            {hit.matches[0].snippet.before}
                            <mark className="bg-amber-200 dark:bg-amber-800/70 text-inherit px-0.5 rounded">
                              {hit.matches[0].snippet.match}
                            </mark>
                            {hit.matches[0].snippet.after}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SharedGroupCard({ group }: { group: SharedEntityGroup }) {
  const t = useTranslations('Explore');
  const basis = BASIS_BADGE[group.matchBasis];
  return (
    <section className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className="inline-block w-3 h-3 rounded-full shrink-0"
            style={{ backgroundColor: CAT_COLOR[group.category] }}
            aria-hidden
          />
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100 break-words">{group.label}</h2>
          <span className={`rounded px-2 py-0.5 text-xs font-medium ${basis.cls}`}>{t(basis.msg)}</span>
          <span className="rounded bg-gray-100 dark:bg-gray-700 px-2 py-0.5 text-xs font-medium text-gray-800 dark:text-gray-200">
            {t('projectCountBadge', { count: group.projectCount })}
          </span>
        </div>
        {group.canonicalUrl && (
          <a
            href={group.canonicalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-300 hover:underline break-all"
          >
            <span>{t('openExternal')}</span>
            <FaExternalLinkAlt className="text-[10px]" aria-hidden />
          </a>
        )}
      </div>

      {/* Per-project side-by-side comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {group.occurrences.map((occ) => (
          <div
            key={`${occ.projectId}-${occ.resourceId}`}
            className="rounded-md border border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/40 p-3 space-y-2"
          >
            <div className="text-xs font-semibold text-gray-600 dark:text-gray-400">
              <Link href={`/projects/${occ.projectId}`} className="hover:underline">
                {occ.projectTitle ?? occ.projectId}
              </Link>
            </div>
            <div className="text-sm font-medium">
              <Link
                href={resourceHref(occ.projectId, { id: occ.resourceId, kind: occ.kind, types: occ.types })}
                className="text-blue-700 dark:text-blue-300 hover:underline break-words"
              >
                {occ.label}
              </Link>
            </div>

            <div>
              <div className="text-xs font-medium text-gray-700 dark:text-gray-300">
                {t('activitiesHeading', { count: occ.activityTotal })}
              </div>
              {occ.activities.length === 0 ? (
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('noActivities')}</p>
              ) : (
                <ul className="mt-1 space-y-0.5 text-xs">
                  {occ.activities.slice(0, 4).map((a) => (
                    <li key={a.id} className="truncate">
                      <Link
                        href={resourceHref(occ.projectId, { id: a.id, kind: a.kind })}
                        className="text-blue-700 dark:text-blue-300 hover:underline"
                      >
                        {a.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <div className="text-xs font-medium text-gray-700 dark:text-gray-300">
                {t('findingsHeading', { count: occ.findingTotal })}
              </div>
              {occ.findings.length === 0 ? (
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('noFindings')}</p>
              ) : (
                <ul className="mt-1 space-y-0.5 text-xs">
                  {occ.findings.slice(0, 4).map((f) => (
                    <li key={f.id} className="line-clamp-2">
                      <Link
                        href={resourceHref(occ.projectId, { id: f.id, kind: f.kind })}
                        className="text-emerald-800 dark:text-emerald-300 hover:underline"
                      >
                        {f.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Bipartite SVG network connecting Projects (left) and Shared Items (right).
 */
function CrossProjectNetworkView({ data }: { data: CompareApiResponse }) {
  const t = useTranslations('Explore');
  const [focusId, setFocusId] = useState<string | null>(null);

  const visibleGroups = useMemo(() => data.groups.slice(0, 40), [data.groups]);
  const linkedProjectIds = useMemo(() => {
    const set = new Set<string>();
    for (const g of visibleGroups) for (const o of g.occurrences) set.add(o.projectId);
    return set;
  }, [visibleGroups]);

  const projects = useMemo(
    () => data.projects.filter((p) => linkedProjectIds.has(p.id)),
    [data.projects, linkedProjectIds]
  );

  if (visibleGroups.length === 0 || projects.length === 0) {
    return <EmptyState>{t('networkEmpty')}</EmptyState>;
  }

  const leftX = 20;
  const cardW = 280;
  const rightX = 480;
  const rowH = 44;
  const gap = 12;
  const padY = 24;

  const projPos = new Map(
    projects.map((p, i) => [p.id, { x: leftX, y: padY + i * (rowH + gap), p }])
  );
  const grpPos = new Map(
    visibleGroups.map((g, i) => [g.key, { x: rightX, y: padY + i * (rowH + gap), g }])
  );

  const width = rightX + cardW + 24;
  const height =
    padY * 2 + Math.max(projects.length, visibleGroups.length) * (rowH + gap);

  const edges: Array<{ key: string; projectId: string; groupKey: string; path: string }> = [];
  const seenEdge = new Set<string>();
  for (const g of visibleGroups) {
    const gp = grpPos.get(g.key)!;
    for (const occ of g.occurrences) {
      const ek = `${occ.projectId}|${g.key}`;
      if (seenEdge.has(ek)) continue;
      seenEdge.add(ek);
      const pp = projPos.get(occ.projectId);
      if (!pp) continue;
      const sx = pp.x + cardW;
      const sy = pp.y + rowH / 2;
      const ex = gp.x;
      const ey = gp.y + rowH / 2;
      const dx = (ex - sx) * 0.45;
      edges.push({
        key: ek,
        projectId: occ.projectId,
        groupKey: g.key,
        path: `M${sx},${sy} C${sx + dx},${sy} ${ex - dx},${ey} ${ex},${ey}`,
      });
    }
  }

  const touchesFocus = (projectId: string, groupKey: string) =>
    focusId !== null && (focusId === `p:${projectId}` || focusId === `g:${groupKey}`);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-600 dark:text-gray-400">{t('networkLead')}</p>
        {focusId && (
          <button
            type="button"
            onClick={() => setFocusId(null)}
            className="min-h-9 px-3 rounded-md border border-gray-300 dark:border-gray-600 text-xs text-gray-700 dark:text-gray-200"
          >
            {t('networkClearFocus')}
          </button>
        )}
      </div>
      <div className="overflow-auto rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-2 max-h-[70vh]">
        <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="block mx-auto" role="img" aria-label={t('tabNetwork')}>
          {edges.map((e) => {
            const hi = touchesFocus(e.projectId, e.groupKey);
            return (
              <path
                key={e.key}
                d={e.path}
                fill="none"
                className={
                  hi
                    ? 'stroke-blue-600 dark:stroke-blue-400'
                    : focusId
                      ? 'stroke-gray-200 dark:stroke-gray-800'
                      : 'stroke-gray-300 dark:stroke-gray-600'
                }
                strokeWidth={hi ? 2.4 : 1.3}
              />
            );
          })}

          {projects.map((p) => {
            const pos = projPos.get(p.id)!;
            const fid = `p:${p.id}`;
            const isSelected = focusId === fid;
            return (
              <g
                key={p.id}
                role="button"
                tabIndex={0}
                onClick={() => setFocusId(isSelected ? null : fid)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    setFocusId(isSelected ? null : fid);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <title>{p.title ?? p.id}</title>
                <rect
                  x={pos.x}
                  y={pos.y}
                  width={cardW}
                  height={rowH}
                  rx={8}
                  className={
                    isSelected
                      ? 'fill-blue-50 dark:fill-blue-950 stroke-blue-600'
                      : 'fill-white dark:fill-gray-800 stroke-gray-300 dark:stroke-gray-600'
                  }
                  strokeWidth={isSelected ? 2 : 1.2}
                />
                <text x={pos.x + 12} y={pos.y + 26} fontSize={12} fontWeight={600} className="fill-gray-900 dark:fill-gray-100">
                  {shortText(p.title ?? p.id, 34)}
                </text>
              </g>
            );
          })}

          {visibleGroups.map((g) => {
            const pos = grpPos.get(g.key)!;
            const fid = `g:${g.key}`;
            const isSelected = focusId === fid;
            return (
              <g
                key={g.key}
                role="button"
                tabIndex={0}
                onClick={() => setFocusId(isSelected ? null : fid)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    setFocusId(isSelected ? null : fid);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <title>{g.label}</title>
                <rect
                  x={pos.x}
                  y={pos.y}
                  width={cardW}
                  height={rowH}
                  rx={8}
                  className={
                    isSelected
                      ? 'fill-blue-50 dark:fill-blue-950 stroke-blue-600'
                      : 'fill-white dark:fill-gray-800 stroke-gray-300 dark:stroke-gray-600'
                  }
                  strokeWidth={isSelected ? 2 : 1.2}
                />
                <rect x={pos.x} y={pos.y} width={5} height={rowH} rx={2} fill={CAT_COLOR[g.category]} />
                <text x={pos.x + 12} y={pos.y + 26} fontSize={12} fontWeight={500} className="fill-gray-900 dark:fill-gray-100">
                  {shortText(g.label, 30)} ({g.projectCount})
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
