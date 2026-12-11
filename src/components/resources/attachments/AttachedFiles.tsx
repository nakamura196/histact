'use client';

import { useCanWrite } from '@/components/layout/ProjectAccess';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from '@/lib/session-client';
import { useTranslations } from 'use-intl';
import { FaExternalLinkAlt, FaPaperclip, FaSpinner, FaTrashAlt, FaUnlink } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { formatBytes, isPreviewableImage, type Attachment } from '@/lib/attachments/model';
import { resourceHref } from '@/lib/store/links';
import { Card, buttonClass } from '../ui';
import { deleteRdmFile, listAttachments, updateMediaLinks } from './api';
import AttachFileDialog, { type AttachTab } from './AttachFileDialog';
import AttachProblem, { SignInButton } from './AttachProblem';
import { fileKindKey } from './FileIcon';
import { FileThumb, ImagePreviewDialog } from './FilePreview';

/**
 * 「添付ファイル」 section of a record's detail page. This is the one place where
 * files are attached and removed; the edit form leaves the links untouched.
 */
export default function AttachedFiles({ projectId, resourceId, onChanged }: { projectId: string; resourceId: string; onChanged: () => void }) {
  const { status } = useSession();
  const t = useTranslations('DetailAttach');
  const tc = useTranslations('DetailCommon');
  const [items, setItems] = useState<{ key: string; list: Attachment[] } | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [dialog, setDialog] = useState<{ tab: AttachTab; files: File[] } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  /** Second step of 外す: permanently delete the file in RDM. */
  const [deleting, setDeleting] = useState<{ uri: string; understood: boolean } | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<(Attachment & { fileId: string }) | null>(null);

  const key = `${projectId}|${resourceId}|${reloadTick}`;
  useEffect(() => {
    let alive = true;
    listAttachments(projectId, resourceId)
      .then((list) => {
        if (!alive) return;
        setItems({ key, list });
        setLoadError(null);
      })
      .catch((err) => alive && setLoadError(err));
    return () => {
      alive = false;
    };
  }, [projectId, resourceId, key]);

  const list = items?.list ?? null;
  const attachedFileIds = useMemo(() => new Set((list ?? []).map((a) => a.fileId).filter((x): x is string => !!x)), [list]);
  const canWrite = useCanWrite();
  // Attaching and removing need both a browser login (RDM token) and write permission.
  const signedIn = status === 'authenticated' && canWrite;
  // Previews need the visitor's own RDM token: anonymous visitors of public projects only see icons.
  const previewNeedsSignIn = status === 'unauthenticated' && (list ?? []).some((a) => a.fileId && isPreviewableImage(a.encodingFormat, a.name));

  const changed = useCallback(() => {
    setReloadTick((t) => t + 1);
    onChanged();
  }, [onChanged]);

  const remove = async (a: Attachment) => {
    setRemoving(true);
    setProblem(null);
    try {
      await updateMediaLinks(projectId, resourceId, { remove: [a.uri] });
      setConfirming(null);
      changed();
    } catch (err) {
      setProblem(err);
    } finally {
      setRemoving(false);
    }
  };

  const deleteFile = async (a: Attachment) => {
    if (!a.fileId) return;
    setRemoving(true);
    setProblem(null);
    try {
      await deleteRdmFile(projectId, a.fileId);
      setConfirming(null);
      setDeleting(null);
      changed();
    } catch (err) {
      setProblem(err);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        if (!signedIn || dialog || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!signedIn || dialog) return;
        e.preventDefault();
        setDragging(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) setDialog({ tab: 'computer', files });
      }}
      className={`rounded-lg ${dragging ? 'ring-2 ring-blue-500 ring-offset-2 dark:ring-offset-gray-900' : ''}`}
      data-testid="attached-files"
    >
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100 flex items-center gap-2">
              <FaPaperclip className="text-gray-500" aria-hidden /> {t('title')}
              {list && list.length > 0 && <span className="text-sm font-normal text-gray-600 dark:text-gray-400">{t('count', { count: list.length })}</span>}
            </h2>
            <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">{t('explain')}</p>
          </div>
          {signedIn ? (
            <button type="button" className={buttonClass.primary} onClick={() => setDialog({ tab: 'computer', files: [] })}>
              <FaPaperclip aria-hidden /> {t('attach')}
            </button>
          ) : status === 'unauthenticated' ? (
            <SignInButton label={t('signInToAttach')} />
          ) : null}
        </div>

        {loadError !== null ? (
          <AttachProblem error={loadError} />
        ) : list === null ? (
          <p className="flex items-center gap-2 text-sm text-gray-500">
            <FaSpinner className="animate-spin" aria-hidden /> {t('loading')}
          </p>
        ) : list.length === 0 ? (
          <div className="text-sm text-gray-600 dark:text-gray-400 border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-lg px-4 py-6 text-center">
            {t('empty')}
            {signedIn && <span className="block mt-1">{t('dropHint')}</span>}
          </div>
        ) : (
          <ul className="divide-y divide-gray-200 dark:divide-gray-700">
            {list.map((a) => (
              <li key={a.uri} className="py-3">
                <div className="flex flex-wrap sm:flex-nowrap items-start gap-3">
                  <FileThumb
                    projectId={projectId}
                    file={a}
                    size="md"
                    iconClassName="text-3xl mt-0.5"
                    onOpen={a.fileId ? () => setPreview({ ...a, fileId: a.fileId! }) : undefined}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-gray-800 dark:text-gray-100 break-all">
                      {a.id ? (
                        <Link href={resourceHref(projectId, { id: a.id, kind: 'entity' })} className="hover:underline">
                          {a.name}
                        </Link>
                      ) : (
                        a.name
                      )}
                    </p>
                    <p className="text-xs text-gray-600 dark:text-gray-400">
                      {[t(fileKindKey(a.encodingFormat, a.name)), formatBytes(a.contentSize)].filter(Boolean).join(' ・ ')}
                    </p>
                  </div>
                  <div className="flex w-full sm:w-auto flex-wrap justify-end gap-2 shrink-0">
                    {a.contentUrl && (
                      <a href={a.contentUrl} target="_blank" rel="noopener noreferrer" className={buttonClass.compact}>
                        <FaExternalLinkAlt aria-hidden /> {t('openInRdm')}
                      </a>
                    )}
                    {signedIn && confirming !== a.uri && (
                      <button type="button" className={buttonClass.compact} onClick={() => { setConfirming(a.uri); setProblem(null); }}>
                        <FaUnlink aria-hidden /> {t('detach')}
                      </button>
                    )}
                  </div>
                </div>
                {confirming === a.uri && (
                  <div className="mt-3 p-3 border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 rounded-lg space-y-2">
                    <p className="text-sm text-amber-900 dark:text-amber-100">
                      {t('detachQuestion', { name: a.name })}
                      <br />
                      {t('detachExplain')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={buttonClass.secondary} onClick={() => remove(a)} disabled={removing}>
                        {removing ? <FaSpinner className="animate-spin" aria-hidden /> : <FaUnlink aria-hidden />} {t('detach')}
                      </button>
                      <button type="button" className={buttonClass.secondary} onClick={() => { setConfirming(null); setDeleting(null); }} disabled={removing}>
                        {tc('cancel')}
                      </button>
                      {a.fileId && deleting?.uri !== a.uri && (
                        <button type="button" className={buttonClass.secondary} onClick={() => setDeleting({ uri: a.uri, understood: false })} disabled={removing}>
                          <FaTrashAlt aria-hidden /> {t('deleteFromRdm')}
                        </button>
                      )}
                    </div>
                    {deleting?.uri === a.uri && (
                      <div className="mt-2 p-3 border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/20 rounded-lg space-y-2">
                        <p className="text-sm text-red-900 dark:text-red-100">
                          {t('deleteQuestion', { name: a.name })}
                          <br />
                          {t('deleteExplain')}
                        </p>
                        <label htmlFor={`understood-${a.uri}`} className="flex items-center gap-2 text-sm text-red-900 dark:text-red-100 min-h-11">
                          <input
                            id={`understood-${a.uri}`}
                            type="checkbox"
                            className="h-5 w-5"
                            checked={deleting.understood}
                            onChange={(e) => setDeleting({ uri: a.uri, understood: e.target.checked })}
                          />
                          {t('deleteUnderstood')}
                        </label>
                        <button type="button" className={buttonClass.danger} onClick={() => deleteFile(a)} disabled={removing || !deleting.understood}>
                          {removing ? <FaSpinner className="animate-spin" aria-hidden /> : <FaTrashAlt aria-hidden />} {t('deleteConfirm')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {previewNeedsSignIn && <p className="mt-2 text-xs text-gray-600 dark:text-gray-400" data-testid="preview-sign-in-hint">{t('previewSignIn')}</p>}
        {problem !== null && (
          <div className="mt-3">
            <AttachProblem error={problem} />
          </div>
        )}
      </Card>

      {preview && <ImagePreviewDialog projectId={projectId} file={preview} onClose={() => setPreview(null)} />}

      {dialog && (
        <AttachFileDialog
          projectId={projectId}
          resourceId={resourceId}
          initialTab={dialog.tab}
          initialFiles={dialog.files}
          attachedFileIds={attachedFileIds}
          onClose={() => setDialog(null)}
          onChanged={changed}
        />
      )}
    </div>
  );
}
