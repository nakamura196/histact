'use client';

import { useParams } from '@/lib/navigation';
import { useLocale, useTranslations } from 'use-intl';
import { FaProjectDiagram } from 'react-icons/fa';
import StructureView from '@/components/projects/StructureView';
import { UI_TERMS, asLocale } from '@/lib/ui/glossary';

export default function ProjectStructurePage() {
  const params = useParams();
  const projectId = params.id as string;
  const t = useTranslations('Structure');
  const locale = asLocale(useLocale());

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="mb-6">
        <div className="flex items-center space-x-3 mb-2">
          <FaProjectDiagram className="text-blue-700 dark:text-blue-300 text-2xl" aria-hidden />
          <h1 className="text-3xl font-bold text-gray-800 dark:text-gray-100">{UI_TERMS.structure[locale]}</h1>
        </div>
        <p className="text-gray-700 dark:text-gray-300">{t('lead')}</p>
      </div>
      <StructureView projectId={projectId} />
    </div>
  );
}
