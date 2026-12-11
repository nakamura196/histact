'use client';

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from '@/lib/navigation';
import { useSession } from '@/lib/session-client';
import { useLocale, useTranslations } from 'use-intl';
import { authProblemOf, type AuthProblem } from '@/components/layout/ReloginPrompt';
import { OSFFile } from '@/types/osf';
import { responseErrorMessage } from '@/lib/ui/errors';
import { formatTimestamp } from '@/lib/dates/timestamp';
import { Link } from '@/i18n/routing';
import {
  FaFile,
  FaSpinner,
  FaChevronRight,
  FaCopy,
  FaCheck,
  FaDownload,
  FaArrowLeft,
} from 'react-icons/fa';

export default function FileDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const { status } = useSession();
  const [file, setFile] = useState<OSFFile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authProblem, setAuthProblem] = useState<AuthProblem | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const t = useTranslations('Files');
  const dateLocale = useLocale() === 'en' ? 'en' : 'ja-JP';

  const projectId = params.id as string;
  const fileId = params.fileId as string;
  const storageId = searchParams.get('storageId');
  const folderPath = searchParams.get('folderPath');
  const folderId = searchParams.get('folderId');

  useEffect(() => {
    const fetchFileDetail = async () => {
      try {
        setLoading(true);
        setError(null);

        const response = await fetch(`/api/projects/${projectId}/files/${fileId}`);

        const problem = await authProblemOf(response);
        if (problem) {
          setAuthProblem(problem);
          return;
        }

        if (!response.ok) {
          throw new Error(await responseErrorMessage(response));
        }

        const data = await response.json();
        setFile(data.data);
      } catch (err) {
        console.error('ファイル詳細取得エラー:', err);
        setError(
          err instanceof Error ? err.message : t('loadFailed')
        );
      } finally {
        setLoading(false);
      }
    };

    if (status === 'authenticated') {
      fetchFileDetail();
    } else if (status === 'unauthenticated') {
      setLoading(false);
      setError(t('needLogin'));
    }
  }, [status, projectId, fileId, t]);

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return '-';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024)
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  };

  const formatDate = (dateString?: string) => {
    if (!dateString) return '-';
    return formatTimestamp(dateString, dateLocale === 'en' ? 'en' : 'ja');
  };

  const handleCopy = async (text: string, field: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch (err) {
      console.error('コピーに失敗しました:', err);
    }
  };

  const buildBackLink = () => {
    if (storageId) {
      let href = `/projects/${projectId}/storage/${storageId}`;
      if (folderPath) {
        href += `/${folderPath}`;
      }
      if (folderId) {
        href += `?fid=${folderId}`;
      }
      return href;
    }
    return `/projects/${projectId}/storage`;
  };

  const buildBreadcrumbs = () => {
    const breadcrumbs = [
      { label: t('title'), href: `/projects/${projectId}/storage` },
    ];

    if (storageId) {
      breadcrumbs.push({
        label: t('root'),
        href: `/projects/${projectId}/storage/${storageId}`,
      });

      if (folderPath) {
        const pathParts = folderPath.split('/');
        pathParts.forEach((segment, index) => {
          const pathUpToHere = pathParts.slice(0, index + 1).join('/');
          const isLast = index === pathParts.length - 1;
          breadcrumbs.push({
            label: segment,
            href: isLast && folderId
              ? `/projects/${projectId}/storage/${storageId}/${pathUpToHere}?fid=${folderId}`
              : `/projects/${projectId}/storage/${storageId}/${pathUpToHere}`,
          });
        });
      }
    }

    return breadcrumbs;
  };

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
          <p className="text-gray-600 dark:text-gray-300">{t('loadingFile')}</p>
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

  if (!file) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="text-center py-12 text-gray-500 dark:text-gray-400">
          <p>{t('fileNotFound')}</p>
        </div>
      </div>
    );
  }

  const breadcrumbs = buildBreadcrumbs();

  return (
    <div className="container mx-auto px-4 py-8">
      {/* パンくずリスト */}
      <div className="mb-6 bg-white dark:bg-gray-800 rounded-lg shadow dark:shadow-gray-900 p-4">
        <nav className="flex items-center space-x-2 text-sm flex-wrap">
          {breadcrumbs.map((breadcrumb, index) => (
            <div key={index} className="flex items-center space-x-2">
              {index > 0 && <FaChevronRight className="text-gray-400 dark:text-gray-500 text-xs" />}
              <Link
                href={breadcrumb.href}
                className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 hover:underline"
              >
                {breadcrumb.label}
              </Link>
            </div>
          ))}
          <FaChevronRight className="text-gray-400 dark:text-gray-500 text-xs" />
          <span className="text-gray-800 dark:text-gray-100 font-semibold">
            {file.attributes.name}
          </span>
        </nav>
      </div>

      {/* ファイル詳細 */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg dark:shadow-gray-900">
        <div className="p-6 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center space-x-3">
              <FaFile className="text-blue-600 dark:text-blue-400 text-2xl" />
              <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">
                {file.attributes.name}
              </h1>
            </div>
            <div className="flex items-center space-x-2">
              <Link
                href={buildBackLink()}
                className="inline-flex items-center space-x-2 px-4 py-2 text-sm text-gray-600 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors"
              >
                <FaArrowLeft />
                <span>{t('back')}</span>
              </Link>
              {file.links.download && (
                <a
                  href={file.links.download}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center space-x-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors text-sm"
                >
                  <FaDownload />
                  <span>{t('download')}</span>
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="p-6">
          <dl className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <dt className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">
                {t('fileName')}
              </dt>
              <dd className="text-gray-900 dark:text-gray-100">
                {file.attributes.name}
              </dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">
                {t('size')}
              </dt>
              <dd className="text-gray-900 dark:text-gray-100">
                {formatFileSize(file.attributes.size)}
              </dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">
                {t('created')}
              </dt>
              <dd className="text-gray-900 dark:text-gray-100">
                {formatDate(file.attributes.date_created)}
              </dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">
                {t('modified')}
              </dt>
              <dd className="text-gray-900 dark:text-gray-100">
                {formatDate(file.attributes.date_modified)}
              </dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">
                {t('path')}
              </dt>
              <dd className="text-gray-900 dark:text-gray-100 font-mono text-sm">
                {file.attributes.materialized_path}
              </dd>
            </div>

            <div>
              <dt className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">
                {t('provider')}
              </dt>
              <dd className="text-gray-900 dark:text-gray-100">
                {file.attributes.provider}
              </dd>
            </div>

            {/* URI (RDF用) */}
            <div className="md:col-span-2">
              <dt className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">
                {t('uriForRdf')}
              </dt>
              <dd className="flex items-center space-x-2">
                <code className="flex-1 text-sm bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200 px-3 py-2 rounded-md font-mono break-all">
                  {file.links.self}
                </code>
                <button
                  onClick={() => handleCopy(file.links.self, 'uri')}
                  className="flex-shrink-0 p-2 text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors"
                  title={t('copyUri')} aria-label={t('copyUri')}
                >
                  {copiedField === 'uri' ? (
                    <FaCheck className="text-green-500 dark:text-green-400" />
                  ) : (
                    <FaCopy />
                  )}
                </button>
              </dd>
            </div>

            {/* ダウンロードリンク */}
            {file.links.download && (
              <div className="md:col-span-2">
                <dt className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">
                  {t('downloadUrl')}
                </dt>
                <dd className="flex items-center space-x-2">
                  <code className="flex-1 text-sm bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200 px-3 py-2 rounded-md font-mono break-all">
                    {file.links.download}
                  </code>
                  <button
                    onClick={() => handleCopy(file.links.download!, 'download')}
                    className="flex-shrink-0 p-2 text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors"
                    title={t('copyDownloadUrl')} aria-label={t('copyDownloadUrl')}
                  >
                    {copiedField === 'download' ? (
                      <FaCheck className="text-green-500 dark:text-green-400" />
                    ) : (
                      <FaCopy />
                    )}
                  </button>
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>
    </div>
  );
}
