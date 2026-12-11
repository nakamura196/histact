'use client';

import { useEffect, useState, useCallback } from 'react';
import { useSession, signIn } from '@/lib/session-client';
import { useLocale, useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';
import { OSFNode } from '@/types/osf';
import { FaFolder, FaLock, FaGlobe, FaSpinner, FaExternalLinkAlt, FaExclamationTriangle } from 'react-icons/fa';
import { KIND_TERMS, UI_TERMS, asLocale } from '@/lib/ui/glossary';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { formatTimestamp } from '@/lib/dates/timestamp';

/** Item shape of GET /api/projects (RDM node + HistAct extras). */
type ProjectItem = OSFNode & {
  histact?: {
    /** Research records only (activity + entity + agent). */
    recordCount?: number;
    resourceCount: number;
    resourcesByKind: Record<string, number>;
    /** Attached files, included in resourcesByKind.entity. */
    fileCount?: number;
    membership: { permissions: string[]; apiKeyCanWrite: boolean };
    rdmSyncedAt?: string | null;
  };
};

type ProjectsResponse = {
  data: ProjectItem[];
  links: { next: string | null; prev: string | null };
  source: 'rdm' | 'cache';
  stale: boolean;
  warning?: { error: string; code: string };
};

const RECORD_KINDS = ['activity', 'entity', 'agent'] as const;

export function ProjectList({ compact = false }: { compact?: boolean }) {
  const t = useTranslations('ProjectList');
  const locale = asLocale(useLocale());
  const { advanced } = useAdvancedMode();
  const { data: session, status } = useSession();
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  const fetchProjects = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setWarning(null);

      const response = await fetch(`/api/projects?page=${page}&per_page=10`);
      const body = await response.json().catch(() => null);

      if (response.status === 401) {
        // RDM のトークン切れなど。勝手にログアウトせず、再ログインを促す
        setNeedsLogin(true);
        setError(t('sessionExpired'));
        return;
      }

      if (!response.ok) {
        throw new Error(body?.error ?? `HTTP ${response.status}`);
      }

      const data = body as ProjectsResponse;
      setProjects(data.data || []);
      setHasMore(!!data.links?.next);
      if (data.stale) setWarning(t('stale'));
    } catch (err) {
      console.error('プロジェクト取得エラー:', err);
      setError(err instanceof Error ? err.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [page, t]);

  useEffect(() => {
    if (status === 'authenticated' && session?.error) {
      setLoading(false);
      setNeedsLogin(true);
      setError(t('sessionExpired'));
    } else if (status === 'authenticated') {
      fetchProjects();
    } else if (status === 'unauthenticated') {
      setLoading(false);
      setError(t('needLogin'));
    }
  }, [status, session?.error, fetchProjects, t]);

  const formatDate = (dateString: string | null | undefined) => {
    if (!dateString) return '—';
    return formatTimestamp(dateString, locale, { dateOnly: true });
  };

  if (status === 'loading' || loading) {
    return (
      <div className="flex flex-col items-center justify-center py-12" role="status">
        <FaSpinner className="animate-spin text-4xl text-blue-700 dark:text-blue-300 mb-4" aria-hidden />
        <p className="text-gray-700 dark:text-gray-300">{t('loading')}</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-6" role="alert">
        <p className="text-red-800 dark:text-red-200 font-medium">{t('errorTitle')}</p>
        <p className="text-red-700 dark:text-red-300 text-sm mt-2">{error}</p>
        {(needsLogin || status === 'unauthenticated') && (
          <button
            type="button"
            onClick={() => signIn('gakunin')}
            className="mt-4 px-4 min-h-11 bg-blue-700 text-white rounded-lg hover:bg-blue-800 transition-colors text-sm"
          >
            {t('signIn')}
          </button>
        )}
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <div className="bg-gray-50 dark:bg-gray-900/30 border border-gray-200 dark:border-gray-700 rounded-lg p-8 text-center">
        <FaFolder className="mx-auto text-5xl text-gray-500 mb-4" aria-hidden />
        <p className="text-gray-800 dark:text-gray-200 font-medium">{t('empty')}</p>
        <p className="text-gray-700 dark:text-gray-300 text-sm mt-2">{t('emptyHint')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {warning && (
        <div className="flex items-start gap-2 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4 text-sm text-yellow-900 dark:text-yellow-100">
          <FaExclamationTriangle className="mt-0.5 shrink-0" aria-hidden />
          <span>{warning}</span>
        </div>
      )}
      <ul className="space-y-4">
        {projects.map((project) => {
          const byKind = project.histact?.resourcesByKind ?? {};
          const records = project.histact?.recordCount ?? RECORD_KINDS.reduce((sum, k) => sum + (byKind[k] ?? 0), 0);
          const shown = (k: (typeof RECORD_KINDS)[number]) => (byKind[k] ?? 0) - (k === 'entity' ? (project.histact?.fileCount ?? 0) : 0);
          const breakdown = RECORD_KINDS.filter((k) => shown(k) > 0)
            .map((k) => `${KIND_TERMS[k][locale]} ${UI_TERMS.count[locale](shown(k))}`)
            .join(locale === 'ja' ? '、' : ', ');
          return (
            <li
              key={project.id}
              className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-4 sm:p-6 hover:shadow-md dark:hover:shadow-gray-900 transition-shadow"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
                    <FaFolder className="text-blue-700 dark:text-blue-300 text-xl" aria-hidden />
                    <h3 className="text-xl font-semibold text-gray-800 dark:text-gray-100 break-words">
                      <Link href={`/projects/${project.id}`} className="hover:underline">
                        {project.attributes.title}
                      </Link>
                    </h3>
                    {project.attributes.public === true && (
                      <span className="inline-flex items-center gap-1 text-xs text-green-800 dark:text-green-200">
                        <FaGlobe aria-hidden /> {t('public')}
                      </span>
                    )}
                    {project.attributes.public === false && (
                      <span className="inline-flex items-center gap-1 text-xs text-gray-700 dark:text-gray-300">
                        <FaLock aria-hidden /> {t('private')}
                      </span>
                    )}
                  </div>

                  <p className="text-sm text-gray-700 dark:text-gray-300 mb-2">
                    {records > 0 ? (
                      <>
                        {t('records', { count: UI_TERMS.count[locale](records) })}
                        {breakdown && <span className="ml-1">（{breakdown}）</span>}
                      </>
                    ) : (
                      t('noRecords')
                    )}
                  </p>

                  {project.attributes.description && !compact && (
                    <p className="text-gray-700 dark:text-gray-300 mb-3 line-clamp-2">{project.attributes.description}</p>
                  )}

                  {!compact && (project.attributes.category || project.attributes.tags?.length) ? (
                    <div className="flex flex-wrap gap-2 mb-3">
                      {advanced && project.attributes.category && (
                        <span className="px-2 py-1 bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-200 text-xs rounded-full">
                          {project.attributes.category}
                        </span>
                      )}
                      {project.attributes.tags?.map((tag) => (
                        <span key={tag} className="px-2 py-1 bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200 text-xs rounded-full">
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-x-4 text-sm text-gray-700 dark:text-gray-300">
                    <span>{t('updated', { date: formatDate(project.attributes.date_modified) })}</span>
                    {!compact && <span>{t('created', { date: formatDate(project.attributes.date_created) })}</span>}
                  </div>
                </div>

                <div className="flex flex-row sm:flex-col gap-2 shrink-0">
                  <Link
                    href={`/projects/${project.id}`}
                    className="inline-flex items-center justify-center px-4 min-h-11 bg-blue-700 text-white rounded-lg hover:bg-blue-800 transition-colors text-sm whitespace-nowrap"
                  >
                    {t('open')}
                  </Link>
                  <a
                    href={project.links.html}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-4 min-h-11 border border-gray-400 dark:border-gray-500 text-gray-800 dark:text-gray-100 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors text-sm whitespace-nowrap"
                  >
                    <span>{t('openInRdm')}</span>
                    <FaExternalLinkAlt className="text-xs" aria-hidden />
                    <span className="sr-only">{t('newWindow')}</span>
                  </a>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {(page > 1 || hasMore) && (
        <div className="flex justify-center gap-4 pt-4">
          {page > 1 && (
            <button
              type="button"
              onClick={() => setPage(page - 1)}
              className="px-4 min-h-11 border border-gray-400 dark:border-gray-500 text-gray-800 dark:text-gray-100 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700"
            >
              {t('prevPage')}
            </button>
          )}
          {hasMore && (
            <button type="button" onClick={() => setPage(page + 1)} className="px-4 min-h-11 bg-blue-700 text-white rounded-lg hover:bg-blue-800">
              {t('nextPage')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
