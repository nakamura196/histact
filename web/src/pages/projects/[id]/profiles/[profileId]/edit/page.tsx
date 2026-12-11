'use client';

import { useParams } from '@/lib/navigation';
import { useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';
import ProfileEditor from '@/components/profiles/ProfileEditor';

export default function EditProfilePage() {
  const { id, profileId } = useParams<{ id: string; profileId: string }>();
  const t = useTranslations('SettingsProfiles');
  return (
    <div className="container mx-auto px-4 py-8">
      <Link href={`/projects/${id}/profiles`} className="inline-flex min-h-11 items-center text-blue-700 dark:text-blue-300 hover:underline">
        ← {t('backToList')}
      </Link>
      <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100 mt-2 mb-2">{t('editTitle')}</h1>
      <p className="text-gray-700 dark:text-gray-300 mb-6">{t('editorIntro')}</p>
      <ProfileEditor projectId={id} profileId={profileId} />
    </div>
  );
}
