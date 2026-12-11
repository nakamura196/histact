/**
 * Historical dates: parsing (parse.ts), era table (eras.ts), on-screen
 * readings and the storage rule for the original text.
 *
 * Storage rule (docs/design/architecture.md 「歴史的な日付の持ち方」):
 *   <record> prov:startedAtTime "1834"^^xsd:gYear ;
 *            hisrepo:startedAtTimeText "天保5年" .
 * The date predicate holds the normalized typed literal. When the written text
 * says more (era, 頃, 年間 …) it is kept under `dateTextPredicate(predicate)`.
 * Texts are paired with values by parsing them again, so several values of one
 * predicate stay matched regardless of order.
 */
import { DATE_PROPERTIES } from '../ontology';
import { EDTF_DATATYPE, bcNumber, parseHistoricalDate, pointLexical, readingOfLiteral, type Point, type Reading } from './parse';

export * from './parse';
export { ERAS, PERIODS, GREGORIAN_FROM_YEAR, findEra, eraLength } from './eras';

/**
 * Predicates treated as dates even without a profile datatype
 * (histact:isDate in ontology/histact-overlay.ttl, see src/lib/ontology).
 */
export const KNOWN_DATE_PREDICATES: ReadonlySet<string> = new Set(DATE_PROPERTIES.map((d) => d.uri));

const TEXT_SUFFIX = 'Text';

/**
 * Where the written text of a date is kept.
 *
 * - The well-known date properties (KNOWN_DATE_PREDICATES) pair with a fixed
 *   set of HisRePO properties, e.g. prov:startedAtTime → hisrepo:startedAtTimeText.
 *   These are proposed for HisRePO.ttl in ontology/proposals/hisrepo-date-text-properties.ttl
 *   (`skos:related` names the date property).
 * - Any other date property (e.g. a project's own field
 *   …/nodes/<id>/terms/field-3) pairs with `<that IRI>Text` in its own
 *   namespace, so HistAct never invents new names inside HisRePO.
 */
export const HISREPO_DATE_TEXT_PROPERTIES: ReadonlyMap<string, string> = new Map(
  DATE_PROPERTIES.filter((d) => d.textProperty).map((d) => [d.uri, d.textProperty!])
);
const HISREPO_TEXT_SET = new Set(HISREPO_DATE_TEXT_PROPERTIES.values());

export function dateTextPredicate(predicate: string): string {
  return HISREPO_DATE_TEXT_PROPERTIES.get(predicate) ?? `${predicate}${TEXT_SUFFIX}`;
}

/** True for the paired "written text" properties (for screens that list predicates). */
export function isDateTextPredicate(predicate: string): boolean {
  if (HISREPO_TEXT_SET.has(predicate)) return true;
  return predicate.endsWith(TEXT_SUFFIX) && /\/terms\/[^/#]+Text$/.test(predicate);
}

/**
 * The written text of one stored date value, read from a record's props:
 * the text that parses to the value, or the only text when there is one value.
 */
export function writtenDateText(
  props: Record<string, Array<{ value: string }> | undefined>,
  predicate: string,
  value: string | null | undefined
): string | undefined {
  if (!value) return undefined;
  const texts = (props[dateTextPredicate(predicate)] ?? []).map((t) => t.value);
  if (!texts.length) return undefined;
  return textForValue(value, texts) ?? ((props[predicate] ?? []).length <= 1 && texts.length === 1 ? texts[0] : undefined);
}

/** The date property a written-text property belongs to (hisrepo:startedAtTimeText → prov:startedAtTime), or null. */
export function datePredicateOfText(predicate: string): string | null {
  for (const [date, text] of HISREPO_DATE_TEXT_PROPERTIES) if (text === predicate) return date;
  return isDateTextPredicate(predicate) ? predicate.slice(0, -TEXT_SUFFIX.length) : null;
}

/** The written text (if any) that belongs to a stored date value. */
export function textForValue(value: string, texts: string[]): string | undefined {
  return texts.find((t) => {
    const parsed = parseHistoricalDate(t);
    return parsed?.ok && parsed.value === value;
  });
}

// ---------------------------------------------------------------------------
// Readings for the screen
// ---------------------------------------------------------------------------

export type DateLocale = 'ja' | 'en';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/**
 * `withAd`: write 後 / AD even for years from 100 (the end of a range that starts BC,
 * so 前50年〜後150年 is not read back as 前50年〜前150年).
 */
export function formatPoint(p: Point, locale: DateLocale, withAd = false): string {
  // EDTF "18XX" (1800–1899) is written back as is: 19世紀 now reads as 1801/1900.
  if (p.unspecified === 2) return pointLexical(p);
  if (locale === 'ja') {
    let s: string;
    if (p.unspecified === 1) s = `${p.y}年代`;
    else s = `${jaYear(p.y, withAd)}年${p.m ? `${p.m}月` : ''}${p.m && p.d ? `${p.d}日` : ''}`;
    return `${s}${p.approx ? '頃' : ''}${p.uncertain ? 'か' : ''}`;
  }
  // A month or day before AD 100 is written in the EDTF form (-0043-03-15), which reads back exactly.
  if (!p.unspecified && p.y < 100 && p.m) return pointLexical(p);
  let s: string;
  if (p.unspecified === 1) s = `${p.y}s`;
  else if (p.y <= 0) s = `${bcNumber(p.y)} BC`;
  else if (p.y < 100 || withAd) s = `AD ${p.y}`;
  else s = `${pad(p.y, 4)}${p.m ? `-${pad(p.m)}` : ''}${p.m && p.d ? `-${pad(p.d)}` : ''}`;
  return `${p.approx ? 'c. ' : ''}${s}${p.uncertain ? '?' : ''}`;
}

/** 前44 / 後14 / 794 (years 1–99 carry 後 so they are not read as a shortened year). */
export function jaYear(y: number, withAd = false): string {
  if (y <= 0) return `前${bcNumber(y)}`;
  return y < 100 || withAd ? `後${y}` : String(y);
}

/**
 * Human reading, e.g. 1834年頃 / 1830年〜1844年 / c. 1834. Readings can be typed
 * back into the date field and parse to the same value.
 */
export function formatReading(reading: Reading, locale: DateLocale, opts: { withTime?: boolean } = {}): string {
  if (reading.kind === 'unknown') return locale === 'ja' ? '不明' : 'unknown';
  if (reading.kind === 'interval') {
    const crosses = !!reading.start && !!reading.end && reading.start.y <= 0 && reading.end.y > 0;
    const a = reading.start ? formatPoint(reading.start, locale) : null;
    const b = reading.end ? formatPoint(reading.end, locale, crosses) : null;
    if (locale === 'ja') return a && b ? `${a}〜${b}` : a ? `${a}以降` : `${b}以前`;
    return a && b ? `${a}–${b}` : a ? `from ${a}` : `until ${b}`;
  }
  const base = formatPoint(reading.point, locale);
  if (!reading.time || opts.withTime === false) return base;
  return `${base} ${pad(reading.time.h)}:${pad(reading.time.min)}`;
}

/**
 * A string that sorts stored date literals in time order with a plain comparison
 * (the lexical forms do not: "-0099" < "-0043" as text, but 100 BC is earlier).
 * Intervals sort by their start (or end when open at the start); 不明 and
 * unreadable values sort last. The literal itself breaks ties (1830 before 1830/1844).
 */
export function dateSortKey(value: string | null | undefined): string {
  if (!value) return '';
  const v = value.trim();
  const reading = readingOfLiteral(v, undefined);
  if (!reading || reading.kind === 'unknown') return `~${v}`;
  const p = reading.kind === 'point' ? reading.point : (reading.start ?? reading.end);
  if (!p) return `~${v}`;
  return `${pad(p.y + 10000, 5)}-${pad(p.m ?? 0)}-${pad(p.d ?? 0)}|${v}`;
}

/** A UTC Date for any year, including 0–99 and BC (Date.UTC maps years 0–99 to 1900–1999). */
export function utcDate(y: number, m = 1, d = 1, h = 0, min = 0): Date {
  const date = new Date(Date.UTC(2000, 0, 1, h, min));
  date.setUTCFullYear(y, m - 1, d);
  return date;
}

/**
 * The instant a stored date literal starts or ends (for the timeline): 1834 → 1834-01-01 /
 * 1834-12-31, 1830/1844 → 1830-01-01 / 1844-12-31, -0043 → 44 BC. Null when it is not a date.
 */
export function dateEdge(value: string | null | undefined, edge: 'start' | 'end' = 'start'): Date | null {
  if (!value) return null;
  const reading = readingOfLiteral(value, undefined);
  if (reading && reading.kind !== 'unknown') {
    const point = reading.kind === 'point' ? reading.point : edge === 'start' ? (reading.start ?? reading.end) : (reading.end ?? reading.start);
    if (point) {
      const span = point.unspecified === 2 ? 100 : point.unspecified === 1 ? 10 : 1;
      const year = edge === 'end' && !point.m ? point.y + span - 1 : point.y;
      const month = point.m ?? (edge === 'end' ? 12 : 1);
      // Day 0 of the next month is the last day of this one.
      const day = point.d ?? (edge === 'end' ? utcDate(year, month + 1, 0).getUTCDate() : 1);
      const time = reading.kind === 'point' && reading.time ? reading.time : null;
      const d = utcDate(year, month, day, time?.h ?? 0, time?.min ?? 0);
      if (!isNaN(d.getTime())) return d;
    }
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

/** Compare two stored date literals in time order; empty values last. */
export function compareDates(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  const ka = dateSortKey(a);
  const kb = dateSortKey(b);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/** True when the literal can only be written with EDTF (not an XSD date type). */
export const isEdtf = (datatype: string | undefined) => datatype === EDTF_DATATYPE;

export { displayReading, formatDateForDisplay, formatDateWithText, formatYear } from './display';
export { formatTimestamp } from './timestamp';
