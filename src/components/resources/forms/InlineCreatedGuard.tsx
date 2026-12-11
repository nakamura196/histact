'use client';

/**
 * Records registered on the spot (「＋新しく登録」) while filling in a form are saved
 * at once. When the form is then cancelled, ask whether to take them back too
 * (N-12): 一緒に取り消す (moved to 削除した記録, restorable) / 残す / 入力に戻る.
 *
 *   const inline = useInlineCreated(projectId);
 *   onCreated={(r) => { add(r); inline.track(r); }}
 *   <Link href={x} onClick={(e) => inline.leave(e, x, confirmLeave)}>
 *   {inline.dialog}
 */
import { useCallback, useId, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { FaSpinner, FaTrashAlt } from 'react-icons/fa';
import { useRouter } from '@/i18n/routing';
import { classLabel } from '@/lib/ui/glossary';
import { invalidateProjectResources, resourcesApi } from '../lib/api';
import { resourceLabel } from '../lib/labels';
import type { ApiResource } from '../lib/types';
import { buttonClass } from '../ui';
import { useFormLocale } from './hooks';

export function useInlineCreated(projectId: string) {
  const [created, setCreated] = useState<ApiResource[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const router = useRouter();

  const track = useCallback((r: ApiResource) => setCreated((prev) => (prev.some((x) => x.id === r.id) ? prev : [...prev, r])), []);

  /** Link onClick: ask about the records registered here before leaving to `href`; otherwise the usual unsaved-changes check. */
  const leave = useCallback(
    (e: { preventDefault: () => void }, href: string, confirmLeave: (e?: { preventDefault: () => void }) => boolean) => {
      if (created.length) {
        e.preventDefault();
        setPending(href);
        return;
      }
      confirmLeave(e);
    },
    [created.length]
  );

  const dialog: ReactNode =
    pending !== null ? (
      <InlineCreatedDialog
        projectId={projectId}
        created={created}
        onStay={() => setPending(null)}
        onLeave={() => {
          const href = pending;
          setCreated([]);
          setPending(null);
          router.push(href);
        }}
      />
    ) : null;

  return { track, leave, dialog, created };
}

function InlineCreatedDialog({
  projectId,
  created,
  onStay,
  onLeave,
}: {
  projectId: string;
  created: ApiResource[];
  onStay: () => void;
  onLeave: () => void;
}) {
  const t = useTranslations('FormsInlineCreated');
  const locale = useFormLocale();
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = created.map((r) => `「${resourceLabel(r)}」`).join(locale === 'en' ? ', ' : '、');

  const discard = async () => {
    setBusy(true);
    setError(null);
    try {
      for (const r of created) {
        // Re-read: the record may have been edited in another tab since it was registered.
        const { resource } = await resourcesApi.get(projectId, r.id).catch(() => ({ resource: r }));
        await resourcesApi.remove(projectId, r.id, resource.version);
      }
      invalidateProjectResources(projectId);
      onLeave();
    } catch (err) {
      setError(t('failed', { message: err instanceof Error ? err.message : String(err) }));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 px-4 py-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-lg rounded-lg bg-white dark:bg-gray-800 shadow-xl p-5">
        <h2 id={titleId} className="text-lg font-semibold text-gray-900 dark:text-gray-100">
          {t('question', { names, count: created.length })}
        </h2>
        <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">{t('explain')}</p>
        <ul className="mt-2 list-disc pl-5 text-sm text-gray-800 dark:text-gray-200">
          {created.map((r) => (
            <li key={r.id}>
              {resourceLabel(r)}
              {r.types[0] && <span className="ml-2 text-xs text-gray-600 dark:text-gray-400">{classLabel(r.types[0], locale)}</span>}
            </li>
          ))}
        </ul>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className={buttonClass.secondary} onClick={onStay} disabled={busy} autoFocus>
            {t('stay')}
          </button>
          <button type="button" className={buttonClass.secondary} onClick={onLeave} disabled={busy}>
            {t('keep')}
          </button>
          <button type="button" className={buttonClass.danger} onClick={discard} disabled={busy}>
            {busy ? <FaSpinner className="animate-spin" aria-hidden /> : <FaTrashAlt aria-hidden />} {t('discard')}
          </button>
        </div>
      </div>
    </div>
  );
}
