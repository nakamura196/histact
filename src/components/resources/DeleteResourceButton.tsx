'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { FaSpinner, FaTimes, FaTrash, FaUndo } from 'react-icons/fa';
import { Link, useRouter } from '@/i18n/routing';
import { resourceHref } from '@/lib/store/links';
import { ApiError, invalidateProjectResources, resourcesApi } from './lib/api';
import { KIND_INFO, resourceLabel } from './lib/labels';
import type { ApiResource, EditableKind } from './lib/types';
import { buttonClass } from './ui';

// ---------------------------------------------------------------------------
// "Deleted — undo" notice, handed from the page that deleted to the list page
// ---------------------------------------------------------------------------

export type DeletedNotice = { projectId: string; resourceId: string; label: string; kind: EditableKind; version: number; at: number };

let pendingNotice: DeletedNotice | null = null;
const NOTICE_MAX_AGE_MS = 30_000;

/** The notice left by a delete in this tab (for the list of `projectId`), without consuming it. */
export function peekDeletedNotice(projectId: string, kind: EditableKind): DeletedNotice | null {
  const n = pendingNotice;
  return n && n.projectId === projectId && n.kind === kind && Date.now() - n.at < NOTICE_MAX_AGE_MS ? n : null;
}

export function clearDeletedNotice(notice: DeletedNotice | null) {
  if (notice && pendingNotice === notice) pendingNotice = null;
}

const TOAST_MS = 10_000;

/**
 * Bottom toast after a delete: 「「〜」を削除しました。［元に戻す］」 for about 10 seconds
 * (paused while hovered or focused), with a link to 削除した記録.
 */
export function DeletedToast({ notice, onDismiss, onRestored }: { notice: DeletedNotice; onDismiss: () => void; onRestored?: () => void }) {
  const t = useTranslations('DetailDelete');
  const [state, setState] = useState<'deleted' | 'undoing' | 'restored' | 'failed'>('deleted');
  const [paused, setPaused] = useState(false);
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (paused || state === 'undoing') return;
    const timer = window.setTimeout(() => onDismissRef.current(), state === 'failed' ? TOAST_MS * 2 : TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [paused, state]);

  const undo = async () => {
    setState('undoing');
    try {
      // A delete adds one version; pass it so a later change by someone else is not overwritten.
      await resourcesApi.restore(notice.projectId, notice.resourceId, { version: notice.version + 1 });
      invalidateProjectResources(notice.projectId);
      setState('restored');
      onRestored?.();
    } catch {
      setState('failed');
    }
  };

  const trashHref = `/projects/${notice.projectId}/trash`;
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-50 flex justify-center px-3 pb-4 pointer-events-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        role="status"
        aria-live="polite"
        data-testid="deleted-toast"
        className="pointer-events-auto w-full max-w-xl flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 shadow-2xl px-4 py-3"
      >
        <p className="flex-1 basis-60 min-w-0 text-sm break-words">
          {state === 'restored' ? t('restored', { label: notice.label }) : state === 'failed' ? t('undoFailed') : t('toastDeleted', { label: notice.label })}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {(state === 'deleted' || state === 'undoing') && (
            <button
              type="button"
              onClick={undo}
              disabled={state === 'undoing'}
              className="inline-flex items-center gap-2 min-h-11 px-4 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-white font-semibold hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-70"
            >
              {state === 'undoing' ? <FaSpinner className="animate-spin" aria-hidden /> : <FaUndo aria-hidden />}
              {state === 'undoing' ? t('undoing') : t('undo')}
            </button>
          )}
          {state === 'restored' ? (
            <Link
              href={resourceHref(notice.projectId, { id: notice.resourceId, kind: notice.kind })}
              className="inline-flex items-center min-h-11 px-2 underline underline-offset-2"
            >
              {t('openRecord')}
            </Link>
          ) : (
            <Link href={trashHref} className="inline-flex items-center min-h-11 px-2 underline underline-offset-2">
              {t('viewTrash')}
            </Link>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('dismiss')}
            className="inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg hover:bg-white/10 dark:hover:bg-black/10"
          >
            <FaTimes aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Shows the toast on the list page when this tab just deleted a record of `kind` in `projectId`. */
export function DeletedToastHost({ projectId, kind, onRestored }: { projectId: string; kind: EditableKind; onRestored?: () => void }) {
  const [notice, setNotice] = useState<DeletedNotice | null>(() => peekDeletedNotice(projectId, kind));
  useEffect(() => {
    clearDeletedNotice(notice);
  }, [notice]);
  if (!notice) return null;
  return <DeletedToast key={notice.at} notice={notice} onDismiss={() => setNotice(null)} onRestored={onRestored} />;
}

// ---------------------------------------------------------------------------
// Delete with confirmation
// ---------------------------------------------------------------------------

/**
 * Soft delete with an inline confirmation. Past versions stay in the history.
 * After deleting, goes to the list, which shows a toast with 元に戻す.
 *
 * Uncontrolled (no `open`): shows a neutral 削除 button that opens the confirmation.
 * Controlled (`open` given, e.g. from an 「その他の操作」 menu): renders only the confirmation.
 * Red is used only inside the confirmation.
 */
export default function DeleteResourceButton({
  projectId,
  resource,
  kind,
  open,
  onCancel,
}: {
  projectId: string;
  resource: Pick<ApiResource, 'id' | 'version' | 'uri' | 'label' | 'props'>;
  kind: EditableKind;
  open?: boolean;
  onCancel?: () => void;
}) {
  const t = useTranslations('DetailDelete');
  const tc = useTranslations('DetailCommon');
  const router = useRouter();
  const [confirmingState, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controlled = open !== undefined;
  const confirming = controlled ? open : confirmingState;
  const confirmRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (confirming) confirmRef.current?.querySelector<HTMLButtonElement>('button[data-cancel]')?.focus();
  }, [confirming]);

  const cancel = () => {
    setError(null);
    if (controlled) onCancel?.();
    else setConfirming(false);
  };

  const doDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      await resourcesApi.remove(projectId, resource.id, resource.version);
      invalidateProjectResources(projectId);
      pendingNotice = { projectId, resourceId: resource.id, label: resourceLabel(resource), kind, version: resource.version, at: Date.now() };
      router.push(`/projects/${projectId}/${KIND_INFO[kind].segment}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError(t('conflict', { n: err.body.currentVersion ?? '?' }));
      } else {
        setError(err instanceof Error ? `${t('failed')}: ${err.message}` : t('failed'));
      }
      setBusy(false);
    }
  };

  if (!confirming) {
    if (controlled) return null;
    return (
      <button type="button" className={buttonClass.secondary} onClick={() => setConfirming(true)}>
        <FaTrash aria-hidden /> {t('button')}
      </button>
    );
  }

  return (
    <div
      ref={confirmRef}
      role="alertdialog"
      aria-label={t('question', { label: resourceLabel(resource) })}
      className="w-full md:w-auto p-4 border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 rounded-lg space-y-3"
    >
      <p className="text-sm text-red-800 dark:text-red-200 break-words">
        {t('question', { label: resourceLabel(resource) })}
        <br />
        {t('explain')}
      </p>
      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.danger} onClick={doDelete} disabled={busy}>
          {busy ? <FaSpinner className="animate-spin" aria-hidden /> : <FaTrash aria-hidden />} {t('confirm')}
        </button>
        <button type="button" data-cancel className={buttonClass.secondary} onClick={cancel} disabled={busy}>
          {tc('cancel')}
        </button>
      </div>
    </div>
  );
}
