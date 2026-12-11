'use client';

import { useLocale, useTranslations } from 'use-intl';
import { FaExternalLinkAlt, FaLink } from 'react-icons/fa';
import { Link } from '@/i18n/routing';
import { localName, type RdfTerm } from '@/lib/rdf/terms';
import { resourceHref } from '@/lib/store/links';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import type { ResourceIndex } from './lib/api';
import { compactIri, formatDateValue, isDateValue, resourceLabel, typeLabel } from './lib/labels';

/**
 * One RDF value: linked records by title, external IRIs as links, dates as historians write
 * them, literals as text. IRIs, datatypes and language tags only in 詳しい表示.
 */
export function TermView({ projectId, term, index, predicate }: { projectId: string; term: RdfTerm; index: ResourceIndex; predicate?: string }) {
  const locale = useLocale();
  const t = useTranslations('DetailPage');
  const { advanced } = useAdvancedMode();
  if (term.type === 'uri') {
    const r = index.byUri.get(term.value);
    if (r) {
      const href = resourceHref(projectId, r);
      return (
        <span className="inline-flex flex-wrap items-center gap-1">
          <Link href={href} className="text-blue-700 dark:text-blue-300 hover:underline inline-flex items-center gap-1">
            {resourceLabel(r)} <FaLink className="text-xs" aria-hidden />
          </Link>
          {r.types.length > 0 && <span className="text-xs text-gray-600 dark:text-gray-400">（{r.types.map((ty) => typeLabel(ty, locale)).join(', ')}）</span>}
        </span>
      );
    }
    if (!advanced) {
      // Class IRIs (記録の種類) read as words; other IRIs stay links but show a short name.
      const known = typeLabel(term.value, locale);
      if (known && known !== localName(term.value)) return <span>{known}</span>;
    }
    return /^https?:/i.test(term.value) ? (
      <a
        href={term.value}
        target="_blank"
        rel="noopener noreferrer"
        className="text-blue-700 dark:text-blue-300 hover:underline break-all inline-flex items-center gap-1"
      >
        {advanced ? term.value : localName(term.value) || t('externalRecord')} <FaExternalLinkAlt className="text-xs" aria-hidden />
      </a>
    ) : (
      <code className="break-all">{term.value}</code>
    );
  }
  if (term.type === 'bnode') return <code className="text-gray-500">{term.value}</code>;
  const isDate = isDateValue(predicate, term.datatype);
  const shown = isDate ? formatDateValue(term.value, locale) : term.value;
  return (
    <span className="whitespace-pre-wrap break-words">
      {shown}
      {advanced && term['xml:lang'] && <span className="ml-1 text-xs text-gray-500">@{term['xml:lang']}</span>}
      {advanced && isDate && shown !== term.value && <span className="ml-1 text-xs font-mono text-gray-500">{term.value}</span>}
      {advanced && term.datatype && !isDate && <span className="ml-1 text-xs text-gray-500">({compactIri(term.datatype)})</span>}
    </span>
  );
}

export function PropertyRows({
  projectId,
  rows,
  index,
}: {
  projectId: string;
  rows: Array<{ key: string; label: string; path: string; terms: RdfTerm[] }>;
  index: ResourceIndex;
}) {
  const { advanced } = useAdvancedMode();
  return (
    <dl className="divide-y divide-gray-200 dark:divide-gray-700">
      {rows.map((row) => (
        <div key={row.key} className="py-3 grid md:grid-cols-3 gap-2">
          <dt className="text-sm min-w-0">
            <div className="font-medium text-gray-700 dark:text-gray-300">{row.label}</div>
            {advanced && <code className="text-xs text-gray-500 dark:text-gray-400 break-all">{compactIri(row.path)}</code>}
          </dt>
          <dd className="md:col-span-2 min-w-0 space-y-1 text-gray-800 dark:text-gray-200">
            {row.terms.length === 0 ? (
              <span className="text-gray-400">-</span>
            ) : (
              row.terms.map((term, i) => (
                <div key={i}>
                  <TermView projectId={projectId} term={term} index={index} predicate={row.path} />
                </div>
              ))
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
