'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';
import { FaArchive, FaListUl, FaPlus, FaSitemap, FaUsers } from 'react-icons/fa';
import type { ClassNode } from '@/lib/store/queries';
import { KIND_TERMS, UI_TERMS, classHint } from '@/lib/ui/glossary';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { EmptyState, ErrorBox, KIND_META, SkeletonList, classLabel, useGlossaryLocale, useJson, type BrowseKind } from './shared';
import { profileDescriptionText } from '@/lib/profiles/standard/profiles';

const API: Record<BrowseKind, { path: string; key: string }> = {
  activity: { path: 'activities', key: 'activityTypes' },
  entity: { path: 'entities', key: 'entityTypes' },
  agent: { path: 'agents', key: 'agentTypes' },
};

/** Subset of GET /api/projects/{id}/profiles used for the descriptions. */
type ProfilesResponse = { data: Array<{ description: string | null; activeFor: string[] }> };

// Static class strings so Tailwind can see them.
const DEPTH_STYLES: Record<BrowseKind, string[]> = {
  activity: [
    'bg-yellow-50 dark:bg-yellow-900/30 border-yellow-600 dark:border-yellow-500 text-gray-900 dark:text-yellow-50',
    'bg-purple-50 dark:bg-purple-900/30 border-purple-600 dark:border-purple-500 text-gray-900 dark:text-purple-50',
    'bg-blue-50 dark:bg-blue-900/30 border-blue-600 dark:border-blue-500 text-gray-900 dark:text-blue-50',
  ],
  entity: [
    'bg-green-50 dark:bg-green-900/30 border-green-600 dark:border-green-500 text-gray-900 dark:text-green-50',
    'bg-teal-50 dark:bg-teal-900/30 border-teal-600 dark:border-teal-500 text-gray-900 dark:text-teal-50',
    'bg-cyan-50 dark:bg-cyan-900/30 border-cyan-600 dark:border-cyan-500 text-gray-900 dark:text-cyan-50',
  ],
  agent: [
    'bg-orange-50 dark:bg-orange-900/30 border-orange-600 dark:border-orange-500 text-gray-900 dark:text-orange-50',
    'bg-amber-50 dark:bg-amber-900/30 border-amber-600 dark:border-amber-500 text-gray-900 dark:text-amber-50',
    'bg-yellow-50 dark:bg-yellow-900/30 border-yellow-600 dark:border-yellow-500 text-gray-900 dark:text-yellow-50',
  ],
};

const TABS: Array<{ kind: BrowseKind; icon: typeof FaSitemap; active: string }> = [
  { kind: 'activity', icon: FaListUl, active: 'bg-purple-700' },
  { kind: 'entity', icon: FaArchive, active: 'bg-green-700' },
  { kind: 'agent', icon: FaUsers, active: 'bg-orange-700' },
];

export function ClassHierarchyView({ projectId, kind }: { projectId: string; kind: BrowseKind }) {
  const t = useTranslations('Browse');
  const locale = useGlossaryLocale();
  const { advanced } = useAdvancedMode();
  const [showEmpty, setShowEmpty] = useState(false);
  const meta = KIND_META[kind];
  const { data, error } = useJson<Record<string, unknown>>(`/api/projects/${projectId}/${API[kind].path}/hierarchy`);
  const profiles = useJson<ProfilesResponse>(`/api/projects/${projectId}/profiles`).data;
  const nodes = (data?.[API[kind].key] as ClassNode[] | undefined) ?? null;

  /** Class IRI -> description of the profile the forms actually use. */
  const profileDescriptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of profiles?.data ?? []) for (const c of p.activeFor) if (p.description) map.set(c, profileDescriptionText(p.description, locale) ?? p.description);
    return map;
  }, [profiles, locale]);

  const visible = useMemo(
    () => (nodes ?? []).filter((n) => showEmpty || n.parent === null || n.totalCount > 0),
    [nodes, showEmpty]
  );
  const total = nodes?.[0]?.totalCount ?? 0;
  const hidden = (nodes?.length ?? 0) - visible.length;
  const kindName = KIND_TERMS[kind][locale];
  const oneName = KIND_TERMS[kind].one[locale];
  const count = (n: number) => UI_TERMS.count[locale](n);

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-2">
        <h1 className="text-2xl font-bold flex items-center gap-2 text-gray-800 dark:text-gray-100">
          <FaSitemap className="text-purple-700 dark:text-purple-300" aria-hidden />
          {UI_TERMS.browseByKind[locale]}
        </h1>
        <Link
          href={`/projects/${projectId}/${meta.newPath}`}
          className="inline-flex items-center gap-2 px-4 min-h-11 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800"
        >
          <FaPlus aria-hidden /> {t('newRecord', { kind: oneName })}
        </Link>
      </div>
      <p className="mb-6 text-sm text-gray-700 dark:text-gray-300">{t('byKindLead')}</p>

      <div className="flex flex-wrap gap-2 mb-6" role="tablist" aria-label={UI_TERMS.browseByKind[locale]}>
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const label = KIND_TERMS[tab.kind][locale];
          return tab.kind === kind ? (
            <div
              key={tab.kind}
              role="tab"
              aria-selected="true"
              className={`px-4 min-h-11 rounded-lg ${tab.active} text-white font-medium flex items-center gap-2`}
            >
              <Icon aria-hidden /> {label}
            </div>
          ) : (
            <Link
              key={tab.kind}
              role="tab"
              aria-selected="false"
              href={`/projects/${projectId}/${KIND_META[tab.kind].treePath}`}
              className="px-4 min-h-11 rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-100 hover:bg-gray-300 dark:hover:bg-gray-600 font-medium flex items-center gap-2 transition-colors"
            >
              <Icon aria-hidden /> {label}
            </Link>
          );
        })}
      </div>

      {error && <ErrorBox message={`${t('loadFailed')} ${error}`} />}

      {!error && !nodes && (
        <div className="max-w-4xl">
          <SkeletonList rows={6} className="h-14" />
        </div>
      )}

      {nodes && (
        <div className="bg-white dark:bg-gray-800 rounded-lg p-4 md:p-6 max-w-4xl">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4 text-sm text-gray-700 dark:text-gray-300">
            <span>{t('kindTotal', { kind: kindName, count: count(total) })}</span>
            <label className="inline-flex items-center gap-2 cursor-pointer min-h-11">
              <input type="checkbox" className="w-4 h-4" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
              {t('showEmptyKinds')}
              {!showEmpty && hidden > 0 ? t('hiddenCount', { count: hidden }) : ''}
            </label>
          </div>

          {total === 0 && (
            <div className="mb-4">
              <EmptyState>
                {t('noneYet', { kind: kindName })}
                <Link href={`/projects/${projectId}/${meta.newPath}`} className="ml-1 text-blue-700 dark:text-blue-300 hover:underline">
                  {t('newRecord', { kind: oneName })}
                </Link>
              </EmptyState>
            </div>
          )}

          <ul className="space-y-2">
            {visible.map((node) => {
              const style = DEPTH_STYLES[kind][Math.min(node.depth, 2)];
              const name = classLabel(node.uri, locale, node.label);
              const description = profileDescriptions.get(node.uri) ?? classHint(node.uri, locale);
              return (
                <li key={node.uri} style={{ marginLeft: `${Math.min(node.depth, 6) * 1.25}rem` }}>
                  <Link
                    href={`/projects/${projectId}/${meta.treePath}/${encodeURIComponent(node.id)}`}
                    className={`block border-l-4 p-3 rounded hover:shadow-md transition-shadow ${style}`}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold">{name}</span>{' '}
                        <span className="tabular-nums">{count(node.count)}</span>
                        {advanced && (
                          <span className="ml-2 text-xs font-mono text-gray-700 dark:text-gray-300 break-all">{node.curie ?? node.uri}</span>
                        )}
                        {advanced && node.inferred && (
                          <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-white/70 dark:bg-black/30" title={t('inferredHint')}>
                            {t('inferred')}
                          </span>
                        )}
                      </div>
                      {node.totalCount !== node.count && (
                        <span className="px-2 py-0.5 text-xs rounded-full bg-white/80 dark:bg-black/30 whitespace-nowrap">
                          {t('includingSubkinds', { count: count(node.totalCount) })}
                        </span>
                      )}
                    </div>
                    {description && <p className="text-sm mt-1 text-gray-700 dark:text-gray-200">{description}</p>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
