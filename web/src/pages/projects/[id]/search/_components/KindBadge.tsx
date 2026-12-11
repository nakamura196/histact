'use client';

import type { ResourceKind } from '@prisma/client';
import { useLocale } from 'use-intl';
import { asLocale, kindLabel } from '@/lib/ui/glossary';

const KIND_STYLE: Record<ResourceKind, string> = {
  activity: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  entity: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  agent: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  profile: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200',
  schema: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
  other: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
};

export default function KindBadge({ kind }: { kind: ResourceKind }) {
  const locale = asLocale(useLocale());
  return <span className={`inline-block px-2 py-0.5 rounded text-xs whitespace-nowrap ${KIND_STYLE[kind]}`}>{kindLabel(kind, locale, true)}</span>;
}
