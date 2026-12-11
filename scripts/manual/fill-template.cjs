/**
 * Fill the downloaded Excel template with fictional rows for the manual (chapter 8).
 *   node scripts/manual/fill-template.cjs <template.xlsx> <out.xlsx>
 */
const ExcelJS = require('exceljs');

(async () => {
  const [src, out] = process.argv.slice(2);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(src);
  const acts = wb.getWorksheet('作業の記録');
  // 記録の名前, 作業の種類, 説明, 関わった人, 開始日, 終了日, 場所・所蔵機関, 使った史料, できた成果
  const rows = [
    ['架空町郷土館での村絵図の調査', '史料の調査・収集', '村絵図 2 点を閲覧・撮影', '史料 花子、文書 太郎', '2026/9/12', '2026/9/12', '架空町郷土館', 'A村 年貢割付状（天保6年）', ''],
    ['五人組帳の翻刻', '史料の編集（翻刻・校訂）', '', '文書 太郎', '2026/9/15', '', '', 'B村 五人組帳（天保7年）', ''],
    ['五人組帳からの家数の書き出し', '情報の取り出し', '', '史料 花子', '2026年9月20日', '', '', 'B村 五人組帳（天保7年）', ''],
  ];
  rows.forEach((r, i) => r.forEach((v, c) => { acts.getRow(3 + i).getCell(c + 1).value = v || null; }));
  const ents = wb.getWorksheet('史料・成果物');
  // 名前, 種類, 説明, 所蔵機関, 成立年代, 請求記号・番号
  const erows = [
    ['B村 村絵図', '一次史料', '村の田畑と家並みを描いた絵図', '架空町郷土館', '天保年間', 'K-2'],
    ['B村 村入用帳', '一次史料', '', '架空県立文書館', '1834年頃', 'B-4-1'],
  ];
  erows.forEach((r, i) => r.forEach((v, c) => { ents.getRow(3 + i).getCell(c + 1).value = v || null; }));
  await wb.xlsx.writeFile(out);
  console.log('filled', out);
})();
