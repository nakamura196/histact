'use client';

import { useLocale } from 'use-intl';
import { classLabel, kindLabel, type Locale } from '@/lib/ui/glossary';

const STYLE: Record<string, string> = {
  activity: 'bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-100',
  entity: 'bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-100',
  agent: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
};

/** Kind of record in glossary words: the most specific known class, else the kind. */
export default function RecordKindBadge({ kind, types }: { kind: string; types: string[] }) {
  const locale = useLocale() as Locale;
  const specific = types.find((t) => classLabel(t, locale) !== t.split(/[#/]/).pop());
  const text = specific ? classLabel(specific, locale) : kindLabel(kind, locale, true);
  return <span className={`inline-block px-2 py-0.5 rounded text-sm whitespace-nowrap ${STYLE[kind] ?? 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-100'}`}>{text}</span>;
}
