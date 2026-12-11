'use client';

import { useLocale, useTranslations } from 'use-intl';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { CLASS_TERMS, ENTITY_GROUP_TERMS, classLabel, kindLabel, type Locale } from '@/lib/ui/glossary';
import type { ImportResponse, PreviewSubject } from '@/lib/import/batches';

export type { ImportResponse, PreviewSubject };

const RECORD_KINDS = ['activity', 'entity', 'agent'];
const localName = (u: string) => u.split(/[/#]/).pop() || u;

function kindText(s: PreviewSubject, locale: Locale) {
  const known = s.types.find((t) => CLASS_TERMS[t]);
  return known ? classLabel(known, locale) : kindLabel(s.kind, locale, true);
}

function SubjectList({ title, items, more }: { title: string; items: PreviewSubject[]; more: number }) {
  const t = useTranslations('SettingsImport');
  const locale = useLocale() as Locale;
  const { advanced } = useAdvancedMode();
  if (items.length === 0) return null;
  return (
    <div className="mt-4">
      <h3 className="font-semibold text-gray-800 dark:text-gray-200 mb-2">{title}</h3>
      <ul className="divide-y divide-gray-100 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg max-h-72 overflow-y-auto">
        {items.map((s) => (
          <li key={s.uri} className="px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-200">{kindText(s, locale)}</span>
              <span className="font-medium text-gray-900 dark:text-gray-100 break-words">{s.label || t('noTitle')}</span>
              {s.restored && <span className="text-sm text-amber-800 dark:text-amber-300">{t('restoredNote')}</span>}
            </div>
            {advanced && (
              <div className="text-xs text-gray-600 dark:text-gray-400 break-all">
                +{s.addedTriples} triples — {s.types.map(localName).join(', ')} — <code>{s.uri}</code>
              </div>
            )}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">{t('more', { count: more })}</p>}
    </div>
  );
}

/** What an import would change, in plain words. */
export default function ImportPreview({ data }: { data: ImportResponse }) {
  const t = useTranslations('SettingsImport');
  const locale = useLocale() as Locale;
  const { advanced } = useAdvancedMode();
  const { stats, preview, input } = data;
  // Places and attached files are entities in PROV, but are counted apart from 史料・成果物 (as on the dashboard).
  const groups = preview.entityGroups;
  const records = RECORD_KINDS.flatMap((k) =>
    k === 'entity' && groups
      ? (['source', 'place', 'file'] as const).map((g) => [ENTITY_GROUP_TERMS[g][locale], groups[g]] as const)
      : [[kindLabel(k, locale), preview.byKind[k]] as const]
  ).filter(([, c]) => c && c.created + c.updated + c.unchanged > 0);
  const settings = Object.entries(preview.byKind)
    .filter(([k]) => !RECORD_KINDS.includes(k))
    .reduce((n, [, c]) => n + c.created + c.updated, 0);

  return (
    <div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
        {[
          [t('created'), stats.created],
          [t('updated'), stats.updated],
          [t('unchanged'), stats.unchanged],
        ].map(([label, n]) => (
          <div key={label} className="p-3 rounded-lg bg-gray-50 dark:bg-gray-900">
            <div className="text-2xl font-bold text-gray-800 dark:text-gray-100">{Number(n).toLocaleString()}</div>
            <div className="text-sm text-gray-700 dark:text-gray-300">{label}</div>
          </div>
        ))}
      </div>

      {records.length > 0 && (
        <ul className="mt-4 space-y-1 text-gray-800 dark:text-gray-200">
          {records.map(([kind, c]) => (
            <li key={kind}>{t('byKind', { kind, created: c!.created, updated: c!.updated })}</li>
          ))}
        </ul>
      )}
      {settings > 0 && <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{t('settingsChanged', { count: settings })}</p>}
      {stats.reclassified > 0 && <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{t('reclassified', { count: stats.reclassified })}</p>}
      {advanced && (
        <p className="text-xs text-gray-600 dark:text-gray-400 mt-2">
          input: {input.subjects} subjects / {input.triples} triples ・ +{preview.addedTriples} triples ・ {data.graphUri}
        </p>
      )}

      <SubjectList title={t('createdList')} items={preview.created} more={preview.truncated.created} />
      <SubjectList title={t('updatedList')} items={preview.updated} more={preview.truncated.updated} />
    </div>
  );
}
