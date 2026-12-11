'use client';

/**
 * The page of an attached file (a schema:MediaObject record), reached from the
 * attachments section, search and the dashboard. Shown instead of the generic
 * record page: name, kind, size, 「RDM で開く」, where it is attached, and the
 * same 外す / RDM からも削除 actions as the attachments section. Internal
 * properties (identifier, isPartOf, contentUrl …) only in 詳しい表示.
 */
import { useState, type ReactNode } from 'react';
import { useSession } from '@/lib/session-client';
import { useLocale, useTranslations } from 'use-intl';
import { FaExternalLinkAlt, FaLink, FaPaperclip, FaSpinner, FaTrashAlt, FaUnlink } from 'react-icons/fa';
import { Link, useRouter } from '@/i18n/routing';
import { ASSOCIATED_MEDIA, attachmentFromResource, formatBytes } from '@/lib/attachments/model';
import { formatTimestamp } from '@/lib/dates/timestamp';
import type { Props } from '@/lib/rdf/terms';
import { resourceHref } from '@/lib/store/links';
import type { ResourceDetail as Detail } from '@/lib/store/queries';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { typeLabel } from '../lib/labels';
import { Card, buttonClass } from '../ui';
import { deleteRdmFile, updateMediaLinks } from './api';
import AttachProblem from './AttachProblem';
import { fileKindKey } from './FileIcon';
import { FileThumb, ImagePreviewDialog, usePreviewState } from './FilePreview';

/** Props of the detail response as stored terms (enough for attachmentFromResource). */
function propsOf(detail: Detail): Props {
  const props: Props = {};
  for (const p of detail.properties) {
    const term = p.isUri ? { type: 'uri' as const, value: p.value } : { type: 'literal' as const, value: p.value, ...(p.datatype ? { datatype: p.datatype } : {}) };
    (props[p.predicate] ??= []).push(term);
  }
  return props;
}

export default function AttachedFileDetail({
  projectId,
  detail,
  actions,
  details,
  onChanged,
}: {
  projectId: string;
  detail: Detail;
  /** 「その他の操作」 menu (history, copy identifier). */
  actions: ReactNode;
  /** Raw property table, shown only in 詳しい表示. */
  details: ReactNode;
  onChanged: () => void;
}) {
  const t = useTranslations('DetailFile');
  const ta = useTranslations('DetailAttach');
  const tc = useTranslations('DetailCommon');
  const locale = useLocale();
  const router = useRouter();
  const { advanced } = useAdvancedMode();
  const { status } = useSession();
  const signedIn = status === 'authenticated';
  const file = attachmentFromResource({ id: detail.resourceId, uri: detail.uri, label: detail.rawLabel, props: propsOf(detail) });
  const attachedTo = detail.incomingRelations.filter((r) => r.predicate === ASSOCIATED_MEDIA);

  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ understood: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [deleted, setDeleted] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewState = usePreviewState(file);

  const detach = async (recordId: string) => {
    setBusy(true);
    setProblem(null);
    try {
      await updateMediaLinks(projectId, recordId, { remove: [file.uri] });
      setConfirming(null);
      onChanged();
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(false);
    }
  };

  const deleteFile = async () => {
    if (!file.fileId) return;
    setBusy(true);
    setProblem(null);
    try {
      await deleteRdmFile(projectId, file.fileId);
      setDeleting(null);
      setDeleted(true);
    } catch (err) {
      setProblem(err);
    } finally {
      setBusy(false);
    }
  };

  if (deleted) {
    return (
      <Card>
        <p role="status" className="text-gray-800 dark:text-gray-100">
          {t('deleted', { name: file.name })}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {attachedTo.map((r) => (
            <Link key={r.resourceId} href={resourceHref(projectId, { id: r.resourceId, kind: r.kind, types: r.types })} className={buttonClass.secondary}>
              {t('backToRecord', { name: r.label })}
            </Link>
          ))}
          <button type="button" className={buttonClass.secondary} onClick={() => router.push(`/projects/${projectId}`)}>
            {t('backToProject')}
          </button>
        </div>
      </Card>
    );
  }

  const facts: Array<[string, string]> = [
    [t('kind'), ta(fileKindKey(file.encodingFormat, file.name))],
    ...(file.contentSize !== null ? [[t('size'), formatBytes(file.contentSize)] as [string, string]] : []),
    ...(file.dateModified ? [[t('modifiedInRdm'), formatTimestamp(file.dateModified, locale)] as [string, string]] : []),
    [t('addedToHistAct'), formatTimestamp(detail.createdAt, locale)],
  ];

  return (
    <div className="space-y-6" data-testid="file-detail">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 basis-72 items-start gap-4">
            <div className="shrink-0">
              <FileThumb projectId={projectId} file={file} size="lg" iconClassName="text-5xl mt-1" onOpen={() => setPreviewOpen(true)} />
              {previewState === 'signIn' && (
                <p className="mt-1 max-w-40 text-xs text-gray-600 dark:text-gray-400" data-testid="preview-sign-in-hint">
                  {ta('previewSignIn')}
                </p>
              )}
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300">
                <FaPaperclip aria-hidden /> {typeLabel(detail.types[0], locale)}
              </span>
              <h1 className="mt-2 text-2xl font-bold text-gray-800 dark:text-gray-100 break-all">{file.name}</h1>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                {facts.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-gray-600 dark:text-gray-400">{k}</dt>
                    <dd className="text-gray-800 dark:text-gray-100">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-gray-600 dark:text-gray-400">{t('explain')}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {file.contentUrl && (
              <a href={file.contentUrl} target="_blank" rel="noopener noreferrer" className={buttonClass.primary}>
                <FaExternalLinkAlt aria-hidden /> {ta('openInRdm')}
              </a>
            )}
            {actions}
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{t('attachedTo')}</h2>
        {attachedTo.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">{t('notAttached')}</p>
        ) : (
          <ul className="mt-2 divide-y divide-gray-200 dark:divide-gray-700">
            {attachedTo.map((r) => (
              <li key={r.resourceId} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Link href={resourceHref(projectId, { id: r.resourceId, kind: r.kind, types: r.types })} className="flex min-h-11 min-w-0 items-center gap-2 hover:underline">
                    <FaLink className="text-gray-400 shrink-0" aria-hidden />
                    <span className="min-w-0">
                      <span className="block font-medium text-blue-700 dark:text-blue-300 break-words">{r.label}</span>
                      {r.type && <span className="block text-xs text-gray-600 dark:text-gray-400">{typeLabel(r.type, locale, r.typeLabel)}</span>}
                    </span>
                  </Link>
                  {signedIn && confirming !== r.resourceId && (
                    <button
                      type="button"
                      className={buttonClass.compact}
                      onClick={() => {
                        setConfirming(r.resourceId);
                        setProblem(null);
                      }}
                    >
                      <FaUnlink aria-hidden /> {ta('detach')}
                    </button>
                  )}
                </div>
                {confirming === r.resourceId && (
                  <div className="mt-2 p-3 border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 rounded-lg space-y-2">
                    <p className="text-sm text-amber-900 dark:text-amber-100">
                      {t('detachQuestion', { name: file.name, record: r.label })}
                      <br />
                      {ta('detachExplain')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={buttonClass.secondary} onClick={() => detach(r.resourceId)} disabled={busy}>
                        {busy ? <FaSpinner className="animate-spin" aria-hidden /> : <FaUnlink aria-hidden />} {ta('detach')}
                      </button>
                      <button type="button" className={buttonClass.secondary} onClick={() => setConfirming(null)} disabled={busy}>
                        {tc('cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {signedIn && file.fileId && (
          <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
            {deleting === null ? (
              <button type="button" className={buttonClass.secondary} onClick={() => setDeleting({ understood: false })}>
                <FaTrashAlt aria-hidden /> {ta('deleteFromRdm')}…
              </button>
            ) : (
              <div className="p-3 border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-900/20 rounded-lg space-y-2">
                <p className="text-sm text-red-900 dark:text-red-100">
                  {ta('deleteQuestion', { name: file.name })}
                  <br />
                  {ta('deleteExplain')}
                </p>
                <label htmlFor="file-delete-understood" className="flex items-center gap-2 text-sm text-red-900 dark:text-red-100 min-h-11">
                  <input
                    id="file-delete-understood"
                    type="checkbox"
                    className="h-5 w-5"
                    checked={deleting.understood}
                    onChange={(e) => setDeleting({ understood: e.target.checked })}
                  />
                  {ta('deleteUnderstood')}
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={buttonClass.danger} onClick={deleteFile} disabled={busy || !deleting.understood}>
                    {busy ? <FaSpinner className="animate-spin" aria-hidden /> : <FaTrashAlt aria-hidden />} {ta('deleteConfirm')}
                  </button>
                  <button type="button" className={buttonClass.secondary} onClick={() => setDeleting(null)} disabled={busy}>
                    {tc('cancel')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {problem !== null && (
          <div className="mt-3">
            <AttachProblem error={problem} />
          </div>
        )}
      </Card>

      {previewOpen && file.fileId && <ImagePreviewDialog projectId={projectId} file={{ ...file, fileId: file.fileId }} onClose={() => setPreviewOpen(false)} />}

      {advanced && (
        <Card>
          <h2 className="mb-3 text-lg font-semibold text-gray-800 dark:text-gray-100">{t('internal')}</h2>
          {details}
        </Card>
      )}
    </div>
  );
}
