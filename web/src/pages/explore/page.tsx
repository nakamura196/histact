'use client';

import { useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';
import CrossProjectExplorer from '@/components/explore/CrossProjectExplorer';

export default function ExplorePage() {
  const t = useTranslations('Explore');
  return (
    <div className="flex flex-col min-h-screen">
      <main className="flex-grow container mx-auto px-4 py-8">
        <div className="mb-4">
          <Link href="/projects" className="text-sm text-blue-700 dark:text-blue-300 hover:underline">
            ← {t('backToProjects')}
          </Link>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">{t('title')}</h1>
        <p className="text-gray-700 dark:text-gray-300 text-sm mb-6">{t('lead')}</p>
        <CrossProjectExplorer />
      </main>
    </div>
  );
}
