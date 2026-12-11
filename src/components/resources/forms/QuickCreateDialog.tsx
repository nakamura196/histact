'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { FaPlus, FaSpinner } from 'react-icons/fa';
import { classHint, classLabel } from '@/lib/ui/glossary';
import { ReloginPrompt, authProblemOfError, type AuthProblem } from '@/components/layout/ReloginPrompt';
import { ApiError, resourcesApi } from '../lib/api';
import { RDFS_LABEL } from '../lib/fields';
import type { ApiResource } from '../lib/types';
import { buttonClass, inputClass } from '../ui';
import { useFormLocale } from './hooks';
import type { CreateOption } from './linkTargets';

/**
 * Small dialog behind 「＋「…」を新しく登録」: a name and a kind, then
 * POST /api/projects/[id]/resources and hand the new record back.
 */
export default function QuickCreateDialog({
  projectId,
  fieldLabel,
  initialName,
  options,
  onClose,
  onCreated,
}: {
  projectId: string;
  fieldLabel: string;
  initialName: string;
  options: CreateOption[];
  onClose: () => void;
  onCreated: (resource: ApiResource) => void;
}) {
  const t = useTranslations('FormsLink');
  const locale = useFormLocale();
  const [name, setName] = useState(initialName);
  const [choice, setChoice] = useState(options[0]?.classIri ?? '');
  const [error, setError] = useState<string | null>(null);
  const [authProblem, setAuthProblem] = useState<AuthProblem | null>(null);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const nameId = useId();

  useEffect(() => {
    nameRef.current?.focus();
    nameRef.current?.select();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t('dialogNameRequired'));
      nameRef.current?.focus();
      return;
    }
    const option = options.find((o) => o.classIri === choice) ?? options[0];
    setSaving(true);
    setError(null);
    setAuthProblem(null);
    try {
      const { resource } = await resourcesApi.create(projectId, {
        kind: option.kind,
        types: [option.classIri],
        values: { [RDFS_LABEL]: [trimmed] },
      });
      onCreated(resource);
    } catch (err) {
      setSaving(false);
      const problem = authProblemOfError(err);
      if (problem) {
        setAuthProblem(problem);
        return;
      }
      const message = err instanceof ApiError && err.body.fieldErrors?.length ? err.body.fieldErrors.map((f) => f.message).join(' / ') : err instanceof Error ? err.message : String(err);
      setError(t('dialogError', { message }));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 px-4 py-4" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-lg bg-white dark:bg-gray-800 shadow-xl p-5">
        {/* A nested <form> is not allowed inside the record form, so this is a div with an explicit submit handler. */}
        <div
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') submit(e as unknown as React.FormEvent);
          }}
        >
          <h2 id={titleId} className="text-lg font-semibold text-gray-900 dark:text-gray-100">
            {t('dialogTitle')}
            <span className="ml-2 text-sm font-normal text-gray-600 dark:text-gray-400">{fieldLabel}</span>
          </h2>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{t('dialogHint')}</p>

          <label htmlFor={nameId} className="mt-4 block text-sm font-medium text-gray-800 dark:text-gray-200">
            {t('dialogName')}
          </label>
          <input ref={nameRef} id={nameId} type="text" className={`${inputClass} mt-1 min-h-11`} value={name} onChange={(e) => setName(e.target.value)} />

          {options.length > 1 && (
            <fieldset className="mt-4">
              <legend className="text-sm font-medium text-gray-800 dark:text-gray-200">{t('dialogKind')}</legend>
              <div className="mt-2 grid gap-2">
                {options.map((o) => {
                  const hint = classHint(o.classIri, locale);
                  return (
                    <label
                      key={o.classIri}
                      className={`flex items-start gap-3 min-h-11 rounded-lg border px-3 py-2 cursor-pointer ${choice === o.classIri ? 'border-blue-600 bg-blue-50 dark:bg-blue-900/30' : 'border-gray-300 dark:border-gray-600'}`}
                    >
                      <input type="radio" name={`${nameId}-kind`} className="mt-1 h-5 w-5" checked={choice === o.classIri} onChange={() => setChoice(o.classIri)} />
                      <span>
                        <span className="block text-base text-gray-900 dark:text-gray-100">{classLabel(o.classIri, locale)}</span>
                        {hint && <span className="block text-xs text-gray-600 dark:text-gray-400">{hint}</span>}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}

          {authProblem && <ReloginPrompt problem={authProblem} draft className="mt-3" />}
          {error && (
            <p className="mt-3 text-sm text-red-700 dark:text-red-400" role="alert">
              {error}
            </p>
          )}

          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" className={`${buttonClass.secondary} min-h-11`} onClick={onClose} disabled={saving}>
              {t('dialogCancel')}
            </button>
            <button type="button" className={`${buttonClass.primary} min-h-11`} onClick={(e) => submit(e as unknown as React.FormEvent)} disabled={saving}>
              {saving ? <FaSpinner className="animate-spin" aria-hidden /> : <FaPlus aria-hidden />}
              {saving ? t('dialogSaving') : t('dialogSubmit')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
