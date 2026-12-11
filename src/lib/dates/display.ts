/**
 * Stored date values as a historian reads them on screen (lists, detail, timeline).
 *
 *   "1834"^^xsd:gYear          → 1834年        / 1834
 *   "1834-05"^^xsd:gYearMonth  → 1834年5月     / May 1834
 *   "1834~"^^edtf              → 1834年頃      / c. 1834
 *   "1834?"^^edtf              → 1834年（推定） / 1834?
 *   "1830/1844"^^edtf          → 1830〜1844年  / 1830–1844
 *   "183X"^^edtf               → 1830年代      / 1830s
 *   "XXXX"^^edtf               → 不明          / unknown
 *   "-0043"^^xsd:gYear         → 前44年        / 44 BC        (astronomical year: 1 BC = 0000)
 *   "0014"^^xsd:gYear          → 後14年        / AD 14
 *   "-0026/0014"^^edtf         → 前27年〜後14年 / 27 BC–AD 14
 *   "0134~/0166~"^^edtf        → 134年頃〜166年頃 / c. 134–c. 166 (the text 2世紀中頃 is kept beside it)
 *
 * A year or month is never padded to 1月1日. A time with a zone is shown in the
 * viewer's time zone; a midnight time is treated as a plain date. Values that
 * cannot be read are returned as stored.
 *
 * (formatReading in index.ts is the other reading: it is written back into the
 * date field, so it must parse again. This one is for display only.)
 */
import { bcNumber, readingOfLiteral, type Point, type Reading } from './parse';
import { formatTimestamp } from './timestamp';

type DisplayLocale = 'ja' | 'en';

const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${s}`;
}

/**
 * A year for the screen: 前44年 / 後14年 / 1834年, 44 BC / AD 14 / 1834.
 * `withAd` writes 後 / AD on any AD year (the end of a range that starts BC).
 */
export function formatYear(y: number, locale: string = 'ja', withAd = false): string {
  if (locale === 'en') return y <= 0 ? `${bcNumber(y)} BC` : y < 100 || withAd ? `AD ${y}` : String(y);
  return y <= 0 ? `前${bcNumber(y)}年` : y < 100 || withAd ? `後${y}年` : `${y}年`;
}

function pointText(p: Point, locale: DisplayLocale, qualifiers = true, withAd = false): string {
  if (locale === 'en') {
    let s: string;
    const year = formatYear(p.y, 'en', withAd);
    if (p.unspecified === 1) s = `${p.y}s`;
    else if (p.unspecified === 2) s = `${ordinal(Math.floor(p.y / 100) + 1)} century`;
    else s = p.m && p.d ? `${EN_MONTHS[p.m - 1]} ${p.d}, ${year}` : p.m ? `${EN_MONTHS[p.m - 1]} ${year}` : year;
    if (!qualifiers) return s;
    return `${p.approx ? 'c. ' : ''}${s}${p.uncertain ? '?' : ''}`;
  }
  let s: string;
  if (p.unspecified === 1) s = `${p.y}年代`;
  else if (p.unspecified === 2) s = `${Math.floor(p.y / 100) + 1}世紀`;
  else s = `${formatYear(p.y, 'ja', withAd)}${p.m ? `${p.m}月` : ''}${p.m && p.d ? `${p.d}日` : ''}`;
  if (!qualifiers) return s;
  return `${s}${p.approx ? '頃' : ''}${p.uncertain ? '（推定）' : ''}`;
}

/** A plain year from AD 100 (1830〜1844年 shares one 年; 前27年〜後14年 does not). */
const plainYear = (p: Point) => !p.m && !p.approx && !p.uncertain && !p.unspecified && p.y >= 100;

export function displayReading(reading: Reading, locale: DisplayLocale): string {
  if (reading.kind === 'unknown') return locale === 'en' ? 'unknown' : '不明';
  if (reading.kind === 'interval') {
    const { start: a, end: b } = reading;
    if (a && b) {
      // 1830〜1844年: two plain years share one 年.
      if (locale === 'ja' && plainYear(a) && plainYear(b)) return `${a.y}〜${b.y}年`;
      const crosses = a.y <= 0 && b.y > 0;
      return `${pointText(a, locale)}${locale === 'en' ? '–' : '〜'}${pointText(b, locale, true, crosses)}`;
    }
    if (a) return locale === 'en' ? `from ${pointText(a, locale)}` : `${pointText(a, locale)}以降`;
    if (b) return locale === 'en' ? `until ${pointText(b, locale)}` : `${pointText(b, locale)}以前`;
    return locale === 'en' ? 'unknown' : '不明';
  }
  return pointText(reading.point, locale);
}

const ZONED_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

/** A stored date literal (xsd date types or EDTF) for the screen. */
export function formatDateForDisplay(value: string | null | undefined, locale: string = 'ja'): string {
  if (!value) return '-';
  const v = value.trim();
  const loc: DisplayLocale = locale === 'en' ? 'en' : 'ja';
  const zoned = ZONED_TIME.exec(v);
  const local = LOCAL_TIME.exec(v);
  const midnight = (h: string, m: string, s?: string) => h === '00' && m === '00' && (!s || Number(s) === 0);
  if (zoned && !midnight(zoned[4], zoned[5], zoned[6])) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) {
      return formatTimestamp(d, loc);
    }
  }
  const reading = readingOfLiteral(zoned || local ? v.slice(0, 10) : v, undefined);
  if (!reading) return value;
  const text = displayReading(reading, loc);
  if (local && !midnight(local[1], local[2], local[3])) return `${text} ${Number(local[1])}:${local[2]}`;
  return text;
}

/**
 * A stored date with the text it was written as, the way the detail page shows it:
 * 天保5年（1834年） / 天保年間（1830〜1844年） / 1834年頃 (en: 天保5年 (1834)).
 * `written` comes from the paired …Text property (see textForValue / writtenDateText).
 */
export function formatDateWithText(value: string | null | undefined, written: string | null | undefined, locale: string = 'ja'): string {
  const shown = formatDateForDisplay(value, locale);
  if (!value || !written || written === shown) return shown;
  return locale === 'en' ? `${written} (${shown})` : `${written}（${shown}）`;
}
