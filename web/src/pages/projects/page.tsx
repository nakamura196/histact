'use client';

import { useLocale, useTranslations } from 'use-intl';
import { ProjectList } from '@/components/ProjectList';
import { UI_TERMS, asLocale } from '@/lib/ui/glossary';

export default function ProjectsPage() {
  const t = useTranslations('ProjectList');
  const locale = asLocale(useLocale());
  return (
    <div className="flex flex-col min-h-screen">
      <main className="flex-grow container mx-auto px-4 py-8">
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100 mb-2">{UI_TERMS.myProjects[locale]}</h1>
        <p className="text-gray-700 dark:text-gray-300 text-sm mb-6">{t('lead')}</p>
        <ProjectList />
      </main>
    </div>
  );
}
