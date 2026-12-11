'use client';

/**
 * Shown when saving is stopped because someone else saved first (409). The
 * user's input stays in the form; fields only one side changed are merged
 * without asking, and fields both sides changed get a choice (U-19).
 */
import { useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { FaCodeBranch, FaSpinner, FaSync } from 'react-icons/fa';
import { formatTimestamp } from '@/lib/dates/timestamp';
import { unionValues, type FieldMerge, type MergeChoice } from '@/lib/store/merge-values';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { UI_TERMS, type Locale } from '@/lib/ui/glossary';
import { useUserNames, userLabel } from '@/lib/users/useUserNames';
import type { ResourceIndex } from '../../lib/api';
import { filledRows, isMultiValued, looksLikeIri, rowMergeOptions, type FieldDef, type Row } from '../../lib/fields';
import { compactIri, resourceLabel } from '../../lib/labels';
import { buttonClass } from '../../ui';
import type { LatestVersion } from './merge';

export type MergeState =
  | { state: 'loading'; currentVersion?: number }
  | { state: 'failed'; currentVersion?: number; message: string }
  | { state: 'ready'; latest: LatestVersion };

const LANG_KEYS: Record<string, string> = { ja: 'languageJa', en: 'languageEn', zh: 'languageZh', ko: 'languageKo' };

export default function MergePanel({
  projectId,
  locale,
  loadedVersion,
  conflict,
  merge,
  fields,
  index,
  onApply,
  onReload,
}: {
  projectId: string;
  locale: Locale;
  loadedVersion: number;
  conflict: MergeState;
  /** Field-by-field merge against the latest version (empty until it is loaded). */
  merge: FieldMerge<Row>[];
  fields: FieldDef[];
  index: ResourceIndex;
  onApply: (choices: Record<string, MergeChoice>) => void;
  onReload: () => void;
}) {
  const t = useTranslations('FormsConflict');
  const tCommon = useTranslations('FormsCommon');
  const { advanced } = useAdvancedMode();
  const [choices, setChoices] = useState<Record<string, MergeChoice>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const firstMissingRef = useRef<HTMLFieldSetElement | null>(null);

  const latest = conflict.state === 'ready' ? conflict.latest : null;
  const userIds = useMemo(() => (latest ? [latest.resource.updatedBy, ...Object.values(latest.savedBy).map((s) => s.userId)] : []), [latest]);
  const userName = useUserNames(userIds, projectId);
  /** 「史料 花子 さん」, or null while the name is unknown (the id only in 詳しい表示). */
  const who = (id: string | null | undefined): string | null => {
    const name = userName(id);
    if (name) return t('person', { name });
    return advanced ? userLabel(id, null, true, '') || null : null;
  };
  const savedLine = (id: string | null | undefined, at: string) => {
    const person = who(id);
    const when = formatTimestamp(at, locale);
    return person ? t('savedBy', { who: person, when }) : when;
  };

  const label = (path: string) => fields.find((f) => f.path === path)?.label ?? (advanced ? compactIri(path) : path);
  const list = (paths: string[]) => paths.map(label).join(locale === 'ja' ? '、' : ', ');
  const byStatus = (s: FieldMerge<Row>['status']) => merge.filter((m) => m.status === s).map((m) => m.path);
  const taken = byStatus('theirs');
  const kept = byStatus('mine');
  const same = byStatus('same');
  const conflicts = merge.filter((m) => m.status === 'conflict');
  const mergeOpts = useMemo(() => rowMergeOptions(fields), [fields]);

  const valueText = (f: FieldDef | undefined, row: Row) => {
    const v = row.value.trim();
    let text = v;
    if (f?.widget === 'iri' || looksLikeIri(v)) {
      const r = index.byUri.get(v);
      text = r ? resourceLabel(r) : advanced ? v : compactIri(v);
    }
    if (row.time?.trim()) text += ` ${row.time.trim()}`;
    const lang = row.lang?.trim();
    if (lang) text += ` (${LANG_KEYS[lang] ? tCommon(LANG_KEYS[lang]) : lang})`;
    return text;
  };

  const apply = () => {
    const open = conflicts.filter((m) => !choices[m.path]).map((m) => m.path);
    setMissing(open);
    if (open.length) {
      requestAnimationFrame(() => firstMissingRef.current?.focus());
      return;
    }
    onApply(choices);
  };

  const version = (v: number | undefined) => (v ? UI_TERMS.version[locale](v) : t('newerVersion'));

  return (
    <section role="alert" aria-labelledby="merge-title" className="border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 rounded-lg p-4 space-y-4">
      <div>
        <h2 id="merge-title" className="font-semibold text-amber-900 dark:text-amber-100">
          {t('title')}
        </h2>
        <p className="mt-1 text-sm text-amber-900 dark:text-amber-100">
          {latest
            ? t(who(latest.resource.updatedBy) ? 'body' : 'bodyNoName', {
                mine: version(loadedVersion),
                current: version(latest.resource.version),
                who: who(latest.resource.updatedBy) ?? '',
                when: formatTimestamp(latest.resource.updatedAt, locale),
              })
            : t('bodyShort', { mine: version(loadedVersion), current: version(conflict.state === 'ready' ? undefined : conflict.currentVersion) })}
        </p>
      </div>

      {conflict.state === 'loading' && (
        <p className="flex items-center gap-2 text-sm text-amber-900 dark:text-amber-100" role="status">
          <FaSpinner className="animate-spin" aria-hidden /> {t('loading')}
        </p>
      )}
      {conflict.state === 'failed' && <p className="text-sm text-red-700 dark:text-red-300">{t('loadFailed', { message: conflict.message })}</p>}

      {latest && (
        <>
          <ul className="text-sm space-y-1 text-gray-800 dark:text-gray-100">
            {kept.length > 0 && <li data-merge="kept">{t('kept', { fields: list(kept) })}</li>}
            {taken.length > 0 && <li data-merge="taken">{t('taken', { fields: list(taken) })}</li>}
            {same.length > 0 && <li data-merge="same">{t('same', { fields: list(same) })}</li>}
            {conflicts.length === 0 && <li>{t('noConflicts')}</li>}
          </ul>

          {conflicts.length > 0 && (
            <div className="space-y-4">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{t('chooseTitle', { count: conflicts.length })}</p>
              {conflicts.map((m) => {
                const f = fields.find((x) => x.path === m.path);
                const saved = latest.savedBy[m.path];
                const isMissing = missing.includes(m.path) && !choices[m.path];
                const options: Array<{ choice: MergeChoice; title: string; rows: Row[]; note?: string }> = [
                  { choice: 'mine', title: t('mine'), rows: filledRows(m.mine) },
                  {
                    choice: 'theirs',
                    title: t('theirs'),
                    rows: filledRows(m.theirs),
                    note: saved ? savedLine(saved.userId, saved.at) : undefined,
                  },
                ];
                if (f && isMultiValued(f)) {
                  options.push({ choice: 'both', title: t('both'), rows: unionValues(m.path, m.theirs, m.mine, mergeOpts) });
                }
                return (
                  <fieldset
                    key={m.path}
                    ref={isMissing && missing[0] === m.path ? firstMissingRef : undefined}
                    tabIndex={-1}
                    data-merge-field={m.path}
                    aria-invalid={isMissing || undefined}
                    className={`rounded-lg border bg-white dark:bg-gray-800 p-3 ${isMissing ? 'border-red-500' : 'border-gray-200 dark:border-gray-700'}`}
                  >
                    <legend className="px-1 font-medium text-gray-900 dark:text-gray-100">
                      {label(m.path)}
                      {advanced && <code className="ml-2 text-xs text-gray-600 dark:text-gray-400">{compactIri(m.path)}</code>}
                    </legend>
                    {isMissing && <p className="text-sm text-red-700 dark:text-red-300 mb-2">{t('chooseMissing')}</p>}
                    <div className={`grid gap-2 grid-cols-1 ${options.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
                      {options.map((o) => {
                        const checked = choices[m.path] === o.choice;
                        return (
                          <label
                            key={o.choice}
                            className={`flex gap-3 min-h-11 cursor-pointer rounded-lg border p-3 ${
                              checked ? 'border-blue-600 ring-2 ring-blue-500 bg-blue-50 dark:bg-blue-900/30' : 'border-gray-300 dark:border-gray-600'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`merge-${m.path}`}
                              value={o.choice}
                              checked={checked}
                              onChange={() => setChoices((prev) => ({ ...prev, [m.path]: o.choice }))}
                              className="mt-1 h-5 w-5 shrink-0"
                            />
                            <span className="min-w-0">
                              <span className="block font-medium text-gray-900 dark:text-gray-100">{o.title}</span>
                              {o.note && <span className="block text-xs text-gray-600 dark:text-gray-400">{o.note}</span>}
                              <span className="mt-1 block text-sm text-gray-800 dark:text-gray-200 break-words whitespace-pre-wrap">
                                {o.rows.length ? o.rows.map((r) => valueText(f, r)).join('\n') : t('empty')}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          )}
        </>
      )}

      <div className="flex flex-wrap gap-2">
        {latest && (
          <button type="button" className={buttonClass.primary} onClick={apply}>
            <FaCodeBranch aria-hidden /> {t('apply')}
          </button>
        )}
        <button type="button" className={buttonClass.secondary} onClick={onReload} disabled={conflict.state === 'loading'}>
          <FaSync aria-hidden /> {t('reload')}
        </button>
      </div>
    </section>
  );
}
