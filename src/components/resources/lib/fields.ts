/**
 * Form model for the generic resource editor.
 *
 * Fields are keyed by the full predicate IRI (PropertyShape.path). Every field
 * holds a list of rows so multi-valued predicates keep all their values.
 */
import {
  DATE_DATATYPES,
  KNOWN_DATE_PREDICATES,
  XSD_DATE,
  XSD_DATETIME as XSD_DT,
  dateTextPredicate,
  formatReading,
  parseHistoricalDate,
  readingOfLiteral,
  textForValue,
  timeLexical,
  type DateErrorCode,
  type DateParseOk,
} from '@/lib/dates';
import { NS, XSD_DATETIME, localName, type Props, type RdfTerm } from '@/lib/rdf/terms';
import type { FieldValue, FieldValues } from '@/lib/store/form-values';
import { PREDICATE_TERMS, predicateLabel, type Locale } from '@/lib/ui/glossary';
import type { Profile, PropertyShape } from '@/types/activity';
import { SYSTEM_PREDICATES, compactIri } from './labels';
import type { EditableKind, FieldError } from './types';

export type Widget =
  | 'text'
  | 'textarea'
  | 'datetime'
  | 'date'
  | 'integer'
  | 'decimal'
  | 'boolean'
  | 'anyURI'
  | 'langString'
  | 'select'
  | 'iri';

export type FieldDef = {
  path: string;
  label: string;
  description?: string | null;
  widget: Widget;
  datatype: string | null;
  /** sh:class of linked resources (IRI fields). */
  class?: string | null;
  /** IRI is mandatory (sh:nodeKind sh:IRI or sh:class). Otherwise free text is kept as a literal. */
  strictIri: boolean;
  minCount: number;
  maxCount: number | null;
  /** sh:in choices (select widget). */
  options?: string[];
  source: 'profile' | 'base';
};

/**
 * One input row.
 * - `value`: what the user typed. Date rows hold the date as written (天保5年).
 * - `time` / `offset`: time of day (HH:MM) and its UTC offset for date-time rows.
 * - `lang`: language tag of text fields that accept one.
 * - `note`: stored datatype that is kept while the value is unchanged.
 * - `original`: the stored term, re-sent exactly while the row is unchanged.
 * - `raw`: legacy flag, no longer set.
 */
export type Row = {
  value: string;
  raw?: boolean;
  lang?: string;
  time?: string;
  offset?: string;
  note?: string;
  original?: { value: string; lang?: string; time?: string; offset?: string; term: RdfTerm };
};
export type FormRows = Record<string, Row[]>;

/** A validation message, tied to one row when known (client-side checks). */
export type RowError = FieldError & { row?: number };

/** next-intl style translator for messages built outside components. */
export type Translate = (key: string, values?: Record<string, string | number>) => string;

const XSD = NS.xsd;
const INTEGER_TYPES = ['integer', 'int', 'long', 'short', 'byte', 'nonNegativeInteger', 'positiveInteger'].map((t) => XSD + t);
const DECIMAL_TYPES = ['decimal', 'double', 'float'].map((t) => XSD + t);
const LONG_TEXT = /(description|comment|body|note|abstract|content|summary|text|memo)$/i;

export const RDFS_LABEL = `${NS.rdfs}label`;
export const SCHEMA_DESCRIPTION = `${NS.schema}description`;

/** Japan Standard Time, the default offset for times entered in the form. */
export const DEFAULT_OFFSET = '+09:00';

/** Text fields that can carry a language tag (rdf:langString, or free text outside any profile datatype). */
export const supportsLang = (f: Pick<FieldDef, 'widget' | 'datatype'>) =>
  f.widget === 'langString' || ((f.widget === 'text' || f.widget === 'textarea') && !f.datatype);

export const LANG_RE = /^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i;

export const isDateWidget = (f: Pick<FieldDef, 'widget'>) => f.widget === 'date' || f.widget === 'datetime';

export function widgetFor(shape: Pick<PropertyShape, 'path' | 'datatype' | 'nodeKind' | 'class' | 'maxCount' | 'in' | 'singleLine'>): Widget {
  const dt = shape.datatype;
  if (shape.in?.length && shape.nodeKind !== `${NS.sh}IRI` && !shape.class) return 'select';
  if (shape.nodeKind === `${NS.sh}IRI` || shape.class) return 'iri';
  if (!dt) return KNOWN_DATE_PREDICATES.has(shape.path) ? 'datetime' : 'iri';
  if (dt === XSD_DATETIME || dt === `${XSD}dateTimeStamp`) return 'datetime';
  if (DATE_DATATYPES.has(dt)) return 'date';
  if (INTEGER_TYPES.includes(dt)) return 'integer';
  if (DECIMAL_TYPES.includes(dt)) return 'decimal';
  if (dt === `${XSD}boolean`) return 'boolean';
  if (dt === `${XSD}anyURI`) return 'anyURI';
  if (dt === `${NS.rdf}langString`) return 'langString';
  if (shape.singleLine === false) return 'textarea';
  if (shape.singleLine === true) return 'text';
  return LONG_TEXT.test(localName(shape.path)) ? 'textarea' : 'text';
}

function fromShape(s: PropertyShape, locale: Locale): FieldDef {
  return {
    path: s.path,
    // English screens name glossary fields in English (same rule as the detail page, fieldLabel);
    // the project's own fields keep the name it gave them.
    label: locale === 'en' ? (PREDICATE_TERMS[s.path]?.en ?? predicateLabel(s.path, locale, s.name || null)) : predicateLabel(s.path, locale, s.name || null),
    description: s.description,
    widget: widgetFor(s),
    datatype: s.datatype,
    class: s.class,
    strictIri: s.nodeKind === `${NS.sh}IRI` || !!s.class,
    minCount: s.minCount ?? 0,
    maxCount: s.maxCount,
    ...(s.in?.length ? { options: s.in } : {}),
    source: 'profile',
  };
}

function base(path: string, widget: Widget, datatype: string | null, locale: Locale, minCount = 0): FieldDef {
  return { path, label: predicateLabel(path, locale), widget, datatype, strictIri: false, minCount, maxCount: 1, source: 'base' };
}

/**
 * Profile fields, plus basic fields the profile does not cover (title — required —
 * and description always; start/end date for activities when there is no profile).
 */
export function buildFields(profile: Profile | null, kind: EditableKind, locale: Locale = 'ja'): FieldDef[] {
  const fields = (profile?.properties ?? []).map((s) => fromShape(s, locale));
  const has = (p: string) => fields.some((f) => f.path === p);
  const extra: FieldDef[] = [];
  if (!has(RDFS_LABEL)) extra.push(base(RDFS_LABEL, 'text', null, locale, 1));
  if (!has(SCHEMA_DESCRIPTION)) extra.push(base(SCHEMA_DESCRIPTION, 'textarea', null, locale));
  if (!profile && kind === 'activity') {
    extra.push(base(`${NS.prov}startedAtTime`, 'datetime', XSD_DATETIME, locale));
    extra.push(base(`${NS.prov}endedAtTime`, 'datetime', XSD_DATETIME, locale));
  }
  return [...extra, ...fields];
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');

/** UTC offset of this browser now, e.g. "-07:00". */
export function browserOffset(at = new Date()): string {
  const m = -at.getTimezoneOffset();
  const sign = m >= 0 ? '+' : '-';
  return `${sign}${pad(Math.floor(Math.abs(m) / 60))}:${pad(Math.abs(m) % 60)}`;
}

/** Stored date literal (and the written texts of its predicate) -> row. */
function dateTermToRow(t: RdfTerm, texts: string[], locale: Locale): Row {
  if (t.type !== 'literal') return { value: t.value };
  const reading = readingOfLiteral(t.value, t.datatype);
  if (!reading) return { value: t.value };
  const text = textForValue(t.value, texts);
  const row: Row = { value: text ?? formatReading(reading, locale, { withTime: false }) };
  if (reading.kind === 'point' && reading.time) {
    const { h, min, s } = reading.time;
    row.time = `${pad(h)}:${pad(min)}${s ? `:${pad(s)}` : ''}`;
    row.offset = reading.time.offset;
  }
  return row;
}

export type DateRowResult =
  | { state: 'empty' }
  | { state: 'ok'; parsed: DateParseOk; value: string; datatype: string }
  | { state: 'error'; code: DateErrorCode; params?: Record<string, string | number> };

/** Interpret a date row (text + optional time). */
export function interpretDateRow(row: Row): DateRowResult {
  const parsed = parseHistoricalDate(row.value);
  if (!parsed) return row.time ? { state: 'error', code: 'timeNeedsDay' } : { state: 'empty' };
  if (!parsed.ok) return { state: 'error', code: parsed.error, params: parsed.params };
  const time = row.time?.trim();
  if (!time) return { state: 'ok', parsed, value: parsed.value, datatype: parsed.datatype };
  const r = parsed.reading;
  if (r.kind !== 'point' || r.time || parsed.datatype !== XSD_DATE) return { state: 'error', code: 'timeNeedsDay' };
  const tm = time.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!tm) return { state: 'error', code: 'unreadable' };
  const lex = timeLexical({ h: Number(tm[1]), min: Number(tm[2]), s: tm[3] ? Number(tm[3]) : 0, offset: row.offset ?? DEFAULT_OFFSET });
  return { state: 'ok', parsed, value: `${parsed.value}T${lex}`, datatype: XSD_DT };
}

// ---------------------------------------------------------------------------
// props <-> rows
// ---------------------------------------------------------------------------

function termNote(t: RdfTerm, field: FieldDef): string | undefined {
  if (t.type === 'bnode') return 'bnode';
  if (t.type !== 'literal') return undefined;
  if (t['xml:lang']) return supportsLang(field) ? undefined : `@${t['xml:lang']}`;
  if (isDateWidget(field) && t.datatype && DATE_DATATYPES.has(t.datatype)) return undefined;
  if (t.datatype && t.datatype !== field.datatype) return compactIri(t.datatype);
  return undefined;
}

export function termToRow(t: RdfTerm, field: FieldDef, props: Props = {}, locale: Locale = 'ja'): Row {
  const note = termNote(t, field);
  const lang = t.type === 'literal' && t['xml:lang'] && supportsLang(field) ? t['xml:lang'] : undefined;
  const row: Row = isDateWidget(field)
    ? dateTermToRow(t, (props[dateTextPredicate(field.path)] ?? []).map((x) => x.value), locale)
    : { value: t.value };
  return {
    ...row,
    ...(note ? { note } : {}),
    ...(lang ? { lang } : {}),
    original: { value: row.value, lang, time: row.time, offset: row.offset, term: t },
  };
}

export function emptyRow(): Row {
  return { value: '' };
}

export function rowsFromProps(fields: FieldDef[], props: Props, locale: Locale = 'ja'): FormRows {
  const rows: FormRows = {};
  for (const f of fields) {
    const terms = props[f.path] ?? [];
    rows[f.path] = terms.length ? terms.map((t) => termToRow(t, f, props, locale)) : [emptyRow()];
  }
  return rows;
}

export function emptyRows(fields: FieldDef[]): FormRows {
  return Object.fromEntries(fields.map((f) => [f.path, [emptyRow()]]));
}

/** Predicates on the resource that no form field covers (preserved as-is on save). */
export function extraPredicates(fields: FieldDef[], props: Props): Array<[string, RdfTerm[]]> {
  const covered = new Set(fields.map((f) => f.path));
  fields.filter(isDateWidget).forEach((f) => covered.add(dateTextPredicate(f.path)));
  return Object.entries(props).filter(([p]) => !covered.has(p) && !SYSTEM_PREDICATES.has(p));
}

function rowsKey(rows: Row[] | undefined): string {
  return JSON.stringify(
    (rows ?? []).filter((r) => r.value.trim() || r.time?.trim()).map((r) => [r.value.trim(), r.lang?.trim() ?? '', r.time?.trim() ?? '', r.time ? (r.offset ?? '') : ''])
  );
}

export function changedPaths(fields: FieldDef[], initial: FormRows, current: FormRows): string[] {
  return fields.filter((f) => rowsKey(initial[f.path]) !== rowsKey(current[f.path])).map((f) => f.path);
}

const isFilled = (r: Row) => r.value.trim() !== '' || !!r.time?.trim();

function unchanged(field: FieldDef, row: Row): boolean {
  const o = row.original;
  if (!o || o.term.type === 'bnode') return false;
  const lang = supportsLang(field) ? row.lang?.trim() || undefined : undefined;
  if (o.value !== row.value || (o.lang ?? undefined) !== lang) return false;
  if (isDateWidget(field)) return (o.time ?? '') === (row.time ?? '') && (!row.time || (o.offset ?? '') === (row.offset ?? ''));
  return true;
}

/**
 * One value for the API. Unchanged rows re-send the stored term exactly; dates are
 * sent as normalized typed values; language-tagged text keeps its tag. Everything
 * else is a plain string that the server interprets through the profile.
 */
export function rowToFieldValue(field: FieldDef, row: Row): FieldValue {
  const value = row.value.trim();
  const lang = supportsLang(field) ? row.lang?.trim() || undefined : undefined;
  if (unchanged(field, row)) {
    const t = row.original!.term;
    if (t.type === 'uri') return { value: t.value, type: 'uri' };
    return { value: t.value, type: 'literal', ...(t.type === 'literal' && t.datatype ? { datatype: t.datatype } : {}), ...(t.type === 'literal' && t['xml:lang'] ? { lang: t['xml:lang'] } : {}) };
  }
  if (lang) return { value, type: 'literal', lang };
  if (isDateWidget(field)) {
    const r = interpretDateRow(row);
    if (r.state === 'ok') return { value: r.value, type: 'literal', datatype: r.datatype };
  }
  return value;
}

/** Written texts to keep for a date field (see src/lib/dates). */
function dateTexts(field: FieldDef, rows: Row[]): string[] {
  const texts: string[] = [];
  for (const row of rows.filter(isFilled)) {
    const r = interpretDateRow(row);
    if (r.state === 'ok' && r.parsed.keepText) texts.push(r.parsed.text);
  }
  return [...new Set(texts)];
}

/** Lexical form of a value (for messages). */
export const fieldValueText = (v: FieldValue) => (typeof v === 'string' ? v : v.lang ? `${v.value} @${v.lang}` : v.value);

/** `values` payload for the API. `paths` limits it to those predicates (edit = changed only). */
export function toValues(fields: FieldDef[], rows: FormRows, paths?: string[]): FieldValues {
  const values: FieldValues = {};
  for (const f of fields) {
    if (paths && !paths.includes(f.path)) continue;
    const filled = (rows[f.path] ?? []).filter(isFilled);
    const list = filled.map((r) => rowToFieldValue(f, r));
    if (paths || list.length) values[f.path] = list;
    if (isDateWidget(f)) {
      const texts = dateTexts(f, filled);
      if (paths || texts.length) values[dateTextPredicate(f.path)] = texts;
    }
  }
  return values;
}

// ---------------------------------------------------------------------------
// Client-side validation (mirrors form-values.ts so errors show before a round trip)
// ---------------------------------------------------------------------------

const IRI_RE = /^[a-z][a-z0-9+.-]*:[^\s<>"{}|\\^`]*$/i;
export const isIri = (v: string) => IRI_RE.test(v);

/** Values the link field shows as a linked record rather than as text. */
export const looksLikeIri = (v: string) => /^(https?|urn):/i.test(v.trim());

/**
 * Checks rows. `t` is the `FormsErrors` translator. Each problem is reported once,
 * tied to its row when there is one.
 */
export function validateRows(fields: FieldDef[], rows: FormRows, t: Translate, opts: { requiredFor?: string[] } = {}): RowError[] {
  const errors: RowError[] = [];
  for (const f of fields) {
    const all = rows[f.path] ?? [];
    const filled = all.filter(isFilled);
    const checkRequired = !opts.requiredFor || opts.requiredFor.includes(f.path);
    const label = f.label;
    const push = (message: string, row?: number) => errors.push({ path: f.path, message, ...(row !== undefined ? { row } : {}) });
    if (checkRequired && f.minCount && filled.length < f.minCount) push(t('required', { label }), all.length ? 0 : undefined);
    if (f.maxCount && filled.length > f.maxCount) push(t('maxCount', { label, max: f.maxCount }));
    all.forEach((r, i) => {
      if (!isFilled(r)) return;
      const v = r.value.trim();
      if (unchanged(f, r)) return;
      if (f.widget === 'iri' && f.strictIri && !isIri(v)) push(t('link', { label, value: v }), i);
      else if (f.widget === 'anyURI' && !isIri(v)) push(t('uri', { label, value: v }), i);
      else if (f.widget === 'integer' && !/^[+-]?\d+$/.test(v)) push(t('integer', { label, value: v }), i);
      else if (f.widget === 'decimal' && (v === '' || Number.isNaN(Number(v)))) push(t('decimal', { label, value: v }), i);
      else if (f.widget === 'boolean' && !['true', 'false', '1', '0'].includes(v)) push(t('boolean', { label }), i);
      else if (r.lang?.trim() && supportsLang(f) && !LANG_RE.test(r.lang.trim())) push(t('lang', { label, value: r.lang }), i);
      else if (isDateWidget(f)) {
        const res = interpretDateRow(r);
        if (res.state === 'error') push(t(`date.${res.code}`, { label, value: v, ...(res.params ?? {}) }), i);
      }
    });
  }
  return errors;
}

/** Stable DOM id of a field row's input (used by the error summary). */
export const fieldInputId = (path: string, row = 0) => `field-${path}-${row}`;


// ---------------------------------------------------------------------------
// Merging with a newer saved version (409; see src/lib/store/merge-values.ts)
// ---------------------------------------------------------------------------

/** The written text a date row keeps (天保5年), or '' when the normalized value says it all. */
function keptDateText(text: string): string {
  const parsed = parseHistoricalDate(text);
  return parsed?.ok && parsed.keepText ? parsed.text : '';
}

/**
 * Identity of a row's value for merging: what would be stored, not how it is
 * typed. A date is its normalized value plus the written text it keeps
 * (「2026/9/10」 = 「2026-09-10」, but 「天保5年」 ≠ 「1834」); text carries its
 * language tag; IRIs and other values are their trimmed text.
 */
export function rowMergeKey(field: FieldDef, row: Row): string {
  const lang = supportsLang(field) ? (row.lang?.trim().toLowerCase() ?? '') : '';
  if (unchanged(field, row)) {
    const t = row.original!.term;
    const dt = t.type === 'literal' && t.datatype && DATE_DATATYPES.has(t.datatype) ? t.datatype : '';
    return JSON.stringify([t.value, dt, lang, isDateWidget(field) && dt ? keptDateText(row.value) : '']);
  }
  if (isDateWidget(field)) {
    const r = interpretDateRow(row);
    if (r.state === 'ok') return JSON.stringify([r.value, r.datatype, '', r.parsed.keepText ? r.parsed.text : '']);
  }
  return JSON.stringify([row.value.trim(), '', lang, '']);
}

/** Merge options for form rows of `fields` (empty rows do not count). */
export function rowMergeOptions(fields: FieldDef[]) {
  const byPath = new Map(fields.map((f) => [f.path, f]));
  return {
    key: (row: Row, path: string) => {
      const f = byPath.get(path);
      return f ? rowMergeKey(f, row) : JSON.stringify([row.value.trim()]);
    },
    isEmpty: (row: Row) => !isFilled(row),
  };
}

/** Rows to put in the form for a merged field (always at least one input row). */
export const mergedRows = (rows: Row[]): Row[] => {
  const filled = rows.filter(isFilled);
  return filled.length ? filled : [emptyRow()];
};

/** A field holds several values (「両方を残す」 is offered). */
export const isMultiValued = (f: Pick<FieldDef, 'maxCount'>) => f.maxCount === null || f.maxCount === undefined || f.maxCount > 1;

/** Filled rows of a field, for showing a side of a conflict. */
export const filledRows = (rows: Row[] | undefined): Row[] => (rows ?? []).filter(isFilled);
