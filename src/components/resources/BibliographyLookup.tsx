'use client';

/**
 * 「DOI・ISBN から入力」 — shown above the fields of a form that has a DOI or
 * ISBN field (the standard 「二次文献」). It asks GET /api/bibliography and
 * puts the values into the fields that are still empty; fields already
 * filled are listed, and replaced only when asked. Nothing is saved here.
 */
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { FaSearch } from 'react-icons/fa';
import { BIB_PREDICATES, type BibKind, type BibSource, type Bibliography } from '@/lib/bibliography';
import { networkErrorMessage, statusErrorMessage } from '@/lib/ui/errors';
import type { FieldDef, FormRows, Row } from './lib/fields';
import { buttonClass, inputClass, NoticeBox } from './ui';

type FieldValues = Array<{ field: string; predicate: string; values: string[] }>;

/** Show the box when the form has somewhere to put a DOI or an ISBN. */
export function hasBibliographyFields(fields: FieldDef[]): boolean {
  return fields.some((f) => f.path === BIB_PREDICATES.doiUrl || f.path === BIB_PREDICATES.isbn);
}

const isEmpty = (rows: Row[] | undefined) => !rows || rows.every((r) => !r.value.trim());
const sameValues = (rows: Row[] | undefined, values: string[]) =>
  (rows ?? []).map((r) => r.value.trim()).filter(Boolean).join('\n') === values.join('\n');

/** Rows for one field: one value per row, or all joined for a single-value field. */
function rowsFor(field: FieldDef, values: string[]): Row[] {
  if (field.maxCount === 1) return [{ value: field.widget === 'textarea' ? values.join('\n') : values.join('; ') }];
  const limited = field.maxCount ? values.slice(0, field.maxCount) : values;
  return limited.map((value) => ({ value }));
}

type Result = { bibliography: Bibliography; filled: string[]; kept: Array<{ field: FieldDef; values: string[] }> };

export default function BibliographyLookup({ fields, rows, onChange }: { fields: FieldDef[]; rows: FormRows; onChange: (rows: FormRows) => void }) {
  const t = useTranslations('FormsBibliography');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const byPath = new Map(fields.map((f) => [f.path, f]));

  const run = async () => {
    const id = input.trim();
    if (!id) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      let res: Response;
      try {
        res = await fetch(`/api/bibliography?id=${encodeURIComponent(id)}`);
      } catch {
        setError(networkErrorMessage());
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = typeof body?.code === 'string' ? body.code : null;
        setError(code === 'unrecognized_identifier' ? t('errorUnrecognized') : code === 'not_found' ? t('errorNotFound') : code === 'upstream' ? t('errorUpstream') : statusErrorMessage(res.status, body?.error));
        return;
      }
      const values = body.fields as FieldValues;
      const next: FormRows = { ...rows };
      const filled: string[] = [];
      const kept: Result['kept'] = [];
      for (const v of values) {
        const field = byPath.get(v.predicate);
        if (!field) continue;
        if (isEmpty(rows[field.path])) {
          next[field.path] = rowsFor(field, v.values);
          filled.push(field.label);
        } else if (!sameValues(rows[field.path], v.values)) {
          kept.push({ field, values: v.values });
        }
      }
      onChange(next);
      setResult({ bibliography: body.bibliography as Bibliography, filled, kept });
    } finally {
      setBusy(false);
    }
  };

  const replaceKept = () => {
    if (!result) return;
    const next: FormRows = { ...rows };
    for (const k of result.kept) next[k.field.path] = rowsFor(k.field, k.values);
    onChange(next);
    setResult({ ...result, filled: [...result.filled, ...result.kept.map((k) => k.field.label)], kept: [] });
  };

  return (
    <section className="space-y-3 p-4 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/30" aria-labelledby="bib-lookup-title">
      <h2 id="bib-lookup-title" className="text-base font-semibold text-gray-800 dark:text-gray-100">
        {t('title')}
      </h2>
      <p className="text-sm text-gray-600 dark:text-gray-400">{t('hint')}</p>
      {/* Not a <form>: this sits inside the record's form, and Enter here must not save the record. */}
      <div className="flex flex-wrap sm:flex-nowrap gap-2">
        <label htmlFor="bib-lookup-input" className="sr-only">
          {t('inputLabel')}
        </label>
        <input
          id="bib-lookup-input"
          type="text"
          inputMode="url"
          autoComplete="off"
          className={`${inputClass} flex-1 min-w-0`}
          placeholder={t('placeholder')}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void run();
            }
          }}
        />
        <button type="button" className={buttonClass.secondary} disabled={busy || !input.trim()} onClick={() => void run()}>
          <FaSearch aria-hidden /> {busy ? t('busy') : t('button')}
        </button>
      </div>

      {error && (
        <p className="text-sm text-red-700 dark:text-red-400" role="alert">
          {error}
        </p>
      )}

      {result && (
        <NoticeBox tone={result.filled.length ? 'ok' : 'info'}>
          <div role="status" className="space-y-2">
            <p>
              {t('found', { kind: t(`kind.${result.bibliography.kind satisfies BibKind}`), source: t(`source.${result.bibliography.source satisfies BibSource}`) })}
            </p>
            <p className="font-medium">{result.bibliography.title}</p>
            {result.filled.length > 0 ? <p>{t('filled', { count: result.filled.length, fields: result.filled.join('、') })}</p> : <p>{t('nothingFilled')}</p>}
            {result.kept.length > 0 && (
              <div className="space-y-2">
                <p>{t('kept', { fields: result.kept.map((k) => k.field.label).join('、') })}</p>
                <button type="button" className={buttonClass.compact} onClick={replaceKept}>
                  {t('replace')}
                </button>
              </div>
            )}
            <p className="text-gray-600 dark:text-gray-400">{t('checkThenSave')}</p>
          </div>
        </NoticeBox>
      )}
    </section>
  );
}
