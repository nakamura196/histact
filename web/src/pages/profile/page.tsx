'use client';

import { useEffect } from 'react';
import { useTranslations } from 'use-intl';
import { useSession } from '@/lib/session-client';
import { useRouter } from '@/i18n/routing';
import DocumentTitle from '@/components/layout/DocumentTitle';
import { FaUser, FaEnvelope, FaKey, FaClock } from 'react-icons/fa';
import { ApiKeyManager } from '@/components/profile/ApiKeyManager';
import { Timestamp } from '@/lib/ui/Timestamp';

// The session comes from useSession(). It never carries the RDM access token (the cookie is HttpOnly).
export default function ProfilePage() {
  const { data: session, status } = useSession();
  const t = useTranslations('ProfilePage');
  const router = useRouter();

  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/');
  }, [status, router]);

  if (!session) return <div className="container mx-auto px-4 py-8 min-h-[50vh]" />;

  return (
    <div className="container mx-auto px-4 py-8">
      <DocumentTitle title={t('title')} />
      <div className="max-w-3xl mx-auto">
        <h1 className="text-3xl font-bold mb-8">{t('title')}</h1>

        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg p-8">
          {/* User Avatar */}
          <div className="flex items-center space-x-6 mb-8 pb-8 border-b border-gray-200 dark:border-gray-700">
            <div className="w-24 h-24 rounded-full bg-blue-600 flex items-center justify-center text-white text-4xl font-bold">
              {session.user?.name?.[0]?.toUpperCase() || session.user?.email?.[0]?.toUpperCase() || 'U'}
            </div>
            <div>
              <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                {session.user?.name || t('noName')}
              </h2>
              <p className="text-gray-600 dark:text-gray-400">{session.user?.email || t('noEmail')}</p>
            </div>
          </div>

          {/* User Information */}
          <div className="space-y-6">
            <div>
              <h3 className="text-xl font-semibold mb-4">{t('accountInfo')}</h3>
              <dl className="grid grid-cols-1 gap-4">
                <div className="flex items-start">
                  <div className="flex-shrink-0 w-12">
                    <FaUser className="text-gray-400 dark:text-gray-500 text-xl" />
                  </div>
                  <div className="flex-1">
                    <dt className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('name')}</dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                      {session.user?.name || t('notSet')}
                    </dd>
                  </div>
                </div>

                <div className="flex items-start">
                  <div className="flex-shrink-0 w-12">
                    <FaEnvelope className="text-gray-400 dark:text-gray-500 text-xl" />
                  </div>
                  <div className="flex-1">
                    <dt className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('email')}</dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                      {session.user?.email || t('notSet')}
                    </dd>
                  </div>
                </div>

                {session.expires && (
                  <div className="flex items-start">
                    <div className="flex-shrink-0 w-12">
                      <FaClock className="text-gray-400 dark:text-gray-500 text-xl" />
                    </div>
                    <div className="flex-1">
                      <dt className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('sessionExpires')}</dt>
                      <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                        <Timestamp value={session.expires} />
                      </dd>
                    </div>
                  </div>
                )}
              </dl>
            </div>

            {/* API keys, IDs and tokens are for scripts: kept out of the researcher's way. */}
            <details className="pt-6 border-t border-gray-200 dark:border-gray-700">
              <summary className="cursor-pointer min-h-11 flex items-center text-lg font-semibold">{t('developer')}</summary>
              <p className="text-sm text-gray-700 dark:text-gray-300 mb-4">{t('developerHint')}</p>
              <dl className="grid grid-cols-1 gap-4 mb-6">
                <div className="flex items-start">
                  <div className="flex-shrink-0 w-12">
                    <FaKey className="text-gray-400 dark:text-gray-500 text-xl" />
                  </div>
                  <div className="flex-1">
                    <dt className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('userId')}</dt>
                    <dd className="mt-1 text-sm text-gray-900 dark:text-gray-100 font-mono break-all">
                      {session.user?.id || t('notSet')}
                    </dd>
                  </div>
                </div>

              </dl>
            <ApiKeyManager />


            </details>

            {/* Session Error */}
            {session.error && (
              <div className="pt-6 border-t border-gray-200 dark:border-gray-700">
                <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
                  <p className="text-sm text-red-800 dark:text-red-200">
                    {t('sessionError')}: {session.error}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
