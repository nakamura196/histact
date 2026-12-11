'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams } from '@/lib/navigation';
import { useSession } from '@/lib/session-client';
import { useLocale, useTranslations } from 'use-intl';
import { authProblemOf, type AuthProblem } from '@/components/layout/ReloginPrompt';
import { OSFFile } from '@/types/osf';
import { responseErrorMessage } from '@/lib/ui/errors';
import { formatTimestamp } from '@/lib/dates/timestamp';
import { Link, useRouter } from '@/i18n/routing';
import {
  FaFolder,
  FaFile,
  FaSpinner,
  FaHdd,
  FaChevronRight,
  FaCopy,
  FaCheck,
  FaCloudUploadAlt,
  FaExternalLinkAlt,
} from 'react-icons/fa';

export default function FileBrowserPage() {
  const params = useParams();
  const router = useRouter();
  const { status } = useSession();
  const [files, setFiles] = useState<OSFFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authProblem, setAuthProblem] = useState<AuthProblem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const t = useTranslations('Files');
  const dateLocale = useLocale() === 'en' ? 'en' : 'ja-JP';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const projectId = params.id as string;
  const storageId = params.storageId as string;
  const path = params.path as string[] | undefined;

  const fetchFiles = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      // URLSearchParamsからファイルIDを取得
      const searchParams = new URLSearchParams(window.location.search);
      const fileId = searchParams.get('fid');
      setCurrentFolderId(fileId);

      let url: string;
      if (fileId) {
        // ファイルIDが指定されている場合（フォルダ内）
        url = `/api/projects/${projectId}/storage/${storageId}?fid=${encodeURIComponent(fileId)}`;
      } else {
        // ルートの場合
        url = `/api/projects/${projectId}/storage/${storageId}`;
      }

      const response = await fetch(url);

      const problem = await authProblemOf(response);
      if (problem) {
        setAuthProblem(problem);
        return;
      }

      if (!response.ok) {
        throw new Error(await responseErrorMessage(response));
      }

      const data = await response.json();
      setFiles(data.data);
    } catch (err) {
      console.error('ファイル/フォルダ取得エラー:', err);
      setError(
        err instanceof Error ? err.message : t('loadFailed')
      );
    } finally {
      setLoading(false);
    }
  }, [projectId, storageId, t]);

  useEffect(() => {
    if (status === 'authenticated') {
      fetchFiles();
    } else if (status === 'unauthenticated') {
      setLoading(false);
      setError(t('needLogin'));
    }
  }, [status, fetchFiles, t]);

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

  const handleCopyUri = async (e: React.MouseEvent, file: OSFFile) => {
    e.stopPropagation(); // 行クリックイベントを防止
    const uri = file.links.self; // RDF記述用にAPI URIを使用
    if (uri) {
      try {
        await navigator.clipboard.writeText(uri);
        setCopiedId(file.id);
        setTimeout(() => setCopiedId(null), 2000);
      } catch (err) {
        console.error('コピーに失敗しました:', err);
      }
    }
  };

  const handleCopyFolderUri = async () => {
    if (!currentFolderId) return;
    // RDM API URI形式でフォルダURIを構成
    const uri = `https://api.rdm.nii.ac.jp/v2/files/${currentFolderId}/`;
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedId('current-folder');
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      console.error('コピーに失敗しました:', err);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const droppedFiles = Array.from(e.dataTransfer.files);
    if (droppedFiles.length === 0) return;

    setUploading(true);
    setUploadError(null);

    try {
      for (const file of droppedFiles) {
        // Raw body (not multipart): the server streams it to RDM without buffering.
        const q = new URLSearchParams({ name: file.name });
        if (currentFolderId) q.set('folderId', currentFolderId);

        const response = await fetch(
          `/api/projects/${projectId}/storage/${storageId}/upload?${q}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: file,
          }
        );

        const problem = await authProblemOf(response);
        if (problem) {
          setAuthProblem(problem);
          return;
        }

        if (!response.ok) {
          throw new Error(await responseErrorMessage(response));
        }
      }

      // アップロード成功後、ファイル一覧を再取得
      await fetchFiles();
    } catch (err) {
      console.error('アップロードエラー:', err);
      setUploadError(
        err instanceof Error ? err.message : t('uploadFailed')
      );
    } finally {
      setUploading(false);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = e.target.files;
    if (!selectedFiles || selectedFiles.length === 0) return;

    setUploading(true);
    setUploadError(null);

    try {
      for (const file of Array.from(selectedFiles)) {
        // Raw body (not multipart): the server streams it to RDM without buffering.
        const q = new URLSearchParams({ name: file.name });
        if (currentFolderId) q.set('folderId', currentFolderId);

        const response = await fetch(
          `/api/projects/${projectId}/storage/${storageId}/upload?${q}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: file,
          }
        );

        const problem = await authProblemOf(response);
        if (problem) {
          setAuthProblem(problem);
          return;
        }

        if (!response.ok) {
          throw new Error(await responseErrorMessage(response));
        }
      }

      await fetchFiles();
    } catch (err) {
      console.error('アップロードエラー:', err);
      setUploadError(
        err instanceof Error ? err.message : t('uploadFailed')
      );
    } finally {
      setUploading(false);
      // ファイル入力をリセット
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const buildBreadcrumbs = () => {
    const breadcrumbs = [
      { label: t('title'), href: `/projects/${projectId}/storage` },
      { label: t('root'), href: `/projects/${projectId}/storage/${storageId}` },
    ];

    if (path && path.length > 0) {
      path.forEach((segment, index) => {
        const pathUpToHere = path.slice(0, index + 1).join('/');
        breadcrumbs.push({
          label: segment,
          href: `/projects/${projectId}/storage/${storageId}/${pathUpToHere}`,
        });
      });
    }

    return breadcrumbs;
  };

  const handleFileClick = (file: OSFFile) => {
    if (file.attributes.kind === 'folder') {
      // フォルダの場合、そのフォルダ内に遷移
      const currentPath = path ? path.join('/') : '';
      const newPath = currentPath
        ? `${currentPath}/${file.attributes.name}`
        : file.attributes.name;
      // ファイルIDをクエリパラメータとして渡す
      router.push(`/projects/${projectId}/storage/${storageId}/${newPath}?fid=${encodeURIComponent(file.id)}`);
    } else {
      // ファイルの場合、ファイル詳細ページに遷移
      // 親フォルダに戻れるようにストレージIDとパスを渡す
      const searchParams = new URLSearchParams(window.location.search);
      const currentFolderId = searchParams.get('fid');
      const currentPath = path ? path.join('/') : '';

      const urlParams = new URLSearchParams({
        storageId,
        ...(currentPath && { folderPath: currentPath }),
        ...(currentFolderId && { folderId: currentFolderId }),
      });

      router.push(`/projects/${projectId}/files/${file.id}?${urlParams.toString()}`);
    }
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
          <p className="text-gray-600 dark:text-gray-300">{t('loadingFiles')}</p>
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

  const breadcrumbs = buildBreadcrumbs();

  return (
    <div className="container mx-auto px-4 py-8">
      {/* パンくずリスト */}
      <div className="mb-6 bg-white dark:bg-gray-800 rounded-lg shadow dark:shadow-gray-900 p-4">
        <nav className="flex items-center space-x-2 text-sm">
          {breadcrumbs.map((breadcrumb, index) => (
            <div key={index} className="flex items-center space-x-2">
              {index > 0 && <FaChevronRight className="text-gray-400 dark:text-gray-500 text-xs" />}
              {index === breadcrumbs.length - 1 ? (
                <span className="text-gray-800 dark:text-gray-100 font-semibold">
                  {breadcrumb.label}
                </span>
              ) : (
                <Link
                  href={breadcrumb.href}
                  className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 hover:underline"
                >
                  {breadcrumb.label}
                </Link>
              )}
            </div>
          ))}
        </nav>
      </div>

      {/* アップロードエラー表示 */}
      {uploadError && (
        <div className="mb-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <p className="text-red-800 dark:text-red-200 text-sm">{uploadError}</p>
          <button
            onClick={() => setUploadError(null)}
            className="mt-2 text-sm text-red-600 dark:text-red-400 underline"
          >
            {t('close')}
          </button>
        </div>
      )}

      {/* ファイル/フォルダ一覧 */}
      <div
        className={`bg-white dark:bg-gray-800 rounded-lg shadow-lg dark:shadow-gray-900 relative ${
          isDragging ? 'ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-gray-900' : ''
        }`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* ドラッグ中のオーバーレイ */}
        {isDragging && (
          <div className="absolute inset-0 bg-blue-500/10 dark:bg-blue-400/10 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-blue-500 dark:border-blue-400">
            <div className="text-center">
              <FaCloudUploadAlt className="text-6xl text-blue-500 dark:text-blue-400 mx-auto mb-4" />
              <p className="text-lg font-medium text-blue-700 dark:text-blue-300">
                {t('dropToUpload')}
              </p>
            </div>
          </div>
        )}

        {/* アップロード中のオーバーレイ */}
        {uploading && (
          <div className="absolute inset-0 bg-white/80 dark:bg-gray-800/80 z-20 flex items-center justify-center rounded-lg">
            <div className="text-center">
              <FaSpinner className="animate-spin text-4xl text-blue-600 dark:text-blue-400 mx-auto mb-4" />
              <p className="text-gray-600 dark:text-gray-300">{t('uploading')}</p>
            </div>
          </div>
        )}
        <div className="p-6 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <FaHdd className="text-blue-600 dark:text-blue-400 text-2xl" />
              <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">
                {path && path.length > 0 ? path[path.length - 1] : t('rootFolder')}
              </h1>
            </div>
            <div className="flex items-center space-x-2">
              {/* ファイルアップロードボタン */}
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileSelect}
                className="hidden"
                multiple
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center space-x-2 px-3 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <FaCloudUploadAlt />
                <span>{t('upload')}</span>
              </button>
              <a
                href={`https://rdm.nii.ac.jp/${projectId}/files/dir/${storageId.includes(':') ? storageId.split(':')[1] : storageId}/${path ? path.join('/') + '/' : ''}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center space-x-2 px-3 py-2 text-sm text-gray-600 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 border border-gray-300 dark:border-gray-600 hover:border-blue-400 dark:hover:border-blue-400 rounded-md transition-colors"
                title={t('openInRdmHint')}
              >
                <FaExternalLinkAlt />
                <span>{t('openInRdm')}</span>
              </a>
              {currentFolderId && (
                <button
                  onClick={handleCopyFolderUri}
                  className="inline-flex items-center space-x-2 px-3 py-2 text-sm text-gray-600 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors"
                  title={t('copyFolderUri')}
                >
                  {copiedId === 'current-folder' ? (
                    <>
                      <FaCheck className="text-green-500 dark:text-green-400" />
                      <span>{t('copied')}</span>
                    </>
                  ) : (
                    <>
                      <FaCopy />
                      <span>{t('copyFolderUri')}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>

        {files.length === 0 ? (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400">
            <p>{t('noFiles')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-gray-700 border-b border-gray-200 dark:border-gray-600">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                    {t('name')}
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                    {t('size')}
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                    {t('modified')}
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                    {t('uri')}
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                {files.map((file) => (
                  <tr
                    key={file.id}
                    className="hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer"
                    onClick={() => handleFileClick(file)}
                  >
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center space-x-3">
                        {file.attributes.kind === 'folder' ? (
                          <FaFolder className="text-yellow-500 dark:text-yellow-400 text-xl" />
                        ) : (
                          <FaFile className="text-gray-400 dark:text-gray-500 text-xl" />
                        )}
                        <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                          {file.attributes.name}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className="text-sm text-gray-500 dark:text-gray-400">
                        {file.attributes.kind === 'folder'
                          ? '-'
                          : formatFileSize(file.attributes.size)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className="text-sm text-gray-500 dark:text-gray-400">
                        {formatDate(file.attributes.date_modified)}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-center">
                      <button
                        onClick={(e) => handleCopyUri(e, file)}
                        className="inline-flex items-center justify-center p-2 text-gray-500 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-md transition-colors"
                        title={t('copyUri')} aria-label={t('copyUri')}
                      >
                        {copiedId === file.id ? (
                          <FaCheck className="text-green-500 dark:text-green-400" />
                        ) : (
                          <FaCopy />
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
