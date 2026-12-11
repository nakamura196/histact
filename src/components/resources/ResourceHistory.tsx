'use client';

import { useCanWrite } from '@/components/layout/ProjectAccess';
import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { FaEye, FaEyeSlash, FaHistory, FaSpinner, FaUndo } from 'react-icons/fa';
import { ASSOCIATED_MEDIA, associatedMediaUris } from '@/lib/attachments/model';
import { RDF_TYPE } from '@/lib/rdf/terms';
import { resourceHref } from '@/lib/store/links';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { useUserNames, userLabel } from '@/lib/users/useUserNames';
import { PropertyRows, TermView } from './ResourceValues';
import { ApiError, fetchProfile, invalidateProjectResources, resourcesApi, useProjectResources, type ResourceIndex } from './lib/api';
import { RDFS_LABEL } from './lib/fields';
import { buildHistory, diffSnapshots, type HistoryEntry } from './lib/history';
import { SYSTEM_PREDICATES, fieldLabel, formatDateTime, isEditableKind, resourceLabel } from './lib/labels';
import type { ApiResource, ApiRevision } from './lib/types';
import { BackLink, Card, ErrorBox, Loading, NoticeBox, Page, buttonClass } from './ui';

type Origin = { createdAt?: string | null; createdBy?: string | null };
type Data = { current: ApiResource | null; revisions: ApiRevision[]; origin: Origin | null; fieldNames: Map<string, string> };

/** Profile field names (sh:name) of the record's class, so the history uses the same words as the form. */
async function loadFieldNames(projectId: string, types: string[]): Promise<Map<string, string>> {
  const profile = types[0] ? await fetchProfile(projectId, types[0]) : null;
  const names = new Map<string, string>();
  for (const shape of profile?.properties ?? []) if (shape.name) names.set(shape.path, shape.name);
  return names;
}

export default function ResourceHistory({ projectId, resourceId }: { projectId: string; resourceId: string }) {
  const canWrite = useCanWrite();
  const t = useTranslations('DetailHistory');
  const tc = useTranslations('DetailCommon');
  const locale = useLocale();
  const { advanced } = useAdvancedMode();
  const index = useProjectResources(projectId);
  const [data, setData] = useState<Data | null>(null);
  /** A server message, or a DetailCommon key when there is none. */
  const [error, setError] = useState<{ message?: string; key?: 'notFound' | 'loadFailed' } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  /** Version whose restore confirmation is open; 'undelete' = restore the deleted resource as it was. */
  const [restoring, setRestoring] = useState<number | 'undelete' | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [current, revs] = await Promise.all([
          resourcesApi
            .get(projectId, resourceId)
            .then((r) => r.resource)
            .catch((err) => {
              if (err instanceof ApiError && err.status === 404) return null;
              throw err;
            }),
          resourcesApi.revisions(projectId, resourceId),
        ]);
        if (!alive) return;
        const revisions = revs.data;
        if (!current && revisions.length === 0) {
          setError({ key: 'notFound' });
          return;
        }
        // Forward-compatible: use the record's creation if the revisions API reports it.
        const origin = (revs as { resource?: Origin }).resource ?? null;
        const types = current?.types ?? revisions[revisions.length - 1]?.types ?? [];
        const fieldNames = await loadFieldNames(projectId, types);
        if (alive) setData({ current, revisions, origin, fieldNames });
      } catch (err) {
        if (alive) setError(err instanceof Error && err.message ? { message: err.message } : { key: 'loadFailed' });
      }
    })();
    return () => {
      alive = false;
    };
  }, [projectId, resourceId, reloadKey]);

  const history = useMemo(() => (data ? buildHistory(data.current, data.revisions, data.origin) : null), [data]);
  const entries = useMemo(() => history?.entries ?? [], [history]);
  const current = data?.current ?? null;
  const userIds = useMemo(() => [...entries.map((e) => e.madeBy), history?.deleted?.by], [entries, history]);
  const userName = useUserNames(userIds, projectId);
  const who = (id: string | null | undefined) => userLabel(id, userName(id), advanced, tc('unknownUser'));
  const label = (predicate: string) => (predicate === RDF_TYPE ? t('kind') : fieldLabel(predicate, locale, data?.fieldNames.get(predicate)));

  const back =
    current && isEditableKind(current.kind) ? (
      <BackLink href={resourceHref(projectId, current)}>{t('backToRecord')}</BackLink>
    ) : (
      <BackLink href={`/projects/${projectId}`}>{t('backToProject')}</BackLink>
    );

  const doRestore = async (toVersion?: number) => {
    setBusy(true);
    setRestoreError(null);
    try {
      const expected = current ? current.version : history?.deleted?.version;
      // Attached files are not part of the text: a roll-back keeps the files attached now.
      await resourcesApi.restore(projectId, resourceId, { toVersion, version: expected, keep: [ASSOCIATED_MEDIA] });
      invalidateProjectResources(projectId);
      setRestoring(null);
      setData(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.body.currentVersion !== undefined) {
        setRestoreError(tc('conflictReload'));
      } else {
        setRestoreError(err instanceof Error ? `${t('restoreFailed')}: ${err.message}` : t('restoreFailed'));
      }
    } finally {
      setBusy(false);
    }
  };

  const openRestore = (target: number | 'undelete') => {
    setRestoreError(null);
    setRestoring(target);
  };

  /** What rolling back to `entry` changes, compared with the current (or deleted) content. */
  const restoreMessage = (entry: HistoryEntry): string => {
    const base = current
      ? { version: current.version, types: current.types, props: current.props }
      : entries.find((e) => e.snapshot.version === (history?.deleted?.version ?? 0) - 1)?.snapshot;
    const changed = base
      ? diffSnapshots(base, entry.snapshot)
          .filter((d) => d.predicate !== ASSOCIATED_MEDIA)
          .map((d) => label(d.predicate))
      : [];
    const n = entry.snapshot.version;
    const head = current ? t('restoreHead', { n }) : t('restoreHeadDeleted', { n });
    const tail = t('restoreTail');
    const files = base ? associatedMediaUris(base.props).length : 0;
    const filesNote = files > 0 ? t('restoreKeepsFiles', { count: files }) : '';
    if (base && changed.length === 0) return `${head}${current ? t('restoreSame') : t('restoreSameDeleted')}${tail}${filesNote}`;
    return `${head}${tail}${changed.length ? t('restoreChanged', { fields: changed.join(locale === 'en' ? ', ' : '、') }) : ''}${filesNote}`;
  };

  if (error) {
    return (
      <Page back={back}>
        <ErrorBox message={error.message ?? tc(error.key ?? 'loadFailed')} />
      </Page>
    );
  }
  if (!data) {
    return (
      <Page back={back}>
        <Loading text={t('loading')} />
      </Page>
    );
  }

  const title = current
    ? resourceLabel(current)
    : resourceLabel({ label: entries[0]?.snapshot.props[RDFS_LABEL]?.[0]?.value ?? null, uri: resourceId, props: entries[0]?.snapshot.props ?? {} });
  const deletedBy = who(history?.deleted?.by);

  return (
    <Page back={back}>
      <Card>
        <div className="mb-6">
          <div className="flex items-center gap-3 mb-2">
            <FaHistory className="text-blue-600 dark:text-blue-400 text-2xl" aria-hidden />
            <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">{t('title')}</h1>
          </div>
          <p className="text-gray-700 dark:text-gray-300 break-words">{title}</p>
        </div>

        {!current && history?.deleted && (
          <div className="mb-6">
            <NoticeBox tone="warn">
              <p>
                {t('deletedNotice', {
                  date: formatDateTime(history.deleted.at, locale),
                  by: deletedBy ? t('deletedBy', { name: deletedBy }) : '',
                })}
              </p>
              <p className="mt-1">{t('deletedHelp')}</p>
              {!canWrite ? null : restoring === 'undelete' ? (
                <RestoreConfirm message={t('undeleteMessage')} busy={busy} error={restoreError} onConfirm={() => doRestore()} onCancel={() => setRestoring(null)} />
              ) : (
                <button type="button" className={`${buttonClass.primary} mt-3`} onClick={() => openRestore('undelete')}>
                  <FaUndo aria-hidden /> {t('undelete')}
                </button>
              )}
            </NoticeBox>
          </div>
        )}

        <ol className="space-y-4">
          {entries.map((entry) => {
            const v = entry.snapshot.version;
            const by = who(entry.madeBy);
            const isDeletedMark = entry.action === 'deleted' || entry.action === 'restored';
            return (
              <li key={v} className="border border-gray-200 dark:border-gray-700 rounded-lg p-4" data-testid="history-entry">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm text-gray-700 dark:text-gray-300 min-w-0">
                    <span className="font-semibold">{tc('version', { n: v })}</span>
                    {entry.current && (
                      <span className="ml-2 px-2 py-0.5 text-xs rounded bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300">{t('current')}</span>
                    )}
                    <span
                      className={`ml-2 ${isDeletedMark ? 'font-medium text-gray-800 dark:text-gray-100' : 'text-gray-600 dark:text-gray-400'}`}
                    >
                      {t(entry.action)}
                    </span>
                    <span className="block sm:inline sm:ml-2 text-gray-600 dark:text-gray-400">
                      {entry.madeAt ? formatDateTime(entry.madeAt, locale) : t('whenUnknown')}
                      {by && ` ・ ${t('byName', { name: by })}`}
                      {advanced && entry.madeAt && <span className="ml-2 font-mono text-xs text-gray-400">{entry.madeAt}</span>}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={buttonClass.compact}
                      aria-expanded={open === v}
                      onClick={() => setOpen(open === v ? null : v)}
                    >
                      {open === v ? <FaEyeSlash aria-hidden /> : <FaEye aria-hidden />} {open === v ? t('hideVersion') : t('showVersion')}
                    </button>
                    {canWrite && !entry.current && entry.action !== 'deleted' && (
                      <button type="button" className={buttonClass.compact} onClick={() => openRestore(v)}>
                        <FaUndo aria-hidden /> {current ? t('rollback') : t('rollbackDeleted')}
                      </button>
                    )}
                  </div>
                </div>

                {entry.diff && entry.diff.length > 0 && <DiffList projectId={projectId} entry={entry} index={index} label={label} />}
                {entry.diff && entry.diff.length === 0 && !isDeletedMark && (
                  <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">{t('noFieldChange')}</p>
                )}

                {restoring === v && (
                  <RestoreConfirm
                    message={restoreMessage(entry)}
                    busy={busy}
                    error={restoreError}
                    onConfirm={() => doRestore(v)}
                    onCancel={() => setRestoring(null)}
                  />
                )}

                {open === v && (
                  <div className="mt-3 border-t border-gray-200 dark:border-gray-700 pt-2">
                    <PropertyRows
                      projectId={projectId}
                      index={index}
                      rows={[
                        { key: RDF_TYPE, label: t('kind'), path: RDF_TYPE, terms: entry.snapshot.types.map((value) => ({ type: 'uri' as const, value })) },
                        ...Object.entries(entry.snapshot.props)
                          .filter(([p]) => !SYSTEM_PREDICATES.has(p))
                          .map(([p, terms]) => ({ key: p, label: label(p), path: p, terms })),
                      ]}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </Card>
    </Page>
  );
}

function DiffList({ projectId, entry, index, label }: { projectId: string; entry: HistoryEntry; index: ResourceIndex; label: (predicate: string) => string }) {
  const { advanced } = useAdvancedMode();
  return (
    <ul className="mt-3 space-y-2 text-sm">
      {(entry.diff ?? []).map((d) => (
        <li key={d.predicate}>
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{label(d.predicate)}</span>
          {advanced && <code className="ml-2 text-xs text-gray-500 dark:text-gray-400">{d.predicate}</code>}
          <div className="ml-4 space-y-0.5">
            {d.removed.map((term, i) => (
              <div key={`r${i}`} className="text-red-700 dark:text-red-300 break-words">
                − <TermView projectId={projectId} term={term} index={index} predicate={d.predicate} />
              </div>
            ))}
            {d.added.map((term, i) => (
              <div key={`a${i}`} className="text-green-700 dark:text-green-300 break-words">
                + <TermView projectId={projectId} term={term} index={index} predicate={d.predicate} />
              </div>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

function RestoreConfirm({
  message,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  message: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('DetailHistory');
  const tc = useTranslations('DetailCommon');
  return (
    <div className="mt-3 p-3 border border-yellow-200 dark:border-yellow-800 bg-yellow-50 dark:bg-yellow-900/20 rounded space-y-2 text-sm text-yellow-900 dark:text-yellow-100">
      <p>{message}</p>
      {error && <p className="text-red-700 dark:text-red-300 whitespace-pre-wrap">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.primary} onClick={onConfirm} disabled={busy}>
          {busy ? <FaSpinner className="animate-spin" aria-hidden /> : <FaUndo aria-hidden />} {t('restoreConfirm')}
        </button>
        <button type="button" className={buttonClass.secondary} onClick={onCancel} disabled={busy}>
          {tc('cancel')}
        </button>
      </div>
    </div>
  );
}
