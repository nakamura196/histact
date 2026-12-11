'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from '@/lib/navigation';
import { useSession } from '@/lib/session-client';
import { useTranslations } from 'use-intl';
import { authProblemOf, type AuthProblem } from '@/components/layout/ReloginPrompt';
import { OSFStorage } from '@/types/osf';
import { Link } from '@/i18n/routing';
import { responseErrorMessage } from '@/lib/ui/errors';
import {
  FaSpinner,
  FaHdd,
  FaChevronRight,
} from 'react-icons/fa';

export default function StorageListPage() {
  const params = useParams();
  const { status } = useSession();
  const [storages, setStorages] = useState<OSFStorage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authProblem, setAuthProblem] = useState<AuthProblem | null>(null);
  const t = useTranslations('Files');

  const projectId = params.id as string;

  const fetchStorages = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const response = await fetch(`/api/projects/${projectId}/storage`);

      const problem = await authProblemOf(response);
      if (problem) {
        setAuthProblem(problem);
        return;
      }

      if (!response.ok) {
        throw new Error(await responseErrorMessage(response));
      }

      const data = await response.json();
      setStorages(data.data);
    } catch (err) {
      console.error('ストレージ一覧取得エラー:', err);
      setError(err instanceof Error ? err.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [projectId, t]);

  useEffect(() => {
    if (status === 'authenticated') {
      fetchStorages();
    } else if (status === 'unauthenticated') {
      setLoading(false);
      setError(t('needLogin'));
    }
  }, [status, fetchStorages, t]);

  if (authProblem) {
    return (
      <div className="container mx-auto px-4 py-8">
        {/* The project layout shows the sign-in prompt for the same expired login. */}
        <p className="text-gray-600 dark:text-gray-300">{t('relogin')}</p>
      </div>
    );
  }

  if (status === 'loading' || loading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="flex flex-col items-center justify-center py-12">
          <FaSpinner className="animate-spin text-4xl text-blue-600 dark:text-blue-400 mb-4" />
          <p className="text-gray-700 dark:text-gray-300">{t('loading')}</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-6">
          <p className="text-red-800 dark:text-red-200 font-medium">{t('errorTitle')}</p>
          <p className="text-red-600 dark:text-red-300 text-sm mt-2">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8">
      {/* 戻るボタン */}
      <div className="mb-6">
        <Link
          href={`/projects/${projectId}`}
          className="inline-flex items-center space-x-2 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
        >
          <span>←</span>
          <span>{t('backToProject')}</span>
        </Link>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg dark:shadow-gray-900 p-8">
        <div className="flex items-center space-x-3 mb-6">
          <FaHdd className="text-blue-600 dark:text-blue-400 text-3xl" />
          <h1 className="text-3xl font-bold text-gray-800 dark:text-gray-100">{t('title')}</h1>
        </div>

        {storages.length === 0 ? (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400">
            <p>{t('noStorage')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {storages.map((storage) => (
              <Link
                key={storage.id}
                href={`/projects/${projectId}/storage/${storage.attributes.provider}`}
                className="block p-6 bg-gray-50 dark:bg-gray-700 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-4">
                    <FaHdd className="text-indigo-600 dark:text-indigo-400 text-2xl" />
                    <div>
                      <h3 className="text-lg font-semibold text-gray-800 dark:text-gray-100">
                        {storage.attributes.name}
                      </h3>
                      <p className="text-sm text-gray-600 dark:text-gray-300">
                        {t('provider')}: {storage.attributes.provider}
                      </p>
                    </div>
                  </div>
                  <FaChevronRight className="text-gray-400 dark:text-gray-500" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
