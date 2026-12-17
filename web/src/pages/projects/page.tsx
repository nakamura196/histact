'use client';

import { useLocale, useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';
import { ProjectList } from '@/components/ProjectList';
import { UI_TERMS, asLocale } from '@/lib/ui/glossary';

export default function ProjectsPage() {
  const t = useTranslations('ProjectList');
  const tNav = useTranslations('SiteHeader');
  const locale = asLocale(useLocale());
  return (
    <div className="flex flex-col min-h-screen">
      <main className="flex-grow container mx-auto px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">{UI_TERMS.myProjects[locale]}</h1>
          <Link
            href="/explore"
            className="inline-flex items-center min-h-11 px-4 rounded-lg border border-blue-600 text-blue-700 dark:text-blue-300 dark:border-blue-400 text-sm font-medium hover:bg-blue-50 dark:hover:bg-blue-900/30"
          >
            {tNav('explore')}
          </Link>
        </div>
        <p className="text-gray-700 dark:text-gray-300 text-sm mb-6">{t('lead')}</p>
        <ProjectList />
      </main>
    </div>
  );
}
