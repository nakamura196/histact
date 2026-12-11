/**
 * Historical date parser (pure, client- and server-safe).
 *
 * Reads what historians write — 2026年9月10日, 2026/9/10, 天保5年, 天保年間,
 * 1834年頃, 天保3年〜5年, 1830年代, 不明, 前44年, 44 BC, 後2世紀中頃,
 * 前27年〜後14年 — and returns
 *   - `value` + `datatype`: a normalized typed literal that sorts and exports
 *     well (xsd:date / xsd:gYearMonth / xsd:gYear / xsd:dateTime for exact
 *     dates, EDTF for approximate, uncertain, unspecified and intervals);
 *   - `reading`: a structured interpretation for the on-screen line
 *     「天保5年 → 1834年として並べます」;
 *   - `keepText`: whether the original text carries information the
 *     normalized value does not (era, 頃, 年間 …) and should be stored too.
 *
 * Years are astronomical (ISO 8601, EDTF, XSD 1.1 xsd:gYear): 1 BC is year 0,
 * so 前44年 / 44 BC is stored as "-0043". Centuries are explicit intervals
 * (2世紀 = 0101/0200, 前1世紀 = -0099/0000), never EDTF "01XX" (which is 100–199).
 *
 * Storage rule: docs/design/architecture.md 「歴史的な日付の持ち方」.
 */
import { ERA_NAMES, GREGORIAN_FROM_YEAR, PERIODS, eraLength, findEra } from './eras';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
export const XSD_DATE = `${XSD}date`;
export const XSD_DATETIME = `${XSD}dateTime`;
export const XSD_DATETIMESTAMP = `${XSD}dateTimeStamp`;
export const XSD_GYEAR = `${XSD}gYear`;
export const XSD_GYEARMONTH = `${XSD}gYearMonth`;
/** Library of Congress EDTF datatype (ISO 8601-2 Extended Date/Time Format). */
export const EDTF_DATATYPE = 'http://id.loc.gov/datatypes/edtf/EDTF';

export const DATE_DATATYPES = new Set([XSD_DATE, XSD_DATETIME, XSD_DATETIMESTAMP, XSD_GYEAR, XSD_GYEARMONTH, EDTF_DATATYPE]);

export type Point = {
  /** Astronomical year: 1 BC = 0, 44 BC = -43 (see bcYear). */
  y: number;
  m?: number;
  d?: number;
  approx?: boolean;
  uncertain?: boolean;
  /** Trailing unspecified digits of the year: 1 = decade (183X), 2 = century (18XX). */
  unspecified?: 1 | 2;
};
export type Time = { h: number; min: number; s?: number; frac?: string; offset: string };

export type Reading =
  | { kind: 'point'; point: Point; time?: Time }
  | { kind: 'interval'; start: Point | null; end: Point | null }
  | { kind: 'unknown' };

export type DateErrorCode = 'unreadable' | 'eraYear' | 'month' | 'day' | 'order' | 'timeNeedsDay';

export type DateParseOk = {
  ok: true;
  text: string;
  value: string;
  datatype: string;
  reading: Reading;
  /** The original text says more than `value` (era, 頃, 年間, 年代, 不明 …). */
  keepText: boolean;
  /** Month/day were written in the old lunisolar calendar and not converted. */
  lunar: boolean;
};
export type DateParseError = { ok: false; text: string; error: DateErrorCode; params?: Record<string, string | number> };
export type DateParse = DateParseOk | DateParseError;

class ParseFail extends Error {
  constructor(
    public code: DateErrorCode,
    public params?: Record<string, string | number>
  ) {
    super(code);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Proleptic Gregorian (JS Date maps years 0–99 to 1900–1999, so it is not used here). */
function daysInMonth(y: number, m: number): number {
  return m === 2 ? (isLeapYear(y) ? 29 : 28) : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

/** Astronomical year of a year "BC" / 「前」: 1 BC → 0, 44 BC → -43. */
export const bcYear = (n: number) => 1 - n;
/** The BC / 「前」 number of an astronomical year ≤ 0: -43 → 44. */
export const bcNumber = (y: number) => 1 - y;

function checkMonthDay(y: number, m: number | undefined, d: number | undefined, lunar: boolean) {
  if (m !== undefined && (m < 1 || m > 12)) throw new ParseFail('month', { month: m });
  if (d !== undefined && m !== undefined) {
    const max = lunar ? 30 : daysInMonth(y, m);
    if (d < 1 || d > max) throw new ParseFail('day', { day: d, max });
  }
}

const KANJI_DIGIT: Record<string, number> = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 十五 → 15, 二十三 → 23, 廿 → 20, 一八三四 → 1834. */
function kanjiNumber(s: string): number | null {
  if (/^[〇零一二三四五六七八九]+$/.test(s) && s.length > 1) {
    return Number([...s].map((c) => KANJI_DIGIT[c]).join(''));
  }
  const t = s.replace(/^廿/, '二十').replace(/^卅/, '三十');
  const m = t.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$|^([〇零一二三四五六七八九])$/);
  if (!m) return null;
  if (m[3]) return KANJI_DIGIT[m[3]];
  return (m[1] ? KANJI_DIGIT[m[1]] : 1) * 10 + (m[2] ? KANJI_DIGIT[m[2]] : 0);
}

/** NFKC, unified range marks, kanji numerals and 元年/正月 → digits, no spaces. */
function normalize(text: string): string {
  let s = text.normalize('NFKC');
  s = s.replace(/[〜~〰―–—]/g, '〜').replace(/[−‐‑]/g, '-');
  s = s.replace(/元年/g, '1年').replace(/正月/g, '1月').replace(/朔日/g, '1日');
  s = s.replace(/([〇零一二三四五六七八九十廿卅]+)(?=年|月|日|世紀)/g, (all, num: string) => {
    const n = kanjiNumber(num);
    return n === null ? all : String(n);
  });
  s = s.replace(/\s+/g, '');
  // 2世紀中頃 is a part of the century, not "about 2世紀中" (頃 would otherwise be read as a qualifier).
  s = s.replace(/世紀中(頃|ごろ|ころ)/g, '世紀中葉');
  // B.C. / A.D. / B.C.E. / C.E. → BC / AD / BCE / CE; mid-2nd century → mid2ndcentury
  s = s.replace(/(?<![A-Za-z])(?:B\.C\.E\.?|B\.C\.?|A\.D\.?|C\.E\.?)/gi, (m) => m.replace(/\./g, '').toUpperCase());
  s = s.replace(/^(the)?mid-/i, '$1mid');
  return s;
}

// ---------------------------------------------------------------------------
// Strict lexical forms (EDTF / XSD), accepted as typed
// ---------------------------------------------------------------------------

const EDTF_POINT = /^(-?)(\d{4}|\d{3}X|\d{2}XX|XXXX)(?:-(\d{2})(?:-(\d{2}))?)?([~?%])?$/;
const ISO_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i;
const TZ = '(Z|[+-]\\d{2}:\\d{2})?';

function edtfPoint(s: string): Point | 'unknown' | null {
  const m = s.match(EDTF_POINT);
  if (!m) return null;
  const [, sign, year, mm, dd, q] = m;
  if (year === 'XXXX') return mm || dd || q || sign ? null : 'unknown';
  const unspecified = year.endsWith('XX') ? 2 : year.endsWith('X') ? 1 : undefined;
  if (unspecified && (mm || dd)) return null;
  // Negative years are astronomical ("-0043" = 44 BC). "-0000" and negative unspecified digits are not used.
  if (sign && (unspecified || year === '0000')) return null;
  const p: Point = { y: (sign ? -1 : 1) * Number(year.replace(/X/g, '0')) };
  if (unspecified) p.unspecified = unspecified;
  if (mm) p.m = Number(mm);
  if (dd) p.d = Number(dd);
  if (q === '~' || q === '%') p.approx = true;
  if (q === '?' || q === '%') p.uncertain = true;
  checkMonthDay(p.y, p.m, p.d, false);
  return p;
}

function parseTime(h: string, min: string, sec: string | undefined, frac: string | undefined, offset: string | undefined): Time {
  const t: Time = { h: Number(h), min: Number(min), offset: offset ? normalizeOffset(offset) : '' };
  if (sec !== undefined) t.s = Number(sec);
  if (frac) t.frac = frac;
  if (t.h > 23 || t.min > 59 || (t.s ?? 0) > 59) throw new ParseFail('unreadable');
  return t;
}

function normalizeOffset(o: string): string {
  if (/^z$/i.test(o)) return 'Z';
  const m = o.match(/^([+-])(\d{2}):?(\d{2})$/);
  return m ? `${m[1]}${m[2]}:${m[3]}` : o;
}

/** EDTF / ISO lexical forms written exactly (1834~, 1830/1844, 183X, 2026-09-10T10:00:00+09:00). */
function parseStrict(s: string): Reading | null {
  const dt = s.match(ISO_DATETIME);
  if (dt) {
    const point: Point = { y: Number(dt[1]), m: Number(dt[2]), d: Number(dt[3]) };
    checkMonthDay(point.y, point.m, point.d, false);
    return { kind: 'point', point, time: parseTime(dt[4], dt[5], dt[6], dt[7], dt[8]) };
  }
  if (s.includes('/')) {
    const parts = s.split('/');
    if (parts.length !== 2) return null;
    const side = (x: string): Point | null | undefined => {
      if (x === '' || x === '..') return null;
      const p = edtfPoint(x);
      return p === 'unknown' || p === null ? undefined : p;
    };
    const start = side(parts[0]);
    const end = side(parts[1]);
    if (start === undefined || end === undefined || (start === null && end === null)) return null;
    return { kind: 'interval', start, end };
  }
  const p = edtfPoint(s);
  if (p === 'unknown') return { kind: 'unknown' };
  return p ? { kind: 'point', point: p } : null;
}

// ---------------------------------------------------------------------------
// Free text
// ---------------------------------------------------------------------------

/** 前 / 紀元前 / BC (bc) or 後 / 紀元後 / AD / CE (ad), written before or after the number. */
type Sign = 'bc' | 'ad';
type Ctx = { era?: string; y?: number; m?: number; sign?: Sign };
type Single =
  | { type: 'point'; point: Point; era?: string; lunar: boolean; textual: boolean; sign?: Sign }
  | { type: 'span'; start: Point; end: Point | null; textual: true; sign?: Sign };

const SIGN_PREFIX = /^(紀元前|前|BCE|BC|紀元後|紀元|西暦|後|AD|CE)(?=\d)/i;
const SIGN_SUFFIX = /(?<=[\d年月日紀yY.])(BCE|BC|AD|CE)$/;
const BC_WORDS = new Set(['紀元前', '前', 'BCE', 'BC']);

/** Split off an era marker: 前44年 → 44年 (bc), 44BC → 44 (bc), AD14 → 14 (ad). */
function splitSign(s: string): { rest: string; sign?: Sign } {
  const pre = s.match(SIGN_PREFIX);
  if (pre) return { rest: s.slice(pre[0].length), sign: BC_WORDS.has(pre[1].toUpperCase()) ? 'bc' : 'ad' };
  const suf = s.match(SIGN_SUFFIX);
  if (suf) return { rest: s.slice(0, -suf[0].length), sign: BC_WORDS.has(suf[1]) ? 'bc' : 'ad' };
  return { rest: s };
}

/**
 * Parts of a century as positions 1–100 in time order (so 前1世紀末 is 20–1 BC).
 * 初頭 1–20, 前半 1–50, 前葉 1–33, 中頃・中葉・半ば 34–66, 後葉 67–100, 後半 51–100, 末 81–100.
 */
export const CENTURY_PARTS: Record<string, [number, number]> = {
  初頭: [1, 20],
  初め: [1, 20],
  前半: [1, 50],
  前葉: [1, 33],
  中葉: [34, 66],
  半ば: [34, 66],
  後葉: [67, 100],
  後半: [51, 100],
  末: [81, 100],
  末葉: [81, 100],
  early: [1, 33],
  mid: [34, 66],
  late: [67, 100],
  firsthalfof: [1, 50],
  secondhalfof: [51, 100],
};
const JA_PART = Object.keys(CENTURY_PARTS).filter((k) => /^[^a-z]/.test(k)).sort((a, b) => b.length - a.length).join('|');
const EN_PART = Object.keys(CENTURY_PARTS).filter((k) => /^[a-z]/.test(k)).join('|');
const CENTURY_JA = new RegExp(`^(\\d{1,2})世紀(${JA_PART})?$`);
const CENTURY_EN = new RegExp(`^(?:the)?(${EN_PART})?(?:the)?(\\d{1,2})(?:st|nd|rd|th)?(?:century|c\\.?)$`, 'i');
const SIGNED_YEAR = /^(\d{1,4})(?:年(?:(\d{1,2})月(?:(\d{1,2})日)?)?)?$/;

/** Astronomical year of position k (1–100, in time order) of century n. */
function centuryYear(n: number, sign: Sign, k: number): number {
  return sign === 'bc' ? -(n * 100 - k) : (n - 1) * 100 + k;
}

/** 2世紀 / 前1世紀末 / late 2nd century BC → an explicit interval, or null. */
function centurySpan(s: string, sign: Sign, qualify: (p: Point) => Point): Single | null {
  const ja = s.match(CENTURY_JA);
  const en = ja ? null : s.match(CENTURY_EN);
  if (!ja && !en) return null;
  const n = Number(ja ? ja[1] : en![2]);
  const part = ja ? ja[2] : en![1]?.toLowerCase();
  if (n < 1) throw new ParseFail('unreadable');
  const [lo, hi] = part ? CENTURY_PARTS[part] : [1, 100];
  const approx = part ? { approx: true } : {};
  return {
    type: 'span',
    start: qualify({ y: centuryYear(n, sign, lo), ...approx }),
    end: qualify({ y: centuryYear(n, sign, hi), ...approx }),
    textual: true,
    sign,
  };
}

const ERA_ALT = ERA_NAMES.join('|');
const ERA_RE = new RegExp(`^(${ERA_ALT})(\\d{1,2})年(?:(閏)?(\\d{1,2})月(?:(\\d{1,2})日)?)?$`);
const ERA_PERIOD_RE = new RegExp(`^(${ERA_ALT})(?:年間|期|年中)$`);
const WESTERN_JA = /^(\d{3,4})年(?:(\d{1,2})月(?:(\d{1,2})日)?)?$/;
const WESTERN_NUM = /^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?$/;
const WESTERN_COMPACT = /^(\d{4})(\d{2})(\d{2})$/;

function stripQualifiers(s: string): { rest: string; approx: boolean; uncertain: boolean } {
  let rest = s;
  let approx = false;
  let uncertain = false;
  for (let i = 0; i < 3; i++) {
    const before = rest;
    if (/(か|\?)$/.test(rest) && rest.length > 1) {
      uncertain = true;
      rest = rest.replace(/(か|\?)$/, '');
    }
    if (/(頃|ごろ|ころ|前後|〜頃)$/.test(rest)) {
      approx = true;
      rest = rest.replace(/〜?(頃|ごろ|ころ|前後)$/, '');
    }
    const pre = rest.match(/^(ca\.?|c\.|circa|約)(?=\d|[^\d])/i);
    if (pre) {
      approx = true;
      rest = rest.slice(pre[0].length);
    }
    if (rest === before) break;
  }
  return { rest, approx, uncertain };
}

function parseSingle(input: string, ctx: Ctx = {}): Single {
  const { rest: s, approx, uncertain } = stripQualifiers(input);
  const qualify = (p: Point): Point => ({ ...p, ...(approx ? { approx } : {}), ...(uncertain ? { uncertain } : {}) });
  const qualified = approx || uncertain;

  // One side of a range in the EDTF form of a year before AD 1 (-0043-03-15〜-0043-03-17).
  if (/^-\d{4}/.test(input)) {
    const p = edtfPoint(input);
    if (p && p !== 'unknown') return { type: 'point', point: p, lunar: false, textual: false, sign: 'bc' };
  }

  // Ancient dates: 前44年, 紀元前44年, 44BC, AD14, 後2世紀中頃, 1stcenturyBC; -44 (a historian's minus, = 44 BC)
  const signed = splitSign(s);
  const minus = !signed.sign ? s.match(/^-(\d{1,3})$/) : null;
  const sign = signed.sign ?? (minus ? 'bc' : undefined) ?? ctx.sign;
  const body = minus ? minus[1] : signed.rest;
  const century = centurySpan(body, sign ?? 'ad', qualify);
  if (century) return century;
  const y = sign ? body.match(SIGNED_YEAR) : null;
  // Only a marker written in this part is an error when unreadable; one carried from the left side
  // (前44年3月15日〜17日) lets the month/day continuation below read it.
  if ((signed.sign || minus) && !y) throw new ParseFail('unreadable');
  if (sign && y) {
    const n = Number(y[1]);
    if (n < 1) throw new ParseFail('unreadable');
    const year = sign === 'bc' ? bcYear(n) : n;
    const m = y[2] ? Number(y[2]) : undefined;
    const d = y[3] ? Number(y[3]) : undefined;
    checkMonthDay(year, m, d, false);
    return { type: 'point', point: qualify({ y: year, ...(m ? { m } : {}), ...(d ? { d } : {}) }), lunar: false, textual: qualified, sign };
  }

  // Periods: 天保年間, 江戸時代
  const ep = s.match(ERA_PERIOD_RE);
  if (ep) {
    const found = findEra(ep[1])!;
    return { type: 'span', start: qualify({ y: found.era.start }), end: found.end === null ? null : qualify({ y: found.end }), textual: true };
  }
  const period = PERIODS.find((p) => p.name === s || p.name.replace('時代', '') + '期' === s);
  if (period) {
    return { type: 'span', start: qualify({ y: period.start }), end: period.end === null ? null : qualify({ y: period.end }), textual: true };
  }

  // Decades: 1830年代 / 1830s (centuries are read above)
  const decade = s.match(/^(\d{3})0(?:年代|s)$/i);
  if (decade) return { type: 'point', point: qualify({ y: Number(decade[1]) * 10, unspecified: 1 }), lunar: false, textual: true };

  // 和暦: 天保5年, 天保5年3月, 天保5年閏3月15日
  const er = s.match(ERA_RE);
  if (er) return eraPoint(er[1], Number(er[2]), er[4] ? Number(er[4]) : undefined, er[5] ? Number(er[5]) : undefined, !!er[3], qualify);

  // Right-hand side of a range that omits the era / year / month: 天保3年〜5年, 9月10日〜12日
  if (ctx.era) {
    const r = s.match(/^(\d{1,2})年(?:(閏)?(\d{1,2})月(?:(\d{1,2})日)?)?$/);
    if (r) return eraPoint(ctx.era, Number(r[1]), r[3] ? Number(r[3]) : undefined, r[4] ? Number(r[4]) : undefined, !!r[2], qualify);
  }
  if (ctx.y !== undefined) {
    const md = s.match(/^(\d{1,2})月(?:(\d{1,2})日)?$/);
    if (md) {
      const m = Number(md[1]);
      const d = md[2] ? Number(md[2]) : undefined;
      if (ctx.era) return { ...eraPointFromWestern(ctx.era, ctx.y, m, d, qualify) };
      checkMonthDay(ctx.y, m, d, false);
      return { type: 'point', point: qualify({ y: ctx.y, m, ...(d ? { d } : {}) }), lunar: false, textual: qualified };
    }
    if (ctx.m !== undefined) {
      const dd = s.match(/^(\d{1,2})日$/);
      if (dd) {
        if (ctx.era) return eraPointFromWestern(ctx.era, ctx.y, ctx.m, Number(dd[1]), qualify);
        checkMonthDay(ctx.y, ctx.m, Number(dd[1]), false);
        return { type: 'point', point: qualify({ y: ctx.y, m: ctx.m, d: Number(dd[1]) }), lunar: false, textual: qualified };
      }
    }
  }

  // 西暦: 1834年, 1834年5月, 2026年9月10日, 1834, 2026-9-10, 2026/9/10, 2026.9.10, 20260910
  const w = s.match(WESTERN_JA) ?? s.match(WESTERN_NUM) ?? s.match(WESTERN_COMPACT);
  if (w) {
    const y = Number(w[1]);
    const m = w[2] ? Number(w[2]) : undefined;
    const d = w[3] ? Number(w[3]) : undefined;
    checkMonthDay(y, m, d, false);
    return { type: 'point', point: qualify({ y, ...(m ? { m } : {}), ...(d ? { d } : {}) }), lunar: false, textual: qualified };
  }
  throw new ParseFail('unreadable');
}

function eraPoint(eraName: string, n: number, m: number | undefined, d: number | undefined, leap: boolean, qualify: (p: Point) => Point): Single {
  const found = findEra(eraName);
  if (!found) throw new ParseFail('unreadable');
  const len = eraLength(eraName);
  if (n < 1 || (len !== null && n > len)) throw new ParseFail('eraYear', { era: found.era.name, max: len ?? 0 });
  const y = found.era.start + n - 1;
  return eraPointFromWestern(found.era.name, y, m, d, qualify, leap);
}

function eraPointFromWestern(eraName: string, y: number, m: number | undefined, d: number | undefined, qualify: (p: Point) => Point, leap = false): Single {
  const lunar = y < GREGORIAN_FROM_YEAR;
  checkMonthDay(y, m, d, lunar);
  // Before 明治6年 month/day are lunisolar: keep only the year in the value.
  const point: Point = lunar ? { y } : { y, ...(m ? { m } : {}), ...(d ? { d } : {}) };
  return { type: 'point', point: qualify(point), era: eraName, lunar: lunar && (m !== undefined || leap), textual: true };
}

function contextOf(single: Single, raw: string): Ctx {
  const ctx: Ctx = {};
  const era = ERA_NAMES.find((e) => raw.startsWith(e));
  if (era) ctx.era = findEra(era)!.era.name;
  if (single.sign && (single.sign === 'bc' || !ctx.era)) ctx.sign = single.sign;
  if (single.type === 'point') {
    ctx.y = single.point.y;
    const md = raw.match(/(\d{1,2})月/);
    if (md) ctx.m = Number(md[1]);
    else if (single.point.m) ctx.m = single.point.m;
  }
  return ctx;
}

const cmp = (a: Point, b: Point) => a.y - b.y || (a.m ?? 0) - (b.m ?? 0) || (a.d ?? 0) - (b.d ?? 0);

function parseFree(input: string): { reading: Reading; textual: boolean; lunar: boolean } {
  let s = input;
  if (/^(不明|未詳|不詳|年不詳|年未詳|年月日不詳|年代不明|unknown|n\.d\.?)$/i.test(s)) {
    return { reading: { kind: 'unknown' }, textual: true, lunar: false };
  }

  // 1834〜頃 is "about 1834", not a range
  s = s.replace(/〜(頃|ごろ|ころ)$/, '$1');

  // Ranges
  let left: string | null = null;
  let right: string | null = null;
  if (s.includes('〜')) {
    const parts = s.split('〜');
    if (parts.length !== 2) throw new ParseFail('unreadable');
    [left, right] = parts;
  } else {
    const kara = s.match(/^(.+?)から(.*?)(?:まで)?$/);
    const since = s.match(/^(.+?)(以降|以後)$/);
    const until = s.match(/^(.+?)(以前|まで)$/);
    const from = s.match(/^from(.+)$/i);
    const to = s.match(/^(?:until|to|before)(.+)$/i);
    const years = s.match(/^(\d{3,4}年?)-(\d{3,4}年?)$/);
    // 27BC-AD14, 44-14BC (a hyphen between years that carry BC / AD)
    const lettered = /(BC|AD|CE)/i.test(s) ? s.match(/^([^-]+)-([^-]+)$/) : null;
    if (kara) [left, right] = [kara[1], kara[2]];
    else if (since) [left, right] = [since[1], ''];
    else if (until) [left, right] = ['', until[1]];
    else if (from) [left, right] = [from[1], ''];
    else if (to) [left, right] = ['', to[1]];
    else if (years) [left, right] = [years[1], years[2]];
    else if (lettered) [left, right] = [lettered[1], lettered[2]];
  }
  // 44〜14BC, 2〜1世紀BC: the era marker written once at the end applies to both sides.
  if (left && right && !splitSign(left).sign && /^\d{1,4}(年|世紀)?$/.test(left)) {
    const rightSign = splitSign(stripQualifiers(right).rest).sign;
    if (rightSign) left = `${rightSign === 'bc' ? '前' : '後'}${left}`;
  }

  if (left === null || right === null) {
    const single = parseSingle(s);
    if (single.type === 'span') return { reading: { kind: 'interval', start: single.start, end: single.end }, textual: true, lunar: false };
    return { reading: { kind: 'point', point: single.point }, textual: single.textual, lunar: single.lunar };
  }

  const l = left ? parseSingle(left) : null;
  const r = right ? parseSingle(right, l ? contextOf(l, left) : {}) : null;
  if (!l && !r) throw new ParseFail('unreadable');
  const start = l ? (l.type === 'span' ? l.start : l.point) : null;
  const end = r ? (r.type === 'span' ? (r.end ?? r.start) : r.point) : null;
  if (start && end && cmp(start, end) > 0) throw new ParseFail('order');
  const textual = !!(l?.textual || r?.textual);
  const lunar = !!((l?.type === 'point' && l.lunar) || (r?.type === 'point' && r.lunar));
  return { reading: { kind: 'interval', start, end }, textual, lunar };
}

// ---------------------------------------------------------------------------
// Lexical output
// ---------------------------------------------------------------------------

export function pointLexical(p: Point): string {
  let year = p.y < 0 ? `-${pad(-p.y, 4)}` : pad(p.y, 4);
  if (p.unspecified === 1) year = year.slice(0, 3) + 'X';
  if (p.unspecified === 2) year = year.slice(0, 2) + 'XX';
  let out = year;
  if (!p.unspecified && p.m) out += `-${pad(p.m)}`;
  if (!p.unspecified && p.m && p.d) out += `-${pad(p.d)}`;
  if (p.approx && p.uncertain) out += '%';
  else if (p.approx) out += '~';
  else if (p.uncertain) out += '?';
  return out;
}

const isExact = (p: Point) => !p.approx && !p.uncertain && !p.unspecified;

export function timeLexical(t: Time): string {
  const sec = `${pad(t.s ?? 0)}${t.frac ?? ''}`;
  return `${pad(t.h)}:${pad(t.min)}:${sec}${t.offset}`;
}

/** Typed literal for a reading. */
export function readingToLiteral(reading: Reading): { value: string; datatype: string } {
  if (reading.kind === 'unknown') return { value: 'XXXX', datatype: EDTF_DATATYPE };
  if (reading.kind === 'interval') {
    const side = (p: Point | null) => (p ? pointLexical(p) : '..');
    return { value: `${side(reading.start)}/${side(reading.end)}`, datatype: EDTF_DATATYPE };
  }
  const p = reading.point;
  if (reading.time) {
    return { value: `${pointLexical(p)}T${timeLexical(reading.time)}`, datatype: isExact(p) ? XSD_DATETIME : EDTF_DATATYPE };
  }
  if (!isExact(p)) return { value: pointLexical(p), datatype: EDTF_DATATYPE };
  if (p.d) return { value: pointLexical(p), datatype: XSD_DATE };
  if (p.m) return { value: pointLexical(p), datatype: XSD_GYEARMONTH };
  return { value: pointLexical(p), datatype: XSD_GYEAR };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Parse a date as a historian writes it. Returns null for an empty string.
 * A trailing time (2026-09-10 10:30, 2026-09-10T10:30:00+09:00) is accepted
 * for exact days only.
 */
export function parseHistoricalDate(input: string): DateParse | null {
  const text = input.trim();
  if (!text) return null;
  try {
    const strict = parseStrict(text);
    if (strict) {
      if (strict.kind === 'point' && strict.time && !isExact(strict.point)) throw new ParseFail('timeNeedsDay');
      return { ok: true, text, ...readingToLiteral(strict), reading: strict, keepText: false, lunar: false };
    }
    const nfkc = text.normalize('NFKC').trim();
    const timed = nfkc.match(/^(.*?)(?:T|\s+)(\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i);
    const { reading, textual, lunar } = parseFree(normalize(timed ? timed[1] : text));
    if (timed) {
      if (reading.kind !== 'point' || !reading.point.d || !isExact(reading.point) || lunar) throw new ParseFail('timeNeedsDay');
      reading.time = parseTime(timed[2], timed[3], timed[4], timed[5], timed[6]);
    }
    return { ok: true, text, ...readingToLiteral(reading), reading, keepText: textual || lunar, lunar };
  } catch (err) {
    if (err instanceof ParseFail) return { ok: false, text, error: err.code, ...(err.params ? { params: err.params } : {}) };
    throw err;
  }
}

/**
 * Is `value` a valid lexical form of `datatype`? Only date datatypes are
 * checked (others return true). xsd:dateTime keeps the historical lenient rule
 * (anything Date.parse reads) so existing API clients are not rejected.
 */
export function isValidDateLexical(value: string, datatype: string): boolean {
  const v = value.trim();
  const valid = (re: RegExp, y: string, m?: string, d?: string) => {
    if (!re.test(v)) return false;
    try {
      checkMonthDay(Number(y), m ? Number(m) : undefined, d ? Number(d) : undefined, false);
      return true;
    } catch {
      return false;
    }
  };
  switch (datatype) {
    case XSD_DATE: {
      const m = v.match(new RegExp(`^(-?\\d{4,})-(\\d{2})-(\\d{2})${TZ}$`));
      return !!m && valid(/./, m[1], m[2], m[3]);
    }
    case XSD_GYEARMONTH: {
      const m = v.match(new RegExp(`^(-?\\d{4,})-(\\d{2})${TZ}$`));
      return !!m && valid(/./, m[1], m[2]);
    }
    case XSD_GYEAR:
      return new RegExp(`^-?\\d{4,}${TZ}$`).test(v);
    case XSD_DATETIME:
    case XSD_DATETIMESTAMP:
      return !Number.isNaN(Date.parse(v));
    case EDTF_DATATYPE:
      try {
        return parseStrict(v) !== null;
      } catch {
        return false;
      }
    default:
      return true;
  }
}

/** Reading of a stored typed literal (for showing it again), or null when it is not a date form. */
export function readingOfLiteral(value: string, datatype: string | undefined): Reading | null {
  if (datatype && !DATE_DATATYPES.has(datatype)) return null;
  try {
    return parseStrict(value.trim());
  } catch {
    return null;
  }
}
