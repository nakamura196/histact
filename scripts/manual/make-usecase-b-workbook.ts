/**
 * Fictional "史料台帳" workbook for use case B of the manual videos
 * (a lab that kept its primary-source catalogue in Excel and moves it to HistAct).
 * The sheets and columns are those of HistAct's Excel template (「Excel から取り込む」).
 * All names are fictional.
 *
 *   npx tsx scripts/manual/make-usecase-b-workbook.ts
 *   → docs/manual/video/usecases/B-Excelの史料台帳から移行する/sample.xlsx
 */
import ExcelJS from 'exceljs';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const OUT = join(__dirname, '../../docs/manual/video/usecases/B-Excelの史料台帳から移行する/sample.xlsx');

const KYODO = '架空町郷土館';
const BUNSHO = '架空県立文書館';
// 名前（必須）, 種類, 説明, 所蔵機関, 成立年代, 請求記号・番号
const SOURCES: string[][] = [
  ['C村 検地帳', '一次史料', '村の田畑と名請人を記した帳面', KYODO, '寛永10年', 'KY-1'],
  ['C村 宗門人別改帳（天保5年）', '一次史料', '', KYODO, '天保5年', 'KY-12'],
  ['C村 宗門人別改帳（天保8年）', '一次史料', '', KYODO, '天保8年', 'KY-13'],
  ['C村 年貢皆済目録（天保6年）', '一次史料', '', KYODO, '天保6年', 'KY-20'],
  ['C村 村明細帳', '一次史料', '村の戸数・石高・産物の書上', KYODO, '1834年頃', 'KY-3'],
  ['C村 五人組帳', '一次史料', '', KYODO, '天保年間', 'KY-31'],
  ['C村 村絵図', '一次史料', '彩色、1 鋪', KYODO, '文政年間', 'KY-40'],
  ['C村 御用留（天保4〜7年）', '一次史料', '名主が控えた触書・廻状', KYODO, '天保4年〜7年', 'KY-52'],
  ['D村 宗門人別改帳（天保5年）', '一次史料', '', BUNSHO, '天保5年', 'BN-D-5'],
  ['D村 年貢割付状（天保4年）', '一次史料', '凶作による減免の記事あり', BUNSHO, '天保4年', 'BN-D-11'],
  ['D村 夫食拝借願', '一次史料', '飢饉時の食料拝借の願書', BUNSHO, '天保7年', 'BN-D-18'],
  ['D村 人別送り状', '一次史料', '村外への移動を記す', BUNSHO, '天保9年', 'BN-D-22'],
  ['D村 名主日記', '一次史料', '', BUNSHO, '天保年間', 'BN-D-30'],
  ['D村 寺請証文', '一次史料', '', BUNSHO, '1838年頃', 'BN-D-41'],
  ['架空郡 村々高帳', '一次史料', '郡内の村ごとの石高', BUNSHO, '天保2年', 'BN-G-1'],
];

async function main() {
  const wb = new ExcelJS.Workbook();
  const work = wb.addWorksheet('作業の記録');
  work.addRow(['記録の名前（必須）', '作業の種類', '説明', '関わった人', '開始日', '終了日', '場所・所蔵機関', '使った史料', 'できた成果']);
  const src = wb.addWorksheet('史料・成果物');
  src.addRow(['名前（必須）', '種類', '説明', '所蔵機関', '成立年代', '請求記号・番号']);
  for (const row of SOURCES) src.addRow(row);
  for (const ws of [work, src]) {
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 24));
  }
  mkdirSync(dirname(OUT), { recursive: true });
  await wb.xlsx.writeFile(OUT);
  console.log(`wrote ${OUT} (${SOURCES.length} rows)`);
}
main();
