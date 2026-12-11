'use client';

import { forwardRef } from 'react';
import { useTranslations } from 'use-intl';
import { FaExclamationCircle } from 'react-icons/fa';
import { fieldInputId, type RowError } from '../lib/fields';

/** Move to the input of an error (its row, else the field's first row, else the summary stays). */
export function focusError(error: Pick<RowError, 'path' | 'row'>) {
  const el =
    document.getElementById(fieldInputId(error.path, error.row ?? 0)) ??
    document.getElementById(fieldInputId(error.path, 0)) ??
    document.querySelector<HTMLElement>(`[data-field="${CSS.escape(error.path)}"] input, [data-field="${CSS.escape(error.path)}"] textarea, [data-field="${CSS.escape(error.path)}"] select, [data-field="${CSS.escape(error.path)}"] button`);
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.focus({ preventScroll: true });
  return true;
}

/**
 * Calendar / time boxes the browser holds half-filled (e.g. 2026/09/--). Their value is
 * empty, so row validation cannot see them; they are counted in the summary too (N-10).
 * Ids follow fieldInputId: field-<path>-<row>-calendar-input / -time.
 */
export function incompleteDateErrors(form: HTMLElement | null, t: (key: string, values?: Record<string, string>) => string): RowError[] {
  if (!form) return [];
  const out: RowError[] = [];
  for (const el of form.querySelectorAll<HTMLInputElement>('input[data-date-part]')) {
    if (!el.validity.badInput) continue;
    const m = /^field-(.+)-(\d+)-(?:calendar-input|time)$/.exec(el.id);
    if (!m) continue;
    out.push({ path: m[1], row: Number(m[2]), message: t('dateIncomplete', { label: el.dataset.label ?? '' }) });
  }
  return out;
}

/** 「入力に N 件の問題があります」 above the submit button; each line jumps to its field. */
const ErrorSummary = forwardRef<HTMLDivElement, { errors: RowError[] }>(function ErrorSummary({ errors }, ref) {
  const t = useTranslations('FormsErrors');
  if (!errors.length) return null;
  return (
    <div ref={ref} tabIndex={-1} role="alert" className="rounded-lg border-2 border-red-600 bg-red-50 dark:bg-red-900/20 p-4 focus:outline-none focus:ring-2 focus:ring-red-500">
      <p className="flex items-center gap-2 font-semibold text-red-800 dark:text-red-200">
        <FaExclamationCircle aria-hidden />
        {t('summary', { count: errors.length })}
      </p>
      <p className="mt-1 text-xs text-red-800 dark:text-red-300">{t('summaryHint')}</p>
      <ul className="mt-2 space-y-1 list-disc pl-5">
        {errors.map((e, i) => (
          <li key={i} className="text-sm text-red-800 dark:text-red-200">
            {e.path ? (
              <a
                href={`#${fieldInputId(e.path, e.row ?? 0)}`}
                className="underline inline-block py-1"
                onClick={(ev) => {
                  if (focusError(e)) ev.preventDefault();
                }}
              >
                {e.message}
              </a>
            ) : (
              e.message
            )}
          </li>
        ))}
      </ul>
    </div>
  );
});

export default ErrorSummary;
