'use client';

import { useTranslations } from 'use-intl';
import { Link } from '@/i18n/routing';
import type { RdfTerm } from '@/lib/rdf/terms';
import { useAdvancedMode } from '@/lib/ui/advanced-mode';
import { predicateLabel } from '@/lib/ui/glossary';
import type { Profile } from '@/types/activity';
import type { ResourceIndex } from './lib/api';
import type { ApiResource } from './lib/types';
import type { FieldDef, FormRows, RowError } from './lib/fields';
import { compactIri, resourceLabel, termLabel } from './lib/labels';
import BibliographyLookup, { hasBibliographyFields } from './BibliographyLookup';
import FieldInput from './FieldInput';
import { useFormLocale } from './forms/hooks';
import { NoticeBox } from './ui';

type Props = {
  projectId: string;
  profile: Profile | null;
  fields: FieldDef[];
  rows: FormRows;
  onChange: (rows: FormRows) => void;
  errors: RowError[];
  index: ResourceIndex;
  /** A record was registered from a link field. */
  onCreated?: (resource: ApiResource) => void;
  /** A field was edited (its earlier errors can be dropped). */
  onFieldEdited?: (path: string) => void;
  /** Predicates on the resource that the form does not cover. */
  extras?: Array<[string, RdfTerm[]]>;
  /**
   * Where 「標準の入力項目を入れる」 leads when the kind has no form setting.
   * Pass it only on screens for people who can change the project (create / edit).
   */
  profileSettingsHref?: string;
};

/** Profile-driven inputs + read-only list of predicates outside the profile. */
export default function ResourceFields({ projectId, profile, fields, rows, onChange, errors, index, onCreated, onFieldEdited, extras = [], profileSettingsHref }: Props) {
  const t = useTranslations('FormsCommon');
  const tLink = useTranslations('FormsLink');
  const locale = useFormLocale();
  const { advanced } = useAdvancedMode();
  const known = new Set(fields.map((f) => f.path));
  const general = errors.filter((e) => !known.has(e.path));
  const baseFields = fields.filter((f) => f.source === 'base');
  const profileFields = fields.filter((f) => f.source === 'profile');

  const renderField = (f: FieldDef) => (
    <FieldInput
      key={f.path}
      projectId={projectId}
      field={f}
      rows={rows[f.path] ?? []}
      onChange={(next) => {
        onChange({ ...rows, [f.path]: next });
        onFieldEdited?.(f.path);
      }}
      errors={errors.filter((e) => e.path === f.path)}
      index={index}
      onCreated={onCreated}
    />
  );

  const valueText = (term: RdfTerm) => {
    if (term.type === 'uri') {
      const linked = index.byUri.get(term.value);
      if (linked) return advanced ? `${resourceLabel(linked)}（${term.value}）` : resourceLabel(linked);
      if (!advanced) return tLink('external');
    }
    return advanced || term.type !== 'literal' ? termLabel(term) : term.value;
  };

  return (
    <div className="space-y-8">
      {general.length > 0 && (
        <NoticeBox tone="warn">
          {[...new Set(general.map((e) => e.message))].map((m, i) => (
            <p key={i}>{m}</p>
          ))}
        </NoticeBox>
      )}

      {!profile && profileSettingsHref && (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t('noProfile')}{' '}
          <Link href={profileSettingsHref} className="inline-flex items-center min-h-11 text-blue-700 dark:text-blue-400 underline">
            {t('installStandard')}
          </Link>
        </p>
      )}

      {hasBibliographyFields(fields) && <BibliographyLookup fields={fields} rows={rows} onChange={onChange} />}

      {baseFields.length > 0 && (
        <section className="space-y-6">
          {profileFields.length > 0 && <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{t('sectionBasic')}</h2>}
          {baseFields.map(renderField)}
        </section>
      )}

      {profileFields.length > 0 && (
        <section className="space-y-6">
          {baseFields.length > 0 && (
            <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{(advanced && profile?.label) || t('sectionProfile')}</h2>
          )}
          {profileFields.map(renderField)}
        </section>
      )}

      {extras.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{t('extrasTitle')}</h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">{t('extrasHint')}</p>
          <dl className="divide-y divide-gray-200 dark:divide-gray-700 border border-gray-200 dark:border-gray-700 rounded-lg">
            {extras.map(([predicate, terms]) => (
              <div key={predicate} className="px-4 py-2 grid md:grid-cols-3 gap-2 text-sm">
                <dt className="text-gray-700 dark:text-gray-300 break-all">
                  {predicateLabel(predicate, locale)}
                  {advanced && <code className="block text-xs text-gray-500">{compactIri(predicate)}</code>}
                </dt>
                <dd className="md:col-span-2 space-y-1">
                  {terms.map((term, i) => (
                    <div key={i} className="text-gray-800 dark:text-gray-200 break-all">
                      {valueText(term)}
                    </div>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
