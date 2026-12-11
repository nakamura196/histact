/**
 * Tests for src/lib/dates (pure; no DB).
 *   npx tsx scripts/dev/test-dates.ts
 */
import assert from 'node:assert/strict';
import {
  EDTF_DATATYPE, XSD_DATE, XSD_DATETIME, XSD_GYEAR, XSD_GYEARMONTH,
  compareDates, dateEdge, dateSortKey, dateTextPredicate, formatDateForDisplay, formatDateWithText, formatReading, formatYear, isDateTextPredicate,
  isValidDateLexical, parseHistoricalDate, readingOfLiteral, textForValue, writtenDateText,
} from '../../src/lib/dates';

type Case = [input: string, value: string, datatype: string, keepText: boolean];
const ok: Case[] = [
  // 西暦
  ['2026-09-10', '2026-09-10', XSD_DATE, false],
  ['2026/9/10', '2026-09-10', XSD_DATE, false],
  ['2026/09/10', '2026-09-10', XSD_DATE, false],
  ['2026.9.10', '2026-09-10', XSD_DATE, false],
  ['20260910', '2026-09-10', XSD_DATE, false],
  ['2026年9月10日', '2026-09-10', XSD_DATE, false],
  ['２０２６年９月１０日', '2026-09-10', XSD_DATE, false],
  ['1834', '1834', XSD_GYEAR, false],
  ['1834年', '1834', XSD_GYEAR, false],
  ['1834年5月', '1834-05', XSD_GYEARMONTH, false],
  ['2019-07', '2019-07', XSD_GYEARMONTH, false],
  ['794年', '0794', XSD_GYEAR, false],
  // 和暦
  ['天保5年', '1834', XSD_GYEAR, true],
  ['天保五年', '1834', XSD_GYEAR, true],
  ['天保元年', '1830', XSD_GYEAR, true],
  ['天保15年', '1844', XSD_GYEAR, true],
  ['天保5年3月', '1834', XSD_GYEAR, true],
  ['天保5年閏3月15日', '1834', XSD_GYEAR, true],
  ['慶長元年', '1596', XSD_GYEAR, true],
  ['慶應3年', '1867', XSD_GYEAR, true],
  ['明治5年12月2日', '1872', XSD_GYEAR, true],
  ['明治6年1月1日', '1873-01-01', XSD_DATE, true],
  ['昭和20年8月15日', '1945-08-15', XSD_DATE, true],
  ['令和8年9月10日', '2026-09-10', XSD_DATE, true],
  ['令和元年', '2019', XSD_GYEAR, true],
  // 頃・か
  ['1834年頃', '1834~', EDTF_DATATYPE, true],
  ['1834ごろ', '1834~', EDTF_DATATYPE, true],
  ['1834〜頃', '1834~', EDTF_DATATYPE, true],
  ['天保5年頃', '1834~', EDTF_DATATYPE, true],
  ['2026-09-10頃', '2026-09-10~', EDTF_DATATYPE, true],
  ['1834年か', '1834?', EDTF_DATATYPE, true],
  ['1834年頃か', '1834%', EDTF_DATATYPE, true],
  ['c. 1834', '1834~', EDTF_DATATYPE, true],
  // 期間
  ['天保年間', '1830/1844', EDTF_DATATYPE, true],
  ['天保期', '1830/1844', EDTF_DATATYPE, true],
  ['令和年間', '2019/..', EDTF_DATATYPE, true],
  ['江戸時代', '1603/1868', EDTF_DATATYPE, true],
  ['1830〜1844', '1830/1844', EDTF_DATATYPE, false],
  ['1830-1844', '1830/1844', EDTF_DATATYPE, false],
  ['1830年～1844年', '1830/1844', EDTF_DATATYPE, false],
  ['天保3年〜5年', '1832/1834', EDTF_DATATYPE, true],
  ['天保3年から弘化2年まで', '1832/1845', EDTF_DATATYPE, true],
  ['2026年9月10日〜12日', '2026-09-10/2026-09-12', EDTF_DATATYPE, false],
  ['1830〜', '1830/..', EDTF_DATATYPE, false],
  ['1844年以前', '../1844', EDTF_DATATYPE, false],
  ['1830年代', '183X', EDTF_DATATYPE, true],
  // Centuries are explicit intervals: 19世紀 = 1801–1900 (EDTF "18XX" would be 1800–1899).
  ['19世紀', '1801/1900', EDTF_DATATYPE, true],
  ['19th century', '1801/1900', EDTF_DATATYPE, true],
  ['十九世紀', '1801/1900', EDTF_DATATYPE, true],
  // Years BC / AD (astronomical numbering: 1 BC = 0000, 44 BC = -0043)
  ['前44年', '-0043', XSD_GYEAR, false],
  ['紀元前44年', '-0043', XSD_GYEAR, false],
  ['前四十四年', '-0043', XSD_GYEAR, false],
  ['BC 44', '-0043', XSD_GYEAR, false],
  ['44 BC', '-0043', XSD_GYEAR, false],
  ['44 BCE', '-0043', XSD_GYEAR, false],
  ['44 B.C.', '-0043', XSD_GYEAR, false],
  ['44BC', '-0043', XSD_GYEAR, false],
  ['-44', '-0043', XSD_GYEAR, false],
  ['−44', '-0043', XSD_GYEAR, false],
  ['前1年', '0000', XSD_GYEAR, false],
  ['1 BC', '0000', XSD_GYEAR, false],
  ['前753年', '-0752', XSD_GYEAR, false],
  ['-0043', '-0043', XSD_GYEAR, false], // EDTF as written: astronomical, so this is 44 BC
  ['後14年', '0014', XSD_GYEAR, false],
  ['紀元後14年', '0014', XSD_GYEAR, false],
  ['紀元14年', '0014', XSD_GYEAR, false],
  ['AD 14', '0014', XSD_GYEAR, false],
  ['A.D. 14', '0014', XSD_GYEAR, false],
  ['14 AD', '0014', XSD_GYEAR, false],
  ['14 CE', '0014', XSD_GYEAR, false],
  ['後1年', '0001', XSD_GYEAR, false],
  ['西暦1834年', '1834', XSD_GYEAR, false],
  ['前44年3月15日', '-0043-03-15', XSD_DATE, false],
  ['後14年8月19日', '0014-08-19', XSD_DATE, false],
  ['前44年頃', '-0043~', EDTF_DATATYPE, true],
  ['c. 44 BC', '-0043~', EDTF_DATATYPE, true],
  ['紀元前44年か', '-0043?', EDTF_DATATYPE, true],
  // Centuries
  ['2世紀', '0101/0200', EDTF_DATATYPE, true],
  ['後2世紀', '0101/0200', EDTF_DATATYPE, true],
  ['紀元2世紀', '0101/0200', EDTF_DATATYPE, true],
  ['1世紀', '0001/0100', EDTF_DATATYPE, true],
  ['前1世紀', '-0099/0000', EDTF_DATATYPE, true],
  ['紀元前1世紀', '-0099/0000', EDTF_DATATYPE, true],
  ['前2世紀', '-0199/-0100', EDTF_DATATYPE, true],
  ['2nd century', '0101/0200', EDTF_DATATYPE, true],
  ['2nd century AD', '0101/0200', EDTF_DATATYPE, true],
  ['1st century BC', '-0099/0000', EDTF_DATATYPE, true],
  ['1st c. BC', '-0099/0000', EDTF_DATATYPE, true],
  ['2世紀頃', '0101~/0200~', EDTF_DATATYPE, true],
  // Parts of a century (approximate): 初頭 1–20, 前半 1–50, 中頃 34–66, 後半 51–100, 末 81–100
  ['2世紀中頃', '0134~/0166~', EDTF_DATATYPE, true],
  ['後2世紀中頃', '0134~/0166~', EDTF_DATATYPE, true],
  ['2世紀中葉', '0134~/0166~', EDTF_DATATYPE, true],
  ['2世紀前半', '0101~/0150~', EDTF_DATATYPE, true],
  ['後2世紀前半', '0101~/0150~', EDTF_DATATYPE, true],
  ['2世紀後半', '0151~/0200~', EDTF_DATATYPE, true],
  ['2世紀初頭', '0101~/0120~', EDTF_DATATYPE, true],
  ['2世紀末', '0181~/0200~', EDTF_DATATYPE, true],
  ['2世紀前葉', '0101~/0133~', EDTF_DATATYPE, true],
  ['2世紀後葉', '0167~/0200~', EDTF_DATATYPE, true],
  ['前1世紀末', '-0019~/0000~', EDTF_DATATYPE, true],
  ['前1世紀初頭', '-0099~/-0080~', EDTF_DATATYPE, true],
  ['前1世紀前半', '-0099~/-0050~', EDTF_DATATYPE, true],
  ['紀元前2世紀後半', '-0149~/-0100~', EDTF_DATATYPE, true],
  ['mid-2nd century', '0134~/0166~', EDTF_DATATYPE, true],
  ['early 2nd century AD', '0101~/0133~', EDTF_DATATYPE, true],
  ['late 1st century BC', '-0033~/0000~', EDTF_DATATYPE, true],
  ['first half of the 2nd century', '0101~/0150~', EDTF_DATATYPE, true],
  // Ranges across the era boundary
  ['前27年〜後14年', '-0026/0014', EDTF_DATATYPE, false],
  ['紀元前27年から紀元後14年まで', '-0026/0014', EDTF_DATATYPE, false],
  ['27 BC–AD 14', '-0026/0014', EDTF_DATATYPE, false],
  ['27 BC - AD 14', '-0026/0014', EDTF_DATATYPE, false],
  ['27BC-14AD', '-0026/0014', EDTF_DATATYPE, false],
  ['前44年〜前14年', '-0043/-0013', EDTF_DATATYPE, false],
  ['前44年〜14年', '-0043/-0013', EDTF_DATATYPE, false],
  ['44–14 BC', '-0043/-0013', EDTF_DATATYPE, false],
  ['前100年〜後150年', '-0099/0150', EDTF_DATATYPE, false],
  ['前44年3月15日〜17日', '-0043-03-15/-0043-03-17', EDTF_DATATYPE, false],
  ['前1世紀〜後1世紀', '-0099/0100', EDTF_DATATYPE, true],
  ['前2世紀末〜前1世紀初頭', '-0119~/-0080~', EDTF_DATATYPE, true],
  ['前27年以降', '-0026/..', EDTF_DATATYPE, false],
  ['-0026/0014', '-0026/0014', EDTF_DATATYPE, false],
  // 不明
  ['不明', 'XXXX', EDTF_DATATYPE, true],
  ['年未詳', 'XXXX', EDTF_DATATYPE, true],
  // EDTF / ISO written as-is
  ['1834~', '1834~', EDTF_DATATYPE, false],
  ['1830/1844', '1830/1844', EDTF_DATATYPE, false],
  ['2026-09-10T10:00:00+09:00', '2026-09-10T10:00:00+09:00', XSD_DATETIME, false],
  ['2026-09-10 10:30', '2026-09-10T10:30:00', XSD_DATETIME, false],
  ['2026年9月10日 10:30', '2026-09-10T10:30:00', XSD_DATETIME, false],
];

for (const [input, value, datatype, keepText] of ok) {
  const r = parseHistoricalDate(input);
  assert.ok(r && r.ok, `${input}: expected ok, got ${JSON.stringify(r)}`);
  assert.equal(r.value, value, `${input}: value`);
  assert.equal(r.datatype, datatype, `${input}: datatype`);
  assert.equal(r.keepText, keepText, `${input}: keepText`);
  assert.ok(isValidDateLexical(r.value, r.datatype), `${input}: output is valid ${r.datatype}`);
  // The on-screen reading parses back to the same value (both locales).
  for (const locale of ['ja', 'en'] as const) {
    const again = parseHistoricalDate(formatReading(r.reading, locale));
    if (r.reading.kind === 'point' && r.reading.time) continue;
    assert.ok(again?.ok && again.value === r.value, `${input}: reading ${locale} "${formatReading(r.reading, locale)}" round-trips (got ${JSON.stringify(again)})`);
  }
}

const bad: Array<[string, string]> = [
  ['天保16年', 'eraYear'],
  ['天保0年', 'eraYear'],
  ['2026年13月', 'month'],
  ['2026-02-30', 'day'],
  ['1844〜1830', 'order'],
  ['あした', 'unreadable'],
  ['1834 10:00', 'timeNeedsDay'],
  ['天保5年 10:00', 'timeNeedsDay'],
  ['前0年', 'unreadable'],
  ['0世紀', 'unreadable'],
  ['前44年13月', 'month'],
  ['前14年〜前44年', 'order'],
  ['後14年〜前27年', 'order'],
  ['紀元前', 'unreadable'],
  ['BC', 'unreadable'],
];
assert.equal(readingOfLiteral('-0000', EDTF_DATATYPE), null, '-0000 is not used');
assert.equal(readingOfLiteral('-18XX', EDTF_DATATYPE), null, 'no negative unspecified digits');
for (const [input, code] of bad) {
  const r = parseHistoricalDate(input);
  assert.ok(r && !r.ok, `${input}: expected error, got ${JSON.stringify(r)}`);
  assert.equal(r.error, code, `${input}: error code`);
}
assert.equal(parseHistoricalDate('  '), null);

// Readings
const reading = (s: string, locale: 'ja' | 'en' = 'ja') => {
  const r = parseHistoricalDate(s);
  assert.ok(r?.ok);
  return formatReading(r.reading, locale);
};
assert.equal(reading('天保5年'), '1834年');
assert.equal(reading('天保年間'), '1830年〜1844年');
assert.equal(reading('1834年頃'), '1834年頃');
assert.equal(reading('1834年頃', 'en'), 'c. 1834');
assert.equal(reading('2026/9/10'), '2026年9月10日');
assert.equal(parseHistoricalDate('天保5年3月15日')?.ok && parseHistoricalDate('天保5年3月15日')!.ok ? (parseHistoricalDate('天保5年3月15日') as { lunar: boolean }).lunar : null, true);

assert.equal(reading('前44年'), '前44年');
assert.equal(reading('44 BC', 'en'), '44 BC');
assert.equal(reading('後14年'), '後14年');
assert.equal(reading('27 BC–AD 14'), '前27年〜後14年');
assert.equal(reading('前100年〜後150年', 'en'), '100 BC–AD 150');
assert.equal(reading('2世紀中頃'), '134年頃〜166年頃');
assert.equal(reading('前1世紀'), '前100年〜前1年');
// Stored "18XX" (entered before centuries became intervals) is written back as is, so an edit keeps it.
assert.equal(formatReading(readingOfLiteral('18XX', EDTF_DATATYPE)!, 'ja'), '18XX');

// Lexical validation
assert.ok(isValidDateLexical('-0043', XSD_GYEAR));
assert.ok(isValidDateLexical('-0043-03-15', XSD_DATE));
assert.ok(isValidDateLexical('-0026/0014', EDTF_DATATYPE));
assert.ok(isValidDateLexical('0134~/0166~', EDTF_DATATYPE));
assert.ok(!isValidDateLexical('前44年', EDTF_DATATYPE));
assert.ok(isValidDateLexical('2026-09-10', XSD_DATE));
assert.ok(!isValidDateLexical('2026/09/10', XSD_DATE));
assert.ok(!isValidDateLexical('2026-9', XSD_GYEARMONTH));
assert.ok(isValidDateLexical('1834', XSD_GYEAR));
assert.ok(!isValidDateLexical('天保5年', EDTF_DATATYPE));
assert.ok(isValidDateLexical('183X', EDTF_DATATYPE));
assert.ok(readingOfLiteral('1830/1844', EDTF_DATATYPE)?.kind === 'interval');

// Storage helpers
const P = 'http://www.w3.org/ns/prov#startedAtTime';
assert.equal(dateTextPredicate(P), 'https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#startedAtTimeText');
assert.ok(isDateTextPredicate(dateTextPredicate(P)));
assert.ok(!isDateTextPredicate('https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#appliedMethod'));
assert.equal(textForValue('1834~', ['天保年間', '天保5年頃']), '天保5年頃');
assert.equal(textForValue('1835', ['天保5年']), undefined);
// Written text pairing for ancient dates: the text is kept when it says more (a century, 頃).
assert.equal(textForValue('0134~/0166~', ['前27年頃', '2世紀中頃']), '2世紀中頃');
assert.equal(textForValue('-0043~', ['2世紀中頃', '前44年頃']), '前44年頃');
{
  const props = { [P]: [{ value: '0101~/0150~' }], [dateTextPredicate(P)]: [{ value: '後2世紀前半' }] };
  assert.equal(writtenDateText(props, P, '0101~/0150~'), '後2世紀前半');
  assert.equal(formatDateWithText('0101~/0150~', '後2世紀前半', 'ja'), '後2世紀前半（101年頃〜150年頃）');
}

// Ordering: 前44年 before 後14年, 100 BC before 44 BC (as text "-0099" > "-0043"), undated / 不明 last
{
  const values = ['1834', '0014', 'XXXX', '-0043', '0101/0200', '-0099/0000', '0134~/0166~', '-0026/0014', '0794', '1830/1844', '../1844', '18XX', '-0043-03-15'];
  const sorted = [...values, ''].sort(compareDates);
  assert.deepEqual(sorted, ['-0099/0000', '-0043', '-0043-03-15', '-0026/0014', '0014', '0101/0200', '0134~/0166~', '0794', '18XX', '1830/1844', '1834', '../1844', 'XXXX', '']);
  assert.ok(dateSortKey('-0043') < dateSortKey('0014'));
  assert.ok(dateSortKey('-0099') < dateSortKey('-0043'));
  const parsedOrder = ['後14年', '前44年', '2世紀中頃', '前1世紀末', '前27年〜後14年'].map((t) => (parseHistoricalDate(t) as { value: string }).value).sort(compareDates);
  assert.deepEqual(parsedOrder, ['-0043', '-0026/0014', '-0019~/0000~', '0014', '0134~/0166~']);
}

// Timeline instants (JS Date years are astronomical too; Date.UTC would turn year 14 into 1914)
assert.equal(dateEdge('0014')!.getUTCFullYear(), 14);
assert.equal(dateEdge('-0043')!.getUTCFullYear(), -43);
assert.equal(dateEdge('-0026/0014', 'end')!.toISOString(), '0014-12-31T00:00:00.000Z');
assert.equal(dateEdge('-0099/0000')!.toISOString(), '-000099-01-01T00:00:00.000Z');
assert.equal(dateEdge('0004-02', 'end')!.getUTCDate(), 29, 'AD 4 is a leap year');
assert.equal(dateEdge('1834-02', 'end')!.getUTCDate(), 28);
assert.equal(dateEdge('18XX', 'end')!.getUTCFullYear(), 1899);
assert.ok(dateEdge('-0043')!.getTime() < dateEdge('0014')!.getTime());
assert.equal(formatYear(-43), '前44年');
assert.equal(formatYear(14, 'en'), 'AD 14');
assert.equal(formatYear(150, 'ja', true), '後150年');

// Display (lists, detail, timeline)
const shows: Array<[string, string, string]> = [
  ['1834', '1834年', '1834'],
  ['1834-05', '1834年5月', 'May 1834'],
  ['1834-05-10', '1834年5月10日', 'May 10, 1834'],
  ['1834~', '1834年頃', 'c. 1834'],
  ['1834?', '1834年（推定）', '1834?'],
  ['1830/1844', '1830〜1844年', '1830–1844'],
  ['1834~/1840', '1834年頃〜1840年', 'c. 1834–1840'],
  ['1830/..', '1830年以降', 'from 1830'],
  ['183X', '1830年代', '1830s'],
  ['XXXX', '不明', 'unknown'],
  ['1834-05-10T00:00:00', '1834年5月10日', 'May 10, 1834'],
  ['1834-05-10T10:30:00', '1834年5月10日 10:30', 'May 10, 1834 10:30'],
  ['天保5年', '天保5年', '天保5年'],
  ['-0043', '前44年', '44 BC'],
  ['0000', '前1年', '1 BC'],
  ['0014', '後14年', 'AD 14'],
  ['0794', '794年', '794'],
  ['-0043-03-15', '前44年3月15日', 'March 15, 44 BC'],
  ['0014-08-19', '後14年8月19日', 'August 19, AD 14'],
  ['-0043~', '前44年頃', 'c. 44 BC'],
  ['-0026/0014', '前27年〜後14年', '27 BC–AD 14'],
  ['-0099/0150', '前100年〜後150年', '100 BC–AD 150'],
  ['-0043/-0013', '前44年〜前14年', '44 BC–14 BC'],
  ['0101/0200', '101〜200年', '101–200'],
  ['0134~/0166~', '134年頃〜166年頃', 'c. 134–c. 166'],
  ['-0019~/0000~', '前20年頃〜前1年頃', 'c. 20 BC–c. 1 BC'],
  ['18XX', '19世紀', '19th century'],
];
for (const [value, ja, en] of shows) {
  assert.equal(formatDateForDisplay(value, 'ja'), ja, `display ja ${value}`);
  assert.equal(formatDateForDisplay(value, 'en'), en, `display en ${value}`);
}

console.log(`test-dates: ${ok.length + bad.length} cases passed`);
