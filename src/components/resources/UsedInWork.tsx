'use client';

import { useCanWrite } from '@/components/layout/ProjectAccess';
/**
 * 「この記録を使った作業」 on a source's page (U-05): the work records that list it
 * under 使った史料 (prov:used), 「この記録を使った作業を記録する」 (new work
 * record with 使った史料 filled in) and 「既存の作業に追加」 (adds prov:used to a
 * chosen work record, keeping its other values).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { FaLink, FaPlus, FaSearch, FaSpinner } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { compareDates, formatDateWithText, writtenDateText } from '@/lib/dates';
import { NS } from '@/lib/rdf/terms';
import { resourceHref } from '@/lib/store/links';
import type { IncomingRelation } from '@/lib/store/queries';
import { ReloginPrompt, authProblemOfError, type AuthProblem } from '@/components/layout/ReloginPrompt';
import { ApiError, invalidateProjectResources, resourcesApi } from './lib/api';
import { resourceLabel, typeLabel } from './lib/labels';
import type { ApiResource } from './lib/types';
import { Card, buttonClass, inputClass } from './ui';

export const PROV_USED = `${NS.prov}used`;

/** Add `iri` to a work record's 使った史料, keeping the other values. Retries once if someone saved in between. */
export async function addUsedSource(projectId: string, activityId: string, iri: string): Promise<ApiResource> {
  for (let attempt = 0; ; attempt++) {
    const { resource } = await resourcesApi.get(projectId, activityId);
    const current = resource.props[PROV_USED] ?? [];
    if (current.some((t) => t.value === iri)) return resource;
    const values = [
      ...current.map((t) =>
        t.type === 'literal'
          ? { value: t.value, type: 'literal' as const, ...(t.datatype ? { datatype: t.datatype } : {}), ...(t['xml:lang'] ? { lang: t['xml:lang'] } : {}) }
          : { value: t.value, type: 'uri' as const }
      ),
      { value: iri, type: 'uri' as const },
    ];
    try {
      const updated = await resourcesApi.update(projectId, activityId, { version: resource.version, values: { [PROV_USED]: values } });
      invalidateProjectResources(projectId);
      return updated.resource;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && attempt < 1) continue;
      throw err;
    }
  }
}

export default function UsedInWork({
  projectId,
  source,
  usedBy,
  onChanged,
}: {
  projectId: string;
  source: { uri: string; label: string };
  usedBy: IncomingRelation[];
  onChanged: () => void;
}) {
  const t = useTranslations('DetailUsedIn');
  const locale = useLocale();
  const canWrite = useCanWrite();
  const [picking, setPicking] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const newHref = `/projects/${projectId}/activities/new?used=${encodeURIComponent(source.uri)}`;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{t('title')}</h2>
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">{usedBy.length ? t('count', { count: usedBy.length }) : t('none')}</p>
        </div>
        {canWrite && <div className="flex flex-wrap gap-2">
          <Link href={newHref} className={buttonClass.primary} data-testid="record-work-with-source">
            <FaPlus aria-hidden /> {t('recordNew')}
          </Link>
          <button type="button" className={buttonClass.secondary} onClick={() => { setPicking(true); setDone(null); }} data-testid="add-to-existing-work">
            <FaLink aria-hidden /> {t('addToExisting')}
          </button>
        </div>}
      </div>
      {done && (
        <p role="status" className="mt-3 rounded-lg bg-green-50 dark:bg-green-900/20 px-3 py-2 text-sm text-green-900 dark:text-green-100">
          {done}
        </p>
      )}
      {usedBy.length > 0 && (
        <ul className="mt-3 divide-y divide-gray-200 dark:divide-gray-700">
          {usedBy.map((r) => (
            <li key={r.resourceId}>
              <Link href={resourceHref(projectId, { id: r.resourceId, kind: r.kind, types: r.types })} className="flex min-h-11 flex-wrap items-center gap-x-3 py-2 hover:underline">
                <span className="font-medium text-blue-700 dark:text-blue-300 break-words">{r.label}</span>
                {r.type && <span className="text-xs text-gray-600 dark:text-gray-400">{typeLabel(r.type, locale, r.typeLabel)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {picking && (
        <PickWorkDialog
          projectId={projectId}
          source={source}
          exclude={new Set(usedBy.map((r) => r.resourceId))}
          onClose={() => setPicking(false)}
          onAdded={(work) => {
            setPicking(false);
            setDone(t('added', { source: source.label, work: resourceLabel(work) }));
            onChanged();
          }}
        />
      )}
    </Card>
  );
}

function PickWorkDialog({
  projectId,
  source,
  exclude,
  onClose,
  onAdded,
}: {
  projectId: string;
  source: { uri: string; label: string };
  exclude: Set<string>;
  onClose: () => void;
  onAdded: (work: ApiResource) => void;
}) {
  const t = useTranslations('DetailUsedIn');
  const tc = useTranslations('DetailCommon');
  const locale = useLocale();
  const [works, setWorks] = useState<ApiResource[] | null>(null);
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authProblem, setAuthProblem] = useState<AuthProblem | null>(null);
  const titleId = useId();
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus();
    let alive = true;
    resourcesApi
      .list(projectId, 'activity')
      .then((r) => alive && setWorks(r.data))
      .catch((err) => alive && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [projectId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (works ?? [])
      .filter((w) => !exclude.has(w.id))
      .filter((w) => !q || resourceLabel(w).toLowerCase().includes(q))
      // Newest first, undated last.
      .sort((a, b) => (a.startedAt && b.startedAt ? compareDates(b.startedAt, a.startedAt) : compareDates(a.startedAt, b.startedAt)));
  }, [works, query, exclude]);

  const add = async () => {
    if (!choice) {
      setError(t('chooseOne'));
      return;
    }
    setSaving(true);
    setError(null);
    setAuthProblem(null);
    try {
      onAdded(await addUsedSource(projectId, choice, source.uri));
    } catch (err) {
      setSaving(false);
      const problem = authProblemOfError(err);
      if (problem) {
        setAuthProblem(problem);
        return;
      }
      const message = err instanceof ApiError && err.body.fieldErrors?.length ? err.body.fieldErrors.map((f) => f.message).join(' / ') : err instanceof Error ? err.message : String(err);
      setError(t('failed', { message }));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 px-4 py-4" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-lg bg-white dark:bg-gray-800 shadow-xl p-5">
        <h2 id={titleId} className="shrink-0 text-lg font-semibold text-gray-900 dark:text-gray-100">
          {t('dialogTitle')}
        </h2>
        <p className="mt-1 shrink-0 text-sm text-gray-700 dark:text-gray-300">{t('dialogHint', { source: source.label })}</p>
        <div className="relative mt-3 shrink-0">
          <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden />
          <input
            ref={searchRef}
            type="search"
            className={`${inputClass} min-h-11 pl-9`}
            placeholder={t('filter')}
            aria-label={t('filter')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {/* A <fieldset> does not shrink inside a flex column (Chrome), so the list overflowed onto the buttons at 800px. */}
        <div role="radiogroup" aria-label={t('dialogTitle')} className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border border-gray-200 dark:border-gray-700 p-2">
          {works === null && !error && (
            <p className="flex items-center gap-2 py-4 text-sm text-gray-600 dark:text-gray-400">
              <FaSpinner className="animate-spin" aria-hidden /> {tc('loading')}
            </p>
          )}
          {works && visible.length === 0 && <p className="py-4 text-sm text-gray-600 dark:text-gray-400">{t('noWorks')}</p>}
          <div className="grid gap-2">
            {visible.map((w) => {
              const date = w.startedAt ? formatDateWithText(w.startedAt, writtenDateText(w.props, `${NS.prov}startedAtTime`, w.startedAt), locale) : null;
              return (
                <label
                  key={w.id}
                  className={`flex items-start gap-3 min-h-11 rounded-lg border px-3 py-2 cursor-pointer ${choice === w.id ? 'border-blue-600 bg-blue-50 dark:bg-blue-900/30' : 'border-gray-300 dark:border-gray-600'}`}
                >
                  <input type="radio" name={`${titleId}-work`} className="mt-1 h-5 w-5 shrink-0" checked={choice === w.id} onChange={() => setChoice(w.id)} />
                  <span className="min-w-0">
                    <span className="block text-base text-gray-900 dark:text-gray-100 break-words">{resourceLabel(w)}</span>
                    <span className="block text-xs text-gray-600 dark:text-gray-400">
                      {[w.types[0] ? typeLabel(w.types[0], locale) : null, date].filter(Boolean).join(' ・ ')}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
        {authProblem && <ReloginPrompt problem={authProblem} className="mt-3" />}
        {error && (
          <p className="mt-3 text-sm text-red-700 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        <div className="mt-4 flex shrink-0 flex-wrap justify-end gap-2 border-t border-gray-200 dark:border-gray-700 pt-4">
          <button type="button" className={buttonClass.secondary} onClick={onClose} disabled={saving}>
            {tc('cancel')}
          </button>
          <button type="button" className={buttonClass.primary} onClick={add} disabled={saving || !works}>
            {saving ? <FaSpinner className="animate-spin" aria-hidden /> : <FaLink aria-hidden />} {t('add')}
          </button>
        </div>
      </div>
    </div>
  );
}
