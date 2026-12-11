/**
 * Excel import reads dates with src/lib/dates (pure; no DB).
 *   npx tsx scripts/dev/test-convert-dates.ts
 */
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { EDTF_DATATYPE, XSD_GYEAR, dateTextPredicate } from '../../src/lib/dates';
import { SHEETS, SOURCE_COLUMNS, WORK_COLUMNS, convertWorkbook } from '../../src/lib/excel/workbook';

const PROV = 'http://www.w3.org/ns/prov#';
const wb = new ExcelJS.Workbook();
const work = wb.addWorksheet(SHEETS.work);
work.addRow([...WORK_COLUMNS]);
work.addRow(['戸数の調査', '史料の調査・収集', '', '', '天保5年', '天保年間', '', '', '']);
work.addRow(['読めない日付', '', '', '', '天保99年', '', '', '', '']);
const src = wb.addWorksheet(SHEETS.source);
src.addRow([...SOURCE_COLUMNS]);
src.addRow(['宗門人別改帳', '一次史料', '', '', '1834年頃', '']);
// Ancient dates (C-03): years BC are astronomical, centuries are intervals.
work.addRow(['属州の再編', '史料の調査・収集', '', '', '前27年', '後14年', '', '', '']);
src.addRow(['架空の顕彰碑', '一次史料', '', '', '後2世紀中頃', '']);

const bad = convertWorkbook(wb, { projectId: 'zztest', graphUri: 'https://example.org/zztest/', existing: [] });
assert.equal(bad.errors.length, 1, JSON.stringify(bad.errors));
assert.equal(bad.errors[0].column, '開始日');

work.spliceRows(3, 1);
const r = convertWorkbook(wb, { projectId: 'zztest', graphUri: 'https://example.org/zztest/', existing: [] });
assert.deepEqual(r.errors, []);
const act = r.subjects.find((s) => s.props[`${PROV}startedAtTime`])!;
assert.deepEqual(act.props[`${PROV}startedAtTime`], [{ type: 'literal', value: '1834', datatype: XSD_GYEAR }]);
assert.equal(act.props[dateTextPredicate(`${PROV}startedAtTime`)][0].value, '天保5年');
assert.equal(act.props[`${PROV}endedAtTime`][0].value, '1830/1844');
assert.equal(act.props[`${PROV}endedAtTime`][0].type === 'literal' && act.props[`${PROV}endedAtTime`][0].datatype, EDTF_DATATYPE);
const ent = r.subjects.find((s) => s.props['http://schema.org/dateCreated'])!;
assert.equal(ent.props['http://schema.org/dateCreated'][0].value, '1834~');
assert.equal(ent.props[dateTextPredicate('http://schema.org/dateCreated')][0].value, '1834年頃');
const roman = r.subjects.find((s) => s.props[`${PROV}startedAtTime`]?.[0].value === '-0043' || s.props[`${PROV}startedAtTime`]?.[0].value === '-0026')!;
assert.deepEqual(roman.props[`${PROV}startedAtTime`], [{ type: 'literal', value: '-0026', datatype: XSD_GYEAR }]);
assert.deepEqual(roman.props[`${PROV}endedAtTime`], [{ type: 'literal', value: '0014', datatype: XSD_GYEAR }]);
assert.equal(roman.props[dateTextPredicate(`${PROV}startedAtTime`)], undefined, '前27年 says nothing more than -0026');
const stone = r.subjects.find((s) => s.props['http://schema.org/dateCreated']?.[0].value === '0134~/0166~')!;
assert.ok(stone, 'inscription dated 後2世紀中頃');
assert.equal(stone.props[dateTextPredicate('http://schema.org/dateCreated')][0].value, '後2世紀中頃');
console.log('test-convert-dates: ok');
