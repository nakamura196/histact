/**
 * The one place that decides what things are called on screen (ja / en).
 *
 * Class and predicate names come from the ontology overlay
 * (ontology/histact-overlay.ttl → src/lib/ontology); see docs/ontology/README.md.
 * Source of the words: docs/usability/2026-09-evaluation.md §用語の置き換え表. Researcher
 * screens must use these words; internal names (prov:used, IRIs) are shown
 * only in 詳しい表示 (see src/lib/ui/advanced-mode.tsx).
 *
 * Client-safe: no server imports.
 */
import { localName } from '@/lib/rdf/terms';
import { ONTOLOGY_CLASSES, ONTOLOGY_PROPERTIES, chooserGroups } from '@/lib/ontology';

export type Locale = 'ja' | 'en';
export type Term = { ja: string; en: string; hint?: { ja: string; en: string } };

/** Resource kinds (ResourceKind in prisma). `one` = a single record of that kind. */
export const KIND_TERMS: Record<string, Term & { one: Term }> = {
  activity: { ja: '作業の記録', en: 'Work records', one: { ja: '作業', en: 'Work' } },
  entity: { ja: '史料・成果物', en: 'Sources & outputs', one: { ja: '史料・成果物', en: 'Source / output' } },
  agent: { ja: '人・組織', en: 'People & organizations', one: { ja: '人・組織', en: 'Person / organization' } },
  profile: { ja: '入力項目の設定', en: 'Form settings', one: { ja: '入力項目の設定', en: 'Form setting' } },
  schema: { ja: '語彙', en: 'Vocabulary', one: { ja: '語彙', en: 'Vocabulary term' } },
  other: { ja: 'その他', en: 'Other', one: { ja: 'その他', en: 'Other' } },
};

/** Groups of 史料・成果物 records for counts and lists (entityGroup in src/lib/store/classify.ts). */
export const ENTITY_GROUP_TERMS: Record<'source' | 'place' | 'file', Term> = {
  source: { ja: '史料・成果物', en: 'Sources & outputs' },
  place: { ja: '場所・所蔵機関', en: 'Places & institutions' },
  file: { ja: '添付ファイル', en: 'Attached files' },
};

/** A glossary entry from the ontology's skos:prefLabel (and skos:definition as the hint). */
function termOf(t: { iri: string; label?: { ja?: string; en?: string }; hint?: { ja?: string; en?: string } }): Term | null {
  const ja = t.label?.ja ?? t.label?.en;
  if (!ja) return null;
  const term: Term = { ja, en: t.label?.en ?? localName(t.iri) };
  if (t.hint?.ja || t.hint?.en) term.hint = { ja: t.hint.ja ?? t.hint.en!, en: t.hint.en ?? t.hint.ja! };
  return term;
}

function glossaryOf(items: ReadonlyArray<Parameters<typeof termOf>[0]>): Record<string, Term> {
  const out: Record<string, Term> = {};
  for (const item of items) {
    const term = termOf(item);
    if (term) out[item.iri] = term;
  }
  return out;
}

/**
 * Classes ("記録の種類"): skos:prefLabel / skos:definition in
 * ontology/histact-overlay.ttl, compiled into src/lib/ontology/generated.ts.
 */
export const CLASS_TERMS: Record<string, Term> = glossaryOf(ONTOLOGY_CLASSES);

/**
 * How the kinds of record are grouped on the kind chooser cards
 * (histact:chooserGroup / histact:chooserOrder). The Excel template offers the
 * same kinds (in this order), so both say the same words.
 */
export const KIND_GROUPS: Record<'activity' | 'entity' | 'agent', Array<{ key: string; classes: string[] }>> = chooserGroups();

/** Predicates ("項目" / "つながり方"): skos:prefLabel in ontology/histact-overlay.ttl. */
export const PREDICATE_TERMS: Record<string, Term> = glossaryOf(ONTOLOGY_PROPERTIES);

/**
 * Periods for the timeline's period chooser (year ranges are inclusive start,
 * exclusive end). Rough, historian-facing groupings, not an era table.
 */
export const PERIOD_TERMS: Array<Term & { from: number; to: number }> = [
  // Years are astronomical (0 = 1 BC), as in src/lib/dates.
  { ja: '紀元前', en: 'BC', from: -Infinity, to: 1 },
  { ja: '江戸時代より前', en: 'Before the Edo period', from: 1, to: 1603 },
  { ja: '江戸時代', en: 'Edo period', from: 1603, to: 1868 },
  { ja: '近代', en: 'Modern era', from: 1868, to: 1945 },
  { ja: '現代', en: 'Present day', from: 1945, to: Infinity },
];

/** Name for the paired "written text" of a date field (see src/lib/dates: hisrepo:<field>Text). */
export const DATE_TEXT_TERM: Term = { ja: '書かれたとおりの日付', en: 'Date as written' };

/** Everyday words that replace technical ones across the UI. */
export const UI_TERMS = {
  record: { ja: '記録', en: 'record' },
  kindOfRecord: { ja: '記録の種類', en: 'Kind of record' },
  identifier: { ja: '固有番号', en: 'Identifier' },
  connections: { ja: 'つながり', en: 'Connections' },
  connectionHeaders: { ja: ['記録', 'つながり方', '相手'], en: ['Record', 'Connection', 'Linked to'] },
  noConnections: { ja: 'この記録とつながっている記録はまだありません', en: 'No connected records yet' },
  formSettings: { ja: '入力項目の設定', en: 'Form settings' },
  importData: { ja: 'データの取り込み', en: 'Import data' },
  exportData: { ja: 'データの書き出し', en: 'Export data' },
  importExcel: { ja: 'Excel から取り込む', en: 'Import from Excel' },
  trash: { ja: '削除した記録', en: 'Deleted records' },
  advancedView: { ja: '詳しい表示', en: 'Detailed view' },
  advancedViewHint: { ja: 'データの識別子や内部名も表示します', en: 'Also show identifiers and internal names' },
  noRecordsOfKind: { ja: 'まだ記録のない種類', en: 'Kinds without records yet' },
  version: { ja: (n: number) => `第 ${n} 版`, en: (n: number) => `Version ${n}` },
  byUser: { ja: (name: string) => `${name} さんが`, en: (name: string) => `by ${name}` },
  restoreSaved: { ja: '保存済みの内容に戻す（入力は消えます）', en: 'Revert to saved (discards your input)' },
  refresh: { ja: '最新の状態にする', en: 'Refresh' },
  required: { ja: '必ず入れる', en: 'Required' },
  multiple: { ja: '複数入れられる', en: 'Allows several' },
  // Navigation / browse (added by feat/ux-terms)
  researchRecords: { ja: '研究の記録', en: 'Research records' },
  browseByKind: { ja: '種類別の一覧', en: 'Lists by kind' },
  timeline: { ja: '年表', en: 'Timeline' },
  structure: { ja: '研究の構造', en: 'Research structure' },
  period: { ja: '期間', en: 'Period' },
  search: { ja: '検索', en: 'Search' },
  files: { ja: 'ファイル', en: 'Files' },
  rdmFiles: { ja: 'ファイル（GakuNin RDM）', en: 'Files (GakuNin RDM)' },
  developer: { ja: '開発者向け', en: 'For developers' },
  vocabulary: { ja: '語彙・設定', en: 'Vocabulary & settings' },
  myProjects: { ja: '参加しているプロジェクト', en: 'Your projects' },
  count: { ja: (n: number) => `${n} 件`, en: (n: number) => `${n} ${n === 1 ? 'record' : 'records'}` },
  matchedIn: { ja: (field: string) => `${field}に一致`, en: (field: string) => `Matched in ${field.toLowerCase()}` },
} as const;

const pick = (t: Term | undefined, locale: Locale) => (t ? t[locale] : undefined);

export function kindLabel(kind: string, locale: Locale = 'ja', one = false): string {
  const t = KIND_TERMS[kind];
  return t ? (one ? t.one[locale] : t[locale]) : kind;
}

/** Glossary name, else the project's own rdfs:label, else the local name. */
export function classLabel(uri: string, locale: Locale = 'ja', projectLabel?: string | null): string {
  return pick(CLASS_TERMS[uri], locale) ?? projectLabel ?? localName(uri);
}

export function classHint(uri: string, locale: Locale = 'ja'): string | undefined {
  return CLASS_TERMS[uri]?.hint?.[locale];
}

/** Profile field name (sh:name) wins over the glossary so each project keeps its own wording. */
export function predicateLabel(uri: string, locale: Locale = 'ja', fieldName?: string | null): string {
  return fieldName ?? pick(PREDICATE_TERMS[uri], locale) ?? localName(uri);
}

/** next-intl locale string -> glossary locale (anything but "en" is Japanese). */
export const asLocale = (locale: string | null | undefined): Locale => (locale === 'en' ? 'en' : 'ja');
