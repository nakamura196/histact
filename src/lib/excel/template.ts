/**
 * The 「Excel から取り込む」 template: sheets 作業の記録 / 史料・成果物 / 参加者（参照用）/ 使い方,
 * a filled example row (starting with （記入例）, never imported) and dropdowns for the kinds.
 *
 * Built where it is downloaded: in the browser (lazy chunk with exceljs) and by
 * `hisrepo excel template`. Participants come from GET /api/projects/{id}/convert/participants.
 */
import ExcelJS from 'exceljs';
import { EXAMPLE_MARK, SHEETS, SOURCE_COLUMNS, WORK_COLUMNS, sourceKindNames, workKindNames } from './workbook';

export type TemplateParticipant = { name: string; page: string; permission: string };

const INPUT_ROWS = 200;

export function templateFileName(projectId: string): string {
  return `${projectId}_excel_template.xlsx`;
}

export async function buildTemplate(participants: TemplateParticipant[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  const header = (ws: ExcelJS.Worksheet) => {
    const row = ws.getRow(1);
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5597' } };
      c.alignment = { vertical: 'middle', wrapText: true };
    });
    row.height = 30;
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };
  const example = (ws: ExcelJS.Worksheet) => {
    const row = ws.getRow(2);
    row.font = { italic: true, color: { argb: 'FF7F7F7F' } };
  };
  const list = (ws: ExcelJS.Worksheet, col: string, names: string[], strict: boolean) => {
    for (let r = 2; r <= INPUT_ROWS + 1; r++) {
      ws.getCell(`${col}${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`"${names.join(',')}"`],
        showErrorMessage: strict,
        errorTitle: '一覧から選んでください',
        error: '一覧にある言葉から選んでください',
      };
    }
  };
  const people = participants.map((p) => p.name).filter(Boolean);

  // 作業の記録
  const work = wb.addWorksheet(SHEETS.work);
  work.columns = WORK_COLUMNS.map((h, i) => ({ header: h, width: [34, 22, 36, 24, 14, 14, 26, 30, 26][i] }));
  work.addRow([
    `${EXAMPLE_MARK}架空市立歴史資料館での文書調査`,
    workKindNames()[0],
    'A村関係文書の所在確認と撮影（この行は取り込まれません）',
    people[0] ?? '史料 花子',
    '2026-05-12',
    '2026-05-12',
    '架空市立歴史資料館',
    'A村 宗門人別改帳（天保5年）',
    '',
  ]);
  example(work);
  header(work);
  list(work, 'B', workKindNames(), true);
  if (people.length) list(work, 'D', people, false);
  for (let r = 2; r <= INPUT_ROWS + 1; r++) for (const c of ['E', 'F']) work.getCell(`${c}${r}`).numFmt = '@';

  // 史料・成果物
  const src = wb.addWorksheet(SHEETS.source);
  src.columns = SOURCE_COLUMNS.map((h, i) => ({ header: h, width: [34, 22, 40, 26, 16, 16][i] }));
  src.addRow([`${EXAMPLE_MARK}A村 宗門人別改帳（天保5年）`, sourceKindNames()[0], '村の戸口を記した帳面（この行は取り込まれません）', '架空市立歴史資料館', '天保5年', 'A-12-3']);
  example(src);
  header(src);
  list(src, 'B', sourceKindNames(), true);
  for (let r = 2; r <= INPUT_ROWS + 1; r++) src.getCell(`E${r}`).numFmt = '@';

  // 参加者（参照用）
  const ppl = wb.addWorksheet(SHEETS.people);
  ppl.columns = [
    { header: '名前', width: 24 },
    { header: 'GakuNin RDM のページ', width: 44 },
    { header: '権限', width: 10 },
  ];
  for (const p of participants) ppl.addRow([p.name, p.page, p.permission]);
  if (!participants.length) ppl.addRow(['（ブラウザでサインインしてテンプレートを入手すると、参加者が並びます）']);
  header(ppl);

  // 使い方
  const help = wb.addWorksheet('使い方');
  help.columns = [{ header: 'このファイルの使い方', width: 100 }];
  [
    '1. 「作業の記録」シートに、1 行に 1 つの作業を書きます。「記録の名前」だけは必ず入れてください。',
    '2. 「作業の種類」は一覧から選びます。空欄なら「作業（種類を決めない）」になります。',
    '3. 日付は 1834、1834-05、2026/9/10、天保5年、1834年頃、天保年間 のように書きます（年号や「頃」は書いたとおりにも残ります）。',
    '4. 関わった人・場所・所蔵機関・使った史料は名前で書きます。複数あるときは「、」で区切ります。',
    '   HistAct にまだない名前は、取り込むときに新しく登録されます（取り込む前の確認画面に出ます）。',
    '5. 史料の所蔵機関や成立年代も入れたいときは、「史料・成果物」シートに書きます。',
    `6. 「${EXAMPLE_MARK}」で始まる行は見本です。取り込まれません。`,
    '7. 同じファイルをもう一度取り込んでも、同じ記録が二重にできることはありません。',
  ].forEach((line) => help.addRow([line]));
  header(help);

  
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
