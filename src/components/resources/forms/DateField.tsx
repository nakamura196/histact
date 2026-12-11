'use client';

import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { FaCalendarAlt, FaCheck, FaClock, FaTimes } from 'react-icons/fa';
import { formatReading } from '@/lib/dates';
import { DEFAULT_OFFSET, browserOffset, interpretDateRow, type FieldDef, type Row } from '../lib/fields';
import { inputClass } from '../ui';
import { useFormLocale } from './hooks';

const smallButton =
  'inline-flex items-center justify-center gap-1 min-h-11 min-w-11 px-3 text-sm border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700';
const linkButton = 'inline-flex items-center min-h-11 px-1 text-sm text-blue-700 dark:text-blue-400 hover:underline';

/**
 * One text box for dates as historians write them (2026年9月10日, 天保5年,
 * 1834年頃, 天保年間, 不明), with the interpretation shown underneath.
 * A calendar picks exact days; a time is added only on request.
 */
export default function DateField({
  id,
  field,
  row,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  field: FieldDef;
  row: Row;
  invalid: boolean;
  describedBy?: string;
  onChange: (patch: Partial<Row>) => void;
}) {
  const t = useTranslations('FormsDate');
  const tErr = useTranslations('FormsErrors');
  const [touched, setTouched] = useState(false);
  const locale = useFormLocale();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarIncomplete, setCalendarIncomplete] = useState(false);
  const [tzOpen, setTzOpen] = useState(false);
  const allowTime = field.widget === 'datetime';
  const hasTime = row.time !== undefined;
  const result = interpretDateRow(row);
  const readingId = `${id}-reading`;

  const isoForCalendar =
    result.state === 'ok' && result.parsed.reading.kind === 'point' && /^\d{4}-\d{2}-\d{2}$/.test(result.parsed.value) ? result.parsed.value : '';

  let line: string | null = null;
  if (result.state === 'ok') {
    const { parsed } = result;
    const reading = formatReading(parsed.reading, locale, { withTime: false });
    if (parsed.reading.kind === 'unknown') line = t('unknown');
    else if (!parsed.keepText || reading === parsed.text) line = t('readingSame', { reading });
    else line = t('reading', { text: parsed.text, reading }) + (parsed.lunar ? t('lunar') : '');
  }

  const offset = row.offset ?? DEFAULT_OFFSET;
  const local = browserOffset();
  const tzText =
    offset === DEFAULT_OFFSET
      ? t('tzJapan')
      : offset === 'Z'
        ? t('tzUtc')
        : offset === ''
          ? t('tzNone')
          : offset === local
            ? t('tzLocal', { offset })
            : t('tzOther', { offset });

  return (
    <div>
      <div className="flex flex-wrap items-start gap-2">
        <input
          id={id}
          type="text"
          className={`${inputClass} flex-1 min-w-[12rem] ${invalid ? 'border-red-600 dark:border-red-500 border-2' : ''}`}
          placeholder={t('placeholder')}
          value={row.value}
          aria-invalid={invalid || undefined}
          aria-describedby={[readingId, describedBy].filter(Boolean).join(' ')}
          onChange={(e) => {
            setTouched(false);
            onChange({ value: e.target.value });
          }}
          onBlur={() => setTouched(true)}
        />
        <button
          type="button"
          className={smallButton}
          aria-expanded={calendarOpen}
          aria-controls={`${id}-calendar`}
          title={t('calendar')}
          onClick={() => {
            setCalendarOpen((o) => !o);
            setCalendarIncomplete(false);
          }}
        >
          <FaCalendarAlt aria-hidden />
          <span className="sr-only sm:not-sr-only">{t('calendarLabel')}</span>
        </button>
        {allowTime && hasTime && (
          <div className="flex items-center gap-1">
            <label htmlFor={`${id}-time`} className="sr-only">
              {field.label}: {t('timeLabel')}
            </label>
            <input
              id={`${id}-time`}
              type="time"
              data-date-part="time"
              data-label={field.label}
              step={60}
              className={`${inputClass} w-32 min-h-11`}
              value={row.time ?? ''}
              onChange={(e) => onChange({ time: e.target.value, offset })}
            />
            <button type="button" className={smallButton} title={t('removeTime')} aria-label={t('removeTime')} onClick={() => onChange({ time: undefined })}>
              <FaTimes aria-hidden />
            </button>
          </div>
        )}
      </div>

      {calendarOpen && (
        <div id={`${id}-calendar`} className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 p-2">
          <label htmlFor={`${id}-calendar-input`} className="text-sm text-gray-700 dark:text-gray-300">
            {t('calendar')}
          </label>
          <input
            id={`${id}-calendar-input`}
            data-date-part="calendar"
            data-label={field.label}
            type="date"
            className={`${inputClass} w-auto min-h-11`}
            defaultValue={isoForCalendar}
            onChange={(e) => {
              if (e.target.value) {
                setCalendarIncomplete(false);
                onChange({ value: e.target.value });
              } else {
                setCalendarIncomplete(e.target.validity.badInput);
              }
            }}
            onBlur={(e) => setCalendarIncomplete(!e.target.value && e.target.validity.badInput)}
          />
          <button type="button" className={smallButton} onClick={() => setCalendarOpen(false)}>
            <FaCheck aria-hidden /> {t('close')}
          </button>
          {calendarIncomplete && (
            <p className="w-full text-sm text-red-700 dark:text-red-400" role="alert">
              {t('calendarIncomplete')}
            </p>
          )}
        </div>
      )}

      <div id={readingId} className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-gray-700 dark:text-gray-300">
        {line && <span className="text-green-800 dark:text-green-300">{line}</span>}
        {/* Shown after leaving the box; after a submit the field's own error line takes over (U-11). */}
        {result.state === 'error' && touched && !invalid && (
          <span className="text-red-700 dark:text-red-400">{tErr(`date.${result.code}`, { label: field.label, value: row.value.trim(), ...(result.params ?? {}) })}</span>
        )}
        {allowTime && !hasTime && (
          <button type="button" className={linkButton} onClick={() => onChange({ time: '', offset: row.offset ?? DEFAULT_OFFSET })}>
            <FaClock aria-hidden className="mr-1" />
            {t('addTime')}
          </button>
        )}
        {allowTime && hasTime && row.time && (
          <span className="inline-flex flex-wrap items-center gap-x-1">
            {tzText}
            <button type="button" className={linkButton} aria-expanded={tzOpen} onClick={() => setTzOpen((o) => !o)}>
              （{t('tzChange')}）
            </button>
          </span>
        )}
      </div>

      {allowTime && hasTime && row.time && tzOpen && (
        <div className="mt-1">
          <label htmlFor={`${id}-tz`} className="sr-only">
            {t('tzSelectLabel')}
          </label>
          <select
            id={`${id}-tz`}
            className={`${inputClass} w-auto min-h-11`}
            value={offset}
            onChange={(e) => onChange({ offset: e.target.value })}
          >
            <option value={DEFAULT_OFFSET}>{t('tzOptionJapan')}</option>
            {local !== DEFAULT_OFFSET && <option value={local}>{t('tzOptionLocal', { offset: local })}</option>}
            <option value="Z">{t('tzOptionUtc')}</option>
            <option value="">{t('tzOptionNone')}</option>
            {![DEFAULT_OFFSET, local, 'Z', ''].includes(offset) && <option value={offset}>{t('tzOther', { offset })}</option>}
          </select>
        </div>
      )}
    </div>
  );
}
