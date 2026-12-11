'use client';

import { useTranslations } from 'use-intl';
import { FaPlus, FaTimes } from 'react-icons/fa';
import { UI_TERMS } from '@/lib/ui/glossary';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import type { ResourceIndex } from './lib/api';
import type { ApiResource } from './lib/types';
import { emptyRow, fieldInputId, supportsLang, type FieldDef, type Row, type RowError } from './lib/fields';
import { compactIri } from './lib/labels';
import DateField from './forms/DateField';
import LanguageSelect from './forms/LanguageSelect';
import { useFormLocale } from './forms/hooks';
import IriPicker from './IriPicker';
import { inputClass } from './ui';

type Props = {
  projectId: string;
  field: FieldDef;
  rows: Row[];
  onChange: (rows: Row[]) => void;
  errors: RowError[];
  index: ResourceIndex;
  onCreated?: (resource: ApiResource) => void;
};

/** Buttons that are easy to hit on a phone (≥ 44px). */
export const touchButtonClass =
  'inline-flex items-center justify-center gap-2 min-h-11 min-w-11 px-3 text-sm border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50';

export default function FieldInput({ projectId, field, rows, onChange, errors, index, onCreated }: Props) {
  const t = useTranslations('FormsCommon');
  const locale = useFormLocale();
  const { advanced } = useAdvancedMode();
  const single = field.maxCount === 1;
  const canAdd = !single && (!field.maxCount || rows.length < field.maxCount);
  const messages = [...new Set(errors.map((e) => e.message))];
  const rowInvalid = (i: number) => errors.some((e) => e.row === i || (e.row === undefined && rows.length === 1));
  const widgetHint = { integer: t('widgetInteger'), decimal: t('widgetDecimal'), anyURI: t('widgetUri') }[field.widget as string];

  const setRow = (i: number, patch: Partial<Row>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch, ...('value' in patch ? { note: undefined } : {}) } : r)));
  const removeRow = (i: number) => onChange(rows.length > 1 ? rows.filter((_, j) => j !== i) : [emptyRow()]);
  const errorId = `${fieldInputId(field.path)}-errors`;

  return (
    <div className="space-y-2" data-field={field.path}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <label htmlFor={fieldInputId(field.path, 0)} className="text-base font-medium text-gray-800 dark:text-gray-200">
          {field.label}
        </label>
        {field.minCount > 0 && (
          <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300">
            {UI_TERMS.required[locale]}
          </span>
        )}
        {widgetHint && <span className="text-xs text-gray-600 dark:text-gray-400">（{widgetHint}）</span>}
        {!single && (
          <span className="text-xs text-gray-600 dark:text-gray-400">
            {field.maxCount ? t('maxItems', { max: field.maxCount }) : UI_TERMS.multiple[locale]}
          </span>
        )}
        {advanced && <code className="text-xs text-gray-600 dark:text-gray-400 break-all">{compactIri(field.path)}</code>}
      </div>
      {field.description && <p className="text-sm text-gray-600 dark:text-gray-400">{field.description}</p>}

      {rows.map((row, i) => (
        <div key={i} className="flex items-start gap-2">
          <div className="flex-1 min-w-0 flex flex-wrap sm:flex-nowrap items-start gap-2">
            <div className="flex-1 min-w-0">
              <ValueInput
                id={fieldInputId(field.path, i)}
                projectId={projectId}
                field={field}
                row={row}
                invalid={rowInvalid(i)}
                describedBy={messages.length ? errorId : undefined}
                index={index}
                onCreated={onCreated}
                onChange={(patch) => setRow(i, patch)}
                onRemove={!single && rows.length > 1 ? () => removeRow(i) : undefined}
              />
              {row.note && advanced && (
                <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{t('keptNote', { note: row.note })}</p>
              )}
            </div>
            {supportsLang(field) && (
              <LanguageSelect
                id={`${fieldInputId(field.path, i)}-lang`}
                fieldLabel={field.label}
                value={row.lang ?? ''}
                invalid={rowInvalid(i)}
                onChange={(lang) => onChange(rows.map((r, j) => (j === i ? { ...r, lang } : r)))}
              />
            )}
          </div>
          {!single && rows.length > 1 && !(field.widget === 'iri' && row.value.trim()) && (
            <button type="button" className={touchButtonClass} onClick={() => removeRow(i)} title={t('removeValue')} aria-label={`${field.label}: ${t('removeValue')}`}>
              <FaTimes aria-hidden />
            </button>
          )}
        </div>
      ))}

      {canAdd && (
        <button type="button" className={touchButtonClass} onClick={() => onChange([...rows, emptyRow()])}>
          <FaPlus aria-hidden /> {t('addValue')}
        </button>
      )}

      {messages.length > 0 && (
        <div id={errorId} className="space-y-1" role="alert">
          {messages.map((m, i) => (
            <p key={i} className="text-sm text-red-700 dark:text-red-400">
              {m}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function ValueInput({
  id,
  projectId,
  field,
  row,
  invalid,
  describedBy,
  index,
  onCreated,
  onChange,
  onRemove,
}: {
  id: string;
  projectId: string;
  field: FieldDef;
  row: Row;
  invalid: boolean;
  describedBy?: string;
  index: ResourceIndex;
  onCreated?: (resource: ApiResource) => void;
  onChange: (patch: Partial<Row>) => void;
  onRemove?: () => void;
}) {
  const t = useTranslations('FormsCommon');
  const cls = `${inputClass} ${invalid ? 'border-red-600 dark:border-red-500 border-2' : ''}`;
  const aria = { 'aria-invalid': invalid || undefined, 'aria-describedby': describedBy };
  const set = (value: string) => onChange({ value });

  switch (field.widget) {
    case 'iri':
      return (
        <IriPicker
          id={id}
          projectId={projectId}
          field={field}
          value={row.value}
          onChange={set}
          index={index}
          onCreated={onCreated}
          onRemove={onRemove}
          invalid={invalid}
          describedBy={describedBy}
        />
      );
    case 'textarea':
      return <textarea id={id} rows={4} className={cls} value={row.value} onChange={(e) => set(e.target.value)} {...aria} />;
    case 'integer':
      return <input id={id} type="text" inputMode="numeric" className={cls} value={row.value} onChange={(e) => set(e.target.value)} {...aria} />;
    case 'decimal':
      return <input id={id} type="text" inputMode="decimal" className={cls} value={row.value} onChange={(e) => set(e.target.value)} {...aria} />;
    case 'boolean':
      return (
        <select id={id} className={cls} value={row.value} onChange={(e) => set(e.target.value)} {...aria}>
          <option value="">{t('booleanUnset')}</option>
          <option value="true">{t('booleanTrue')}</option>
          <option value="false">{t('booleanFalse')}</option>
        </select>
      );
    case 'select': {
      const options = field.options ?? [];
      return (
        <select id={id} className={cls} value={row.value} onChange={(e) => set(e.target.value)} {...aria}>
          <option value="">{t('booleanUnset')}</option>
          {/* A stored value outside the choices stays selectable so saving does not drop it. */}
          {row.value && !options.includes(row.value) && <option value={row.value}>{row.value}</option>}
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    }
    case 'anyURI':
      return <input id={id} type="url" className={cls} placeholder="https://..." value={row.value} onChange={(e) => set(e.target.value)} {...aria} />;
    case 'date':
    case 'datetime':
      return <DateField id={id} field={field} row={row} invalid={invalid} describedBy={describedBy} onChange={onChange} />;
    default:
      return <input id={id} type="text" className={cls} value={row.value} onChange={(e) => set(e.target.value)} {...aria} />;
  }
}
