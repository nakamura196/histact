'use client';

import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { inputClass } from '../ui';

const COMMON = ['ja', 'en', 'zh', 'ko'] as const;
const KEY: Record<(typeof COMMON)[number], string> = { ja: 'languageJa', en: 'languageEn', zh: 'languageZh', ko: 'languageKo' };
const OTHER = '__other__';

/** 「英語などで書いた場合だけ選ぶ」 language of a text value (stored as a language tag). */
export default function LanguageSelect({
  id,
  fieldLabel,
  value,
  invalid,
  onChange,
}: {
  id: string;
  fieldLabel: string;
  value: string;
  invalid?: boolean;
  onChange: (lang: string) => void;
}) {
  const t = useTranslations('FormsCommon');
  const known = !value || (COMMON as readonly string[]).includes(value);
  const [other, setOther] = useState(!known);
  const selectValue = other ? OTHER : value;

  return (
    <div className="w-full sm:w-80 shrink-0 space-y-1">
      <label htmlFor={id} className="sr-only">
        {fieldLabel}: {t('language')}
      </label>
      <select
        id={id}
        className={`${inputClass} min-h-11`}
        value={selectValue}
        title={t('languageHint')}
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setOther(true);
            return;
          }
          setOther(false);
          onChange(e.target.value);
        }}
      >
        <option value="">{t('languageHint')}</option>
        {COMMON.map((code) => (
          <option key={code} value={code}>
            {t(KEY[code])}
          </option>
        ))}
        <option value={OTHER}>{t('languageOther')}</option>
      </select>
      {other && (
        <input
          type="text"
          aria-label={`${fieldLabel}: ${t('languageOtherLabel')}`}
          placeholder={t('languageOtherPlaceholder')}
          className={`${inputClass} ${invalid ? 'border-red-600 border-2' : ''}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
