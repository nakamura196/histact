'use client';

import { useParams } from '@/lib/navigation';
import { useLocale, useTranslations } from 'use-intl';
import ProjectTimelineView from '@/components/projects/ProjectTimelineView';
import { FaClock } from 'react-icons/fa';
import { KIND_TERMS, UI_TERMS, asLocale } from '@/lib/ui/glossary';

export default function ProjectTimelinePage() {
  const params = useParams();
  const projectId = params.id as string;
  const t = useTranslations('Timeline');
  const locale = asLocale(useLocale());

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-8">
        <div className="flex items-center space-x-3 mb-2">
          <FaClock className="text-blue-700 dark:text-blue-300 text-2xl" aria-hidden />
          <h1 className="text-3xl font-bold text-gray-800 dark:text-gray-100">{UI_TERMS.timeline[locale]}</h1>
        </div>
        <p className="text-gray-700 dark:text-gray-300">{t('lead', { kind: KIND_TERMS.activity[locale] })}</p>
      </div>

      <ProjectTimelineView projectId={projectId} />
    </div>
  );
}
