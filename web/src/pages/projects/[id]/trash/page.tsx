'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from '@/lib/navigation';
import { useLocale, useTranslations } from 'use-intl';
import { FaSpinner, FaTrashRestore, FaUndo } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { formatTimestamp } from '@/lib/dates/timestamp';
import { resourceHref } from '@/lib/store/links';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { useUserNames } from '@/lib/users/useUserNames';
import RecordKindBadge from './RecordKindBadge';

type Deleted = {
  id: string;
  uri: string;
  kind: string;
  types: string[];
  displayLabel: string;
  version: number;
  deletedAt: string;
  deletedBy: string | null;
  uriTaken: boolean;
};

export default function TrashPage() {
  const { id: projectId } = useParams<{ id: string }>();
  const t = useTranslations('Trash');
  const locale = useLocale();
  const [items, setItems] = useState<Deleted[] | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restored, setRestored] = useState<Array<{ id: string; kind: string; types: string[]; label: string }>>([]);

  const { advanced } = useAdvancedMode();
  const userName = useUserNames(items?.map((r) => r.deletedBy) ?? [], projectId);
  /** The name; the raw id only in 詳しい表示; otherwise just the time is shown. */
  const who = (id: string | null) => userName(id) ?? (advanced ? id : null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/trash?limit=200`, { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || t('loadFailed'));
      setItems(body.data);
      setCount(body.count);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('loadFailed'));
    }
  }, [projectId, t]);

  useEffect(() => {
    load();
  }, [load]);

  const restore = async (r: Deleted) => {
    setBusy(r.id);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/resources/${r.id}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: r.version }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(res.status === 409 ? t('restoreConflict') : body.error || t('restoreFailed'));
      setRestored((xs) => [{ id: r.id, kind: r.kind, types: r.types, label: r.displayLabel }, ...xs]);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('restoreFailed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100 flex items-center gap-2">
        <FaTrashRestore className="text-blue-700 dark:text-blue-300" aria-hidden /> {t('title')}
      </h1>
      <p className="mt-2 text-gray-700 dark:text-gray-300">{t('intro')}</p>

      {restored.length > 0 && (
        <div role="status" className="mt-4 rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/20 p-4 text-green-900 dark:text-green-100 space-y-1">
          {restored.map((r) => (
            <p key={r.id}>
              {t('restored', { name: r.label })}{' '}
              <Link href={resourceHref(projectId, r)} className="underline font-medium">
                {t('open')}
              </Link>
            </p>
          ))}
        </div>
      )}
      {error && (
        <div role="alert" className="mt-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-4 text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {items === null && !error && (
        <p className="mt-8 flex items-center gap-2 text-gray-700 dark:text-gray-300">
          <FaSpinner className="animate-spin" aria-hidden /> {t('loading')}
        </p>
      )}

      {items && (
        <section className="mt-6 bg-white dark:bg-gray-800 rounded-lg shadow">
          {items.length === 0 ? (
            <p className="p-6 text-gray-700 dark:text-gray-300">{t('empty')}</p>
          ) : (
            <>
              <p className="px-4 sm:px-6 pt-4 text-sm text-gray-600 dark:text-gray-400">{t('count', { count })}</p>
              <ul className="divide-y divide-gray-200 dark:divide-gray-700">
                {items.map((r) => (
                  <li key={r.id} className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <RecordKindBadge kind={r.kind} types={r.types} />
                        <span className="font-medium text-gray-900 dark:text-gray-100 break-words">{r.displayLabel}</span>
                      </div>
                      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                        {who(r.deletedBy)
                          ? t('deletedBy', { time: formatTimestamp(r.deletedAt, locale), user: who(r.deletedBy)! })
                          : t('deletedAt', { time: formatTimestamp(r.deletedAt, locale) })}
                      </p>
                      {r.uriTaken && <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{t('uriTaken')}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => restore(r)}
                      disabled={busy !== null || r.uriTaken}
                      className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed shrink-0"
                    >
                      {busy === r.id ? <FaSpinner className="animate-spin" aria-hidden /> : <FaUndo aria-hidden />}
                      {t('restore')}
                      <span className="sr-only">: {r.displayLabel}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}
