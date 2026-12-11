'use client';

import { useTranslations } from 'use-intl';
import { FaCheckCircle } from 'react-icons/fa';
import { NS } from '@/lib/rdf/terms';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { CLASS_TERMS, KIND_GROUPS, classHint, classLabel } from '@/lib/ui/glossary';
import type { ClassOption } from '../lib/api';
import { isIri } from '../lib/fields';
import { compactIri } from '../lib/labels';
import type { EditableKind } from '../lib/types';
import { inputClass } from '../ui';
import { useFormLocale } from './hooks';

export const CUSTOM_CLASS = '__custom__';

const p = NS.prov;

/** Card groups per kind (glossary KIND_GROUPS). Classes not listed there fall into 「そのほか」. */
const GROUPS = KIND_GROUPS;

/** Offered even when the project's class list does not include them (places: U-01). */
const ALWAYS: Partial<Record<EditableKind, ClassOption[]>> = {
  entity: [{ uri: `${p}Location`, label: 'Location', depth: 1 }],
};

export function withDefaultClasses(kind: EditableKind, classes: ClassOption[]): ClassOption[] {
  const extra = (ALWAYS[kind] ?? []).filter((c) => !classes.some((x) => x.uri === c.uri));
  return [...classes, ...extra];
}

/**
 * 「記録の種類」: cards with everyday names, hints and examples, grouped.
 * 「その他（固有番号を入力）」 only in 詳しい表示.
 */
export default function KindChooser({
  kind,
  classes,
  value,
  customIri,
  onChange,
  onCustomIriChange,
}: {
  kind: EditableKind;
  classes: ClassOption[];
  value: string;
  customIri: string;
  onChange: (value: string) => void;
  onCustomIriChange: (iri: string) => void;
}) {
  const t = useTranslations('FormsKind');
  const locale = useFormLocale();
  const { advanced } = useAdvancedMode();
  const available = new Map(classes.map((c) => [c.uri, c]));
  const grouped = new Set<string>();
  const groups = GROUPS[kind]
    .map((g) => {
      const items = g.classes.filter((c) => available.has(c) && !grouped.has(c));
      items.forEach((c) => grouped.add(c));
      return { key: g.key, items };
    })
    .filter((g) => g.items.length);
  const others = classes.map((c) => c.uri).filter((c) => !grouped.has(c));
  if (others.length) groups.push({ key: 'other', items: others });

  const card = (uri: string) => {
    const c = available.get(uri)!;
    const selected = value === uri;
    const hint = classHint(uri, locale) ?? (!CLASS_TERMS[uri] && c.description && c.description !== c.label ? c.description : undefined);
    return (
      <button
        key={uri}
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => onChange(uri)}
        className={`relative text-left rounded-lg border-2 px-4 py-3 min-h-11 transition-colors ${
          selected ? 'border-blue-600 bg-blue-50 dark:bg-blue-900/30' : 'border-gray-200 dark:border-gray-700 hover:border-blue-400'
        }`}
      >
        {selected && <FaCheckCircle aria-hidden className="absolute top-3 right-3 text-blue-600" />}
        <span className="block pr-6 text-base font-medium text-gray-900 dark:text-gray-100">{classLabel(uri, locale, c.label)}</span>
        {hint && <span className="mt-1 block text-sm text-gray-600 dark:text-gray-400">{hint}</span>}
        {advanced && <code className="mt-1 block text-xs text-gray-500 break-all">{compactIri(uri)}</code>}
      </button>
    );
  };

  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <div key={g.key} role="radiogroup" aria-label={t(`groups.${g.key}`)}>
          <h3 className="mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">{t(`groups.${g.key}`)}</h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{g.items.map(card)}</div>
        </div>
      ))}
      {advanced && (
        <div className="space-y-2">
          <button
            type="button"
            role="radio"
            aria-checked={value === CUSTOM_CLASS}
            onClick={() => onChange(CUSTOM_CLASS)}
            className={`text-left rounded-lg border-2 px-4 py-3 min-h-11 ${value === CUSTOM_CLASS ? 'border-blue-600 bg-blue-50 dark:bg-blue-900/30' : 'border-gray-200 dark:border-gray-700'}`}
          >
            {t('custom')}
          </button>
          {value === CUSTOM_CLASS && (
            <div>
              <label htmlFor="class-custom-iri" className="sr-only">
                {t('customLabel')}
              </label>
              <input
                id="class-custom-iri"
                type="text"
                className={inputClass}
                placeholder="https://..."
                value={customIri}
                onChange={(e) => onCustomIriChange(e.target.value)}
              />
              {customIri.trim() && !isIri(customIri.trim()) && <p className="mt-1 text-sm text-red-700">{t('customInvalid')}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
