/**
 * Screenshots for docs/manual/README.md (LOCAL DEMO ONLY, fictional data).
 *
 *   zsh scripts/manual/prepare-demo.zsh        # reset + seed demo1 first (chapters change the data, run in order)
 *   node scripts/manual/capture-screens.cjs     # all chapters
 *   node scripts/manual/capture-screens.cjs ch3 ch4
 *
 * Needs the mock RDM (port 4091) and the demo app (port 3901); see prepare-demo.zsh.
 */
const fs = require('fs');
const path = require('path');
const { P, REPO, IMG, launch, go, mark, scrollTo, shot, field, NS } = require('./lib.cjs');

const STATE = path.join(__dirname, '.state.json');
const S = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {}; // URLs of records created on the way

/** Path of a saved URL, always in Japanese (the app drops /ja from some links). */
const ja = (u) => { const p = new URL(u).pathname; return p.startsWith('/ja/') ? p : `/ja${p}`; };
const byText = (page, text, exact = true) => page.getByText(text, { exact });
const btn = (page, name, exact = true) => page.getByRole('button', { name, exact });
const link = (page, name, exact = true) => page.getByRole('link', { name, exact });

/** Pick a suggestion in a name field (場所, 使った史料, 関わった人). */
async function suggest(page, predicate, typed, optionText, i = 0) {
  const input = page.locator(field(predicate, i));
  await input.click();
  await input.pressSequentially(typed, { delay: 30 });
  await page.waitForTimeout(1200);
  if (optionText) await page.getByRole('option').filter({ hasText: optionText }).first().click();
}

async function trash(page) {
  await go(page, `${P}/trash`, 3000);
  const restore = btn(page, /^元に戻す/, false).first();
  await mark(page, restore);
  await shot(page, '06-trash');
  await restore.click();
  await page.waitForTimeout(2500);
  await shot(page, '06-trash-restored');
}

const chapters = {
  async ch1() {
    const anon = await launch({ cookie: false });
    await go(anon.page, '/ja');
    await mark(anon.page, anon.page.getByRole('main').getByRole('button', { name: 'サインイン' }).or(anon.page.getByRole('main').getByRole('link', { name: 'サインイン' })));
    await shot(anon.page, '01-signin');
    await anon.browser.close();

    const { browser, page } = await launch();
    await go(page, '/ja');
    await mark(page, link(page, '開く'));
    await shot(page, '01-projects');

    await go(page, P);
    await shot(page, '01-dashboard');
    await mark(page, [page.getByRole('navigation').getByRole('button', { name: /記録する/ }).or(page.getByRole('button', { name: /^記録する/ })), page.getByRole('button', { name: /^閲覧する/ }), page.getByRole('button', { name: /^設定・入出力/ })]);
    await shot(page, '01-menu');
    await page.getByRole('button', { name: /^記録する/ }).click();
    await page.waitForTimeout(800);
    await mark(page, page.getByRole('menuitem', { name: /ファイル（GakuNin RDM）/ }).or(link(page, /ファイル（GakuNin RDM）/, false)).first());
    await shot(page, '01-menu-record');
    await browser.close();
  },

  async ch0() {
    const { browser, page } = await launch();
    await go(page, `${P}/timeline`, 3500);
    await btn(page, /^現代/, false).click();
    await page.waitForTimeout(1500);
    await page.evaluate(() => scrollTo(0, 0));
    const legend = await page.getByText('問いを立てる', { exact: true }).first().boundingBox();
    const chart = await page.locator('.vis-timeline').first().boundingBox();
    await shot(page, '00-flow', { fullPage: true, clip: { x: 0, y: legend.y - 30, width: 1280, height: chart.y + chart.height - legend.y + 50 } });
    await browser.close();
  },

  async ch2() {
    const { browser, page } = await launch();
    await go(page, `${P}/profiles`);
    await mark(page, btn(page, '標準の入力項目を入れる'));
    await shot(page, '02-profiles');
    await btn(page, '標準の入力項目を入れる').click();
    await page.waitForTimeout(2500);
    await shot(page, '02-standard-installed');

    // 一次史料 の設定を編集
    const edit = page.locator('div')
      .filter({ has: page.getByText('使う種類: 一次史料', { exact: false }) })
      .filter({ has: page.getByRole('link', { name: '編集' }).or(page.getByRole('button', { name: '編集' })) })
      .last()
      .getByRole('link', { name: '編集' }).or(page.getByRole('button', { name: '編集' }));
    await page.evaluate(() => scrollTo(0, 0));
    await mark(page, edit.first());
    await shot(page, '02-edit-link');
    await edit.first().click();
    await page.waitForTimeout(3000);
    const quick = btn(page, /所蔵機関/, false).first();
    await scrollTo(page, page.getByText('歴史研究でよく使う項目', { exact: false }), 140);
    await mark(page, quick);
    await shot(page, '02-quick-add');
    await quick.click();
    await page.waitForTimeout(1000);
    const save = btn(page, '保存');
    await scrollTo(page, save, 520);
    const idx = await page.locator('input').evaluateAll((els) => els.findIndex((e) => e.value === '所蔵機関'));
    await mark(page, [page.locator('input').nth(idx), save]);
    await shot(page, '02-added-field');
    await save.click();
    await page.waitForTimeout(2500);
    await shot(page, '02-saved');

    await go(page, `${P}/entities/new`);
    await byText(page, '一次史料').first().click();
    await page.waitForTimeout(1500);
    await scrollTo(page, page.locator('[data-field="http://schema.org/holdingArchive"]'), 330);
    await mark(page, page.locator('[data-field="http://schema.org/holdingArchive"]'), { pad: 8 });
    await shot(page, '02-form-result');
    await browser.close();
  },
  async ch3() {
    const { browser, page } = await launch();
    await go(page, P);
    await mark(page, link(page, '作業を記録する').or(btn(page, '作業を記録する')).first());
    await shot(page, '03-start');
    await link(page, '作業を記録する').or(btn(page, '作業を記録する')).first().click();
    await page.waitForTimeout(2500);
    await mark(page, page.getByRole('radio').filter({ hasText: '資料館での調査、撮影、複写の入手など' }));
    await shot(page, '03-kind-cards');
    await page.getByRole('radio').filter({ hasText: '資料館での調査、撮影、複写の入手など' }).first().click();
    await page.waitForTimeout(1500);

    await page.locator(field(NS.label)).fill('架空県立文書館での名主家文書の調査');
    await page.locator(field(NS.description)).fill('名主家文書のうち、天保期の村入用帳と五人組帳を閲覧・撮影した。');
    // 昔の日付の書き方（見本）
    await page.locator(field(NS.started)).fill('天保5年');
    await page.locator(field(NS.ended)).fill('1834年頃');
    await page.locator(field(NS.ended)).blur();
    await page.waitForTimeout(800);
    await scrollTo(page, page.getByText('開始日', { exact: true }), 150);
    await mark(page, [page.getByText('天保5年 → 1834年として並べます', { exact: false }), page.getByText('1834年頃として記録します', { exact: false })]);
    await shot(page, '03-date-era');
    await page.locator(field(NS.started)).fill('2026年9月10日');
    await page.locator(field(NS.ended)).fill('2026/9/11');
    await page.locator(field(NS.ended)).blur();
    await page.waitForTimeout(800);
    await scrollTo(page, page.getByText('タイトル', { exact: true }), 150);
    await mark(page, [page.locator(field(NS.started)), page.getByText('2026年9月10日として記録します', { exact: false })]);
    await shot(page, '03-form-top');

    // 場所をその場で登録
    await suggest(page, NS.location, '架空県立文書館');
    await scrollTo(page, page.locator(field(NS.location)), 220);
    await mark(page, page.getByRole('option').filter({ hasText: '新しく登録' }));
    await shot(page, '03-place-new');
    await page.getByRole('option').filter({ hasText: '新しく登録' }).first().click();
    await page.waitForTimeout(1000);
    await mark(page, btn(page, '登録して選ぶ'));
    await shot(page, '03-place-dialog');
    await btn(page, '登録して選ぶ').click();
    await page.waitForTimeout(1500);

    // 使った史料
    await suggest(page, NS.used, '宗門');
    await scrollTo(page, page.locator(field(NS.used)), 220);
    await mark(page, page.getByRole('option').filter({ hasText: 'A村 宗門人別改帳（天保5年）' }).first());
    await shot(page, '03-used');
    await page.getByRole('option').filter({ hasText: 'A村 宗門人別改帳（天保5年）' }).first().click();
    await page.waitForTimeout(800);

    // 関わった人: 登録済みの人と、その場で登録する人
    await suggest(page, NS.agent, '史料', '史料 花子');
    await page.waitForTimeout(600);
    await btn(page, 'もう1つ入れる').last().click();
    await page.waitForTimeout(500);
    await suggest(page, NS.agent, '古文書 三郎', null, 1);
    await page.getByRole('option').filter({ hasText: '新しく登録' }).first().click();
    await page.waitForTimeout(800);
    const dialog = page.getByRole('dialog');
    if (await dialog.getByText('人・組織').count()) {} // the dialog title shows the kind
    await shot(page, '03-person-dialog');
    await btn(page, '登録して選ぶ').click();
    await page.waitForTimeout(1500);

    await scrollTo(page, page.getByText('場所・所蔵機関', { exact: true }).first(), 130);
    await mark(page, [page.locator('[data-field="http://www.w3.org/ns/prov#atLocation"]'), page.locator('[data-field="http://www.w3.org/ns/prov#used"]')]);
    await shot(page, '03-form-filled');
    const submit = btn(page, '登録する');
    await scrollTo(page, submit, 600);
    await mark(page, submit);
    await shot(page, '03-submit');
    await submit.click();
    await page.waitForURL(/activities\/[^/]+$/, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(3000);
    S.activity = page.url();
    fs.writeFileSync(path.join(__dirname, '.state.json'), JSON.stringify(S));
    await shot(page, '03-detail');

    // 間違えたとき: タイトルなしで登録
    await go(page, `${P}/activities/new`);
    await page.getByRole('radio').filter({ hasText: '資料館での調査、撮影、複写の入手など' }).first().click();
    await page.waitForTimeout(1200);
    await page.locator(field(NS.started)).fill('きのう');
    await btn(page, '登録する').click();
    await page.waitForTimeout(1500);
    await shot(page, '03-error-title');
    await scrollTo(page, page.locator(field(NS.started)), 200);
    await mark(page, page.getByText('日付として読めませんでした', { exact: false }).first());
    await shot(page, '09-date-error');
    await browser.close();
  },
  async ch4() {
    const { browser, page } = await launch();
    await go(page, P);
    const start = link(page, '史料・成果物を登録').or(btn(page, '史料・成果物を登録')).first();
    await mark(page, start);
    await shot(page, '04-start');
    await start.click();
    await page.waitForTimeout(2500);
    const card = page.getByRole('radio').filter({ hasText: '古文書、帳簿、日記、碑文など' }).first();
    await mark(page, card);
    await shot(page, '04-kind-cards');
    await card.click();
    await page.waitForTimeout(1500);
    await page.locator(field(NS.label)).fill('B村 五人組帳（天保7年）');
    await page.locator('[id="field-http://schema.org/dateCreated-0"]').fill('天保7年');
    await page.locator('[id="field-http://schema.org/identifier-0"]').fill('B-3-7');
    await page.locator(field(NS.description)).fill('五人組ごとの家と構成員を記した帳面。');
    await suggest(page, 'http://schema.org/holdingArchive', '文書館', '架空県立文書館');
    await page.waitForTimeout(800);
    await scrollTo(page, page.getByText('タイトル', { exact: true }), 130);
    await mark(page, [page.locator('[id="field-http://schema.org/dateCreated-0"]'), page.locator('[data-field="http://schema.org/holdingArchive"]')]);
    await shot(page, '04-form');
    const submit = btn(page, '登録する');
    await submit.click();
    await page.waitForURL(/entities\/[^/]+$/, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(3000);
    S.source = page.url();
    fs.writeFileSync(STATE, JSON.stringify(S));
    await shot(page, '04-detail');

    const add = btn(page, '既存の作業に追加');
    await scrollTo(page, page.getByText('この記録を使った作業', { exact: true }).first(), 140);
    await mark(page, add);
    await shot(page, '04-add-existing-button');
    await add.click();
    await page.waitForTimeout(1500);
    const dlg = page.getByRole('dialog');
    await dlg.locator('input[type="search"], input[type="text"]').first().pressSequentially('名主家', { delay: 30 });
    await page.waitForTimeout(1000);
    const choice = dlg.getByText('架空県立文書館での名主家文書の調査', { exact: false }).first();
    await choice.click();
    await page.waitForTimeout(500);
    await mark(page, [choice, dlg.getByRole('button', { name: '追加する' })]);
    await shot(page, '04-add-existing-dialog');
    await dlg.getByRole('button', { name: '追加する' }).click();
    await page.waitForTimeout(2500);
    await scrollTo(page, page.getByText('この記録を使った作業', { exact: true }).first(), 140);
    await mark(page, page.getByRole('link', { name: '架空県立文書館での名主家文書の調査' }).first());
    await shot(page, '04-used-by');
    await browser.close();
  },

  async ch5() {
    const { browser, page } = await launch();
    await go(page, ja(S.source));
    const attach = btn(page, 'ファイルを添付');
    await scrollTo(page, page.getByRole('heading', { name: /添付ファイル/ }).first(), 140);
    await mark(page, attach);
    await shot(page, '05-attach-button');
    await attach.click();
    await page.waitForTimeout(1200);
    await mark(page, btn(page, 'ファイルを選ぶ'));
    await shot(page, '05-attach-dialog');
    await page.locator('input[type=file]').first().setInputFiles(path.join(__dirname, 'assets/gonin-gumi-cho_p1.jpg'));
    await page.waitForTimeout(1000);
    await mark(page, btn(page, /件を添付する/, false));
    await shot(page, '05-attach-selected');
    await btn(page, /件を添付する/, false).click();
    await page.waitForTimeout(3500);
    await scrollTo(page, page.getByRole('heading', { name: /添付ファイル/ }).first(), 140);
    await mark(page, page.getByRole('link', { name: /RDM で開く/ }).or(btn(page, /RDM で開く/, false)).first());
    await shot(page, '05-attached');
    const thumb = btn(page, /を大きく表示$/, false).first();
    await mark(page, thumb);
    await shot(page, '05-thumbnail');
    await thumb.click();
    await page.waitForTimeout(3000);
    const dlg = page.getByRole('dialog');
    await mark(page, [dlg.getByRole('link', { name: /RDM で開く/ }).or(dlg.getByRole('button', { name: /RDM で開く/ })).first(), dlg.getByRole('button', { name: '閉じる', exact: true }).last()]);
    await shot(page, '05-preview-large');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(800);
    await btn(page, '外す').first().click();
    await page.waitForTimeout(800);
    await mark(page, [btn(page, '外す').last(), btn(page, 'RDM からも削除', false)]);
    await shot(page, '05-detach-confirm');
    await btn(page, 'RDM からも削除', false).click();
    await page.waitForTimeout(800);
    await mark(page, page.getByText('を GakuNin RDM から完全に削除しますか', { exact: false }).locator('xpath=ancestor::div[1]'));
    await shot(page, '05-rdm-delete-warning');
    // 実際には消さない（6 章以降で使う）
    await btn(page, 'やめる').first().click().catch(() => {});
    await page.waitForTimeout(800);
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, '05-source-detail-full', { fullPage: true });
    await browser.close();
  },

  async ch6() {
    const { browser, page } = await launch();
    const src = ja(S.source);
    await go(page, src);
    const edit = link(page, '編集').or(btn(page, '編集')).first();
    await mark(page, edit);
    await shot(page, '06-edit-button');
    await edit.click();
    await page.waitForTimeout(2500);
    await page.locator(field(NS.label)).fill('B村 五人組帳（天保8年）');
    await page.locator(field(NS.label)).blur();
    await page.waitForTimeout(500);
    const save = btn(page, '保存');
    await scrollTo(page, page.getByText('タイトル', { exact: true }), 170);
    await mark(page, page.locator(field(NS.label)));
    await shot(page, '06-edit-title');
    await scrollTo(page, save, 450);
    await mark(page, [page.getByText('未保存の変更', { exact: false }).first(), save]);
    await shot(page, '06-edit-form');
    await save.click();
    await page.waitForTimeout(3000);

    await btn(page, /その他の操作/, false).click();
    await page.waitForTimeout(600);
    const hist = page.getByRole('menuitem', { name: /変更履歴/ }).or(link(page, '変更履歴')).first();
    await mark(page, hist);
    await shot(page, '06-more-menu');
    await hist.click();
    await page.waitForTimeout(3000);
    S.history = page.url();
    fs.writeFileSync(STATE, JSON.stringify(S));
    await shot(page, '06-history');
    const back = btn(page, /この版に戻す/, false).first();
    await mark(page, back);
    await shot(page, '06-history-restore-button');
    await back.click();
    await page.waitForTimeout(1200);
    await mark(page, btn(page, '元に戻す'));
    await shot(page, '06-history-restore-confirm');
    await btn(page, '元に戻す').click();
    await page.waitForTimeout(2500);
    await shot(page, '06-history-restored');

    // 削除 → 削除した記録から戻す
    await go(page, src);
    await btn(page, /その他の操作/, false).click();
    await page.waitForTimeout(600);
    const del = page.getByRole('menuitem', { name: /削除/ }).or(btn(page, /^削除/, false)).first();
    await mark(page, del);
    await shot(page, '06-delete-menu');
    await del.click();
    await page.waitForTimeout(1000);
    await mark(page, btn(page, '削除する'));
    await shot(page, '06-delete-confirm');
    await btn(page, '削除する').click();
    await page.waitForTimeout(2500);
    await shot(page, '06-deleted-toast');
    await trash(page);
    await browser.close();
  },
  async ch7() {
    const { browser, page } = await launch();
    await go(page, P);
    const box = page.getByPlaceholder('このプロジェクトを検索');
    await box.click();
    await box.pressSequentially('五人組', { delay: 40 });
    await mark(page, box);
    await shot(page, '07-search-box');
    await box.press('Enter');
    await page.waitForTimeout(3000);
    await shot(page, '07-search-results');
    await go(page, `${P}/search?q=${encodeURIComponent('しゅうもん')}`, 3000);
    await mark(page, page.getByText('よみに一致', { exact: true }).first());
    await shot(page, '07-search-reading');

    await go(page, P);
    await btn(page, /^閲覧する/, false).click();
    await page.waitForTimeout(600);
    await mark(page, page.getByRole('menuitem', { name: /種類別の一覧/ }).or(link(page, '種類別の一覧', false)).first());
    await shot(page, '07-browse-menu');
    await page.getByRole('menuitem', { name: /種類別の一覧/ }).or(link(page, '種類別の一覧', false)).first().click();
    await page.waitForTimeout(3000);
    await btn(page, '史料・成果物').or(page.getByRole('tab', { name: '史料・成果物' })).first().click().catch(() => {});
    await page.waitForTimeout(1500);
    await mark(page, page.getByRole('link', { name: /一次史料/ }).first());
    await shot(page, '07-kinds');
    await page.getByRole('link', { name: /一次史料/ }).first().click();
    await page.waitForTimeout(3000);
    await shot(page, '07-kind-list');

    await go(page, `${P}/timeline`, 3500);
    const edo = btn(page, /^江戸時代/, false);
    await edo.click();
    await page.waitForTimeout(2000);
    await scrollTo(page, page.getByText('表示する時代', { exact: true }), 130);
    await mark(page, edo);
    await shot(page, '07-timeline-edo');
    const now = btn(page, /^現代/, false);
    await now.click();
    await page.waitForTimeout(2000);
    await scrollTo(page, page.getByText('表示する時代', { exact: true }), 130);
    await mark(page, now);
    await shot(page, '07-timeline-now');
    await btn(page, '表').click();
    await page.waitForTimeout(1500);
    await shot(page, '07-timeline-table');

    // つながり: 歴史叙述から根拠をたどる
    await go(page, `${P}/search?q=${encodeURIComponent('二段階')}`, 3000);
    await page.getByRole('link', { name: 'A村の人口減少は二段階で進んだ' }).first().click();
    await page.waitForTimeout(3500);
    const sec = page.getByText('つながり', { exact: true }).first();
    await scrollTo(page, sec, 130);
    await shot(page, '07-network');
    await page.getByRole('combobox').filter({ hasText: '段先まで' }).first().selectOption({ label: '2 段先まで' });
    await page.waitForTimeout(2500);
    await btn(page, '表').click();
    await page.waitForTimeout(1500);
    await scrollTo(page, sec, 130);
    await mark(page, [page.getByRole('combobox').filter({ hasText: '段先まで' }).first(), btn(page, '表')]);
    await shot(page, '07-network-table');
    await browser.close();
  },

  async ch8() {
    const { browser, page } = await launch();
    await go(page, `${P}/convert`);
    const tpl = page.getByRole('button', { name: /テンプレートをダウンロード/ }).or(page.getByRole('link', { name: /テンプレートをダウンロード/ })).first();
    await mark(page, tpl);
    await shot(page, '08-convert');
    const [dl] = await Promise.all([page.waitForEvent('download'), tpl.click()]);
    const tmpl = path.join(__dirname, '.template.xlsx');
    await dl.saveAs(tmpl);
    const filled = path.join(__dirname, '.filled.xlsx');
    require('child_process').execFileSync('node', [path.join(__dirname, 'fill-template.cjs'), tmpl, filled], { cwd: REPO, stdio: 'inherit' });
    await page.locator('input[type=file]').first().setInputFiles(filled);
    await page.waitForTimeout(1000);
    const check = btn(page, '取り込む内容を確認する');
    await scrollTo(page, check, 400);
    await mark(page, check);
    await shot(page, '08-file-selected');
    await check.click();
    await page.waitForTimeout(4000);
    await scrollTo(page, page.getByText('新しく入る記録', { exact: false }).first(), 330);
    await shot(page, '08-preview');
    const confirm = btn(page, 'この内容で取り込む');
    await scrollTo(page, confirm, 500);
    await mark(page, confirm);
    await shot(page, '08-preview-confirm');
    await confirm.click();
    await page.waitForTimeout(5000);
    const done = page.getByText('取り込みました。', { exact: false }).first();
    await scrollTo(page, done, 300);
    await mark(page, done);
    await shot(page, '08-imported');

    await go(page, `${P}/export`);
    await mark(page, [page.getByText('Excel で見る → CSV', { exact: false }).first(), btn(page, 'CSV をダウンロード').or(link(page, 'CSV をダウンロード')).first()]);
    await shot(page, '08-export');
    await browser.close();
  },

  async ch9() {
    // 同時に直してしまった
    const a = await launch();
    const b = await launch();
    const act = ja(S.activity);
    await go(a.page, `${act}/edit`, 3000);
    await go(b.page, `${act}/edit`, 3000);
    const aText = '名主家文書のうち、天保期の村入用帳と五人組帳を閲覧・撮影した（全 42 丁）。';
    const aDesc = a.page.locator(field(NS.description));
    // 再実行でも必ず変更になるように（同じ内容だと保存されず、競合が起きない）
    await aDesc.fill((await aDesc.inputValue()) === aText ? aText.replace('42', '43') : aText);
    await btn(a.page, '保存').click();
    await a.page.waitForTimeout(2500);
    const bLabel = b.page.locator(field(NS.label));
    const bText = '架空県立文書館での名主家文書の調査（2日間）';
    await bLabel.fill((await bLabel.inputValue()) === bText ? bText.replace('2日間', '9月10〜11日') : bText);
    await btn(b.page, '保存').click();
    await b.page.waitForTimeout(2500);
    await scrollTo(b.page, b.page.getByText('ほかの人が先に保存しました', { exact: false }).first(), 200);
    await b.page.getByText('あなたの入力を残す項目', { exact: false }).first().waitFor({ timeout: 30000 });
    await mark(b.page, [b.page.getByText('相手の変更をそのまま取り込む項目', { exact: false }).first(), btn(b.page, '自分の入力を残したまま最新を取り込む')]);
    await shot(b.page, '09-conflict');

    // 同じ項目（説明）を両方が直したとき: 残すほうを選ぶ
    await go(a.page, `${act}/edit`, 3000);
    await go(b.page, `${act}/edit`, 3000);
    const aDesc2 = a.page.locator(field(NS.description));
    const aText2 = '名主家文書のうち、天保期の村入用帳・五人組帳・宗門人別改帳を閲覧・撮影した。';
    await aDesc2.fill((await aDesc2.inputValue()) === aText2 ? aText2.replace('閲覧', '閲覧し、一部を') : aText2);
    await btn(a.page, '保存').click();
    await a.page.waitForTimeout(2500);
    const bDesc = b.page.locator(field(NS.description));
    const bText2 = '名主家文書のうち、天保期の村入用帳と五人組帳を閲覧・撮影した。撮影は 2 日目の午後に終えた。';
    await bDesc.fill((await bDesc.inputValue()) === bText2 ? bText2.replace('午後', '午前') : bText2);
    await btn(b.page, '保存').click();
    await b.page.waitForTimeout(2500);
    const choose = b.page.locator('[data-merge-field]').first();
    await choose.waitFor({ timeout: 30000 });
    await choose.locator('label').filter({ hasText: '自分の入力' }).first().click();
    await b.page.waitForTimeout(500);
    await scrollTo(b.page, b.page.getByText('ほかの人が先に保存しました', { exact: false }).first(), 130);
    await mark(b.page, [choose, btn(b.page, '自分の入力を残したまま最新を取り込む')]);
    await shot(b.page, '09-conflict-choose');
    await a.browser.close();
    await b.browser.close();

    // 見つからない
    const { browser, page } = await launch();
    await go(page, `${P}/search?q=${encodeURIComponent('ごにんぐみ')}`, 3000);
    await mark(page, [page.getByText('見つかりませんでした', { exact: false }).first(), page.getByText('読み（ひらがな・カタカナ）で見つかるのは', { exact: false }).first()], { pad: 3 });
    await shot(page, '09-not-found');
    await browser.close();

    // ログインの有効期限
    // 非公開のプロジェクトは、期限切れのまま開くとサインインの画面になる。開いている間に切れた場合を撮る:
    // 有効なセッションで入力画面を開き、期限切れのセッションに差し替えてから保存する。
    const exp = await launch();
    const cookie = require('child_process').execFileSync('npx', ['tsx', path.join(__dirname, 'expired-cookie.ts')], {
      cwd: REPO, encoding: 'utf8',
    }).trim();
    await go(exp.page, `${ja(S.source)}/edit`, 3000);
    await exp.ctx.clearCookies();
    await exp.ctx.addCookies([{ name: 'histact_session', value: cookie, domain: 'localhost', path: '/' }]);
    await exp.page.locator(field(NS.description)).fill('五人組ごとの家と構成員を記した帳面。表紙欠。');
    await btn(exp.page, '保存').click();
    await exp.page.waitForTimeout(2500);
    const relogin = btn(exp.page, 'サインインし直す');
    await scrollTo(exp.page, relogin, 300);
    await mark(exp.page, relogin);
    await shot(exp.page, '09-relogin');
    // 期限切れのまま非公開のプロジェクトを開いたとき
    await go(exp.page, P, 3000);
    await mark(exp.page, btn(exp.page, /でサインイン$/, false).or(link(exp.page, /でサインイン$/, false)).first());
    await shot(exp.page, '09-signin-expired');
    await exp.browser.close();
  },

  async ch10() {
    const { browser, page } = await launch();
    await go(page, '/ja/profile', 3000);
    const dev = page.getByText('開発者向け（API キーなど）', { exact: false }).first();
    await dev.click();
    await page.waitForTimeout(2000);
    // ほかのローカル検証用プロジェクトが並ぶ一覧は写さない（説明文まで）
    await page.evaluate(() => scrollTo(0, 0));
    await mark(page, btn(page, /キーを発行/, false));
    const docBox = (loc) => loc.evaluate((n) => { const r = n.getBoundingClientRect(); return { y: r.top + scrollY, bottom: r.bottom + scrollY }; });
    const top = await docBox(page.getByText('スクリプトやコマンドラインから HistAct を使うときに', { exact: false }).first());
    top.y -= 50;
    const help = await docBox(page.getByText('有効期限 7 日', { exact: false }).first());
    await shot(page, '10-api-keys', { fullPage: true, clip: { x: 0, y: top.y - 20, width: 1280, height: help.bottom - top.y + 36 } });
    await browser.close();
  },
};

(async () => {
  const want = process.argv.slice(2);
  const names = want.length ? want : Object.keys(chapters).sort((x, y) => Number(x.slice(2)) - Number(y.slice(2)));
  for (const n of names) {
    console.log('==', n);
    if (n === 'trash') {
      const { browser, page } = await launch();
      await trash(page);
      await browser.close();
      continue;
    }
    await chapters[n]();
  }
  // 画像を減色して軽くする（文字が読める範囲で）。大きくなるときはそのまま
  const pngs = fs.readdirSync(IMG).filter((f) => f.endsWith('.png')).map((f) => path.join(IMG, f));
  // exit 98/99: some images were already small enough (skipped); not an error
  try {
    require('child_process').execFileSync('pngquant', ['--force', '--ext', '.png', '--skip-if-larger', '--quality', '60-85', '--speed', '1', ...pngs], { stdio: 'inherit' });
  } catch (e) {
    if (e.status !== 98 && e.status !== 99) throw e;
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
