---
marp: true
paginate: true
size: 16:9
lang: ja
theme: koui
title: 二次文献の書誌情報を DOI・ISBN から入力する
header: 'HistAct · 書誌情報の自動入力（試作） · 2026 年 11 月 1 日'
---

<!-- _class: dark cover -->
<!-- _paginate: false -->
<!-- _header: '' -->

<p class="k">HistAct の新しい機能（試作） · 2026 年 11 月 1 日</p>

<div style="margin-top:40px;max-width:980px">

# 二次文献の書誌情報を<br>DOI・ISBN から入力する

<p class="muted" style="font-size:26px">Issue #7 への対応。画面の動きと、調べて分かったこと、相談したいこと</p>

</div>

<div style="position:absolute;left:78px;bottom:56px">
<p style="font-size:22px;font-weight:500;margin:0">中村 覚（東京大学）</p>
<p class="muted" style="font-size:16px">画面はすべて手元の試験環境（試験用プロジェクト「書誌テスト（デモ）」）で撮影。本番にはまだ反映していない。<br>例には中村の業績（nakamura196.github.io の業績一覧）を使った</p>
</div>

---

<p class="k">この資料の流れ</p>

## 一言でいうと

<div class="card dark" style="margin-top:10px">
<p style="font-size:25px">論文や本の DOI か ISBN を入れて 1 回押すと、<br>タイトル・著者・発行年などの欄が埋まる。保存は今までどおり人が行う。</p>
</div>

<table style="margin-top:20px;font-size:19px">
<tr><td class="n">1</td><td>なぜ作ったか（10 月 14 日の打ち合わせ）</td></tr>
<tr><td class="n">2–6</td><td>画面の動き: 入力欄 → 取得 → 埋まった欄 → 書いてある欄は守る → 保存した結果</td></tr>
<tr><td class="n">7</td><td>「問いを立てる」から先行研究を指す</td></tr>
<tr><td class="n">8</td><td>どこから取ってくるか</td></tr>
<tr><td class="n">9–11</td><td>中村の業績 33 件で試した: 項目は登録機関ごとに違うか、うまくいかない例</td></tr>
<tr><td class="n">12–13</td><td>項目の持ち方と、相談したいこと</td></tr>
</table>

---

<p class="k">1 · 背景</p>

## なぜ作ったか

<div class="cols2" style="margin-top:8px">
<div class="card">
<h3>10 月 14 日の打ち合わせで出た要望</h3>
<ul>
<li>問いを立てるときに参照した<b>先行研究</b>を残したい</li>
<li>DOI や ISBN があれば、書誌情報は<b>自動で入れたい</b></li>
<li>どちらも無いもの（報告書など）は<b>手で入れたい</b></li>
<li>Zenodo などの<b>研究データの DOI</b> も同じに扱いたい</li>
</ul>
</div>
<div class="card">
<h3>それまでの「二次文献」</h3>
<ul>
<li>持てるのは<b>タイトルと説明だけ</b></li>
<li>著者・発行年・掲載誌などの欄が無かった</li>
<li>→ Issue #7「二次文献に、DOI・ISBN からの書誌情報の自動入力と、手入力の欄を足す」</li>
</ul>
</div>
</div>

---

<p class="k">2 · 画面の動き</p>

## 「二次文献」を選ぶと、いちばん上に入力欄が出る

<div class="split" style="grid-template-columns:720px 1fr">
<img class="pic" src="img/c1-empty.png" style="width:720px">
<div class="stack">
<div class="card"><p>「史料・成果物を新しく記録」で、種類に<b>二次文献</b>を選ぶ。</p></div>
<div class="card"><p>青い枠の「<b>DOI・ISBN から入力</b>」に番号を入れて、「書誌情報を取得」を押す（Enter でもよい）。</p></div>
<div class="card"><p class="small">番号の書き方は問わない。<br>10.1093/… でも https://doi.org/… でも、ISBN はハイフンありでも 10 桁でもよい。</p></div>
</div>
</div>

---

<p class="k">3 · 画面の動き</p>

## DOI を入れて押すと、何が見つかったかが出る

<img class="pic" src="img/c2-result.png" style="height:330px;margin:0 auto">

<div class="cols3" style="margin-top:14px">
<div class="card"><p class="small"><b>種類と取得元</b><br>「論文が見つかりました（ジャパンリンクセンターから取得）」</p></div>
<div class="card"><p class="small"><b>入れた欄</b><br>空いていた 9 項目の名前を並べる</p></div>
<div class="card"><p class="small"><b>まだ保存していない</b><br>確かめてから「登録する」を押す</p></div>
</div>

---

<p class="k">4 · 画面の動き</p>

## 下の欄が埋まる（例: 情報処理学会論文誌 10.20729/00232297）

<div class="pics">
<img class="pic" src="img/c3-fields-a.png" style="height:370px">
<img class="pic" src="img/c4-fields-b.png" style="height:370px">
</div>
<p class="cap">タイトル・著者（3 人、1 人 1 行）・発行年・掲載誌・巻・号・ページ・出版者・DOI。発行年は日付の欄なので「2024年2月15日として記録します」と読み取り結果が出る。<br>この論文は、元のデータでは著者が日本語と英語で 2 回ずつ登録されている。日本語の 3 人だけを残している（「11 · うまくいかない例」）。</p>

---

<p class="k">5 · 画面の動き</p>

## すでに書いてある欄は、上書きしない

<img class="pic" src="img/c5-kept.png" style="height:330px;margin:0 auto">

<div class="cols2" style="margin-top:14px">
<div class="card"><p class="small">空いていた欄（よみ・ISBN・URL）だけに入れる。<br>入力済みの欄は<b>そのまま残し、名前を示す</b>。</p></div>
<div class="card"><p class="small">取得した内容に替えたいときだけ「<b>取得した内容で置き換える</b>」を押す。<br>手で直した値が黙って消えることはない。</p></div>
</div>

---

<p class="k">6 · 画面の動き</p>

## 保存すると、ふつうの記録になる（ISBN の例）

<div class="split" style="grid-template-columns:520px 1fr">
<img class="pic" src="img/c6-saved.png" style="width:520px">
<div class="stack">
<div class="card"><p class="small">『デジタル時代のコレクション論』978-4-585-30304-6。和書は<b>国立国会図書館サーチ</b>から取るので、<b>よみ</b>も入る（カタカナをひらがなにして）。</p></div>
<div class="card"><p class="small">発行年は「2024.10」を<b>2024年10月</b>として記録。シリーズ名も掲載誌・収録書に入る。年だけ・年月だけでも並べ替えに使える。</p></div>
<div class="card"><p class="small">DOI も ISBN も無い報告書などは、同じ欄に<b>手で入れる</b>。</p></div>
</div>
</div>

---

<p class="k">7 · 作業とのつながり</p>

## 「問いを立てる」から、読んだ先行研究を指す

<img class="pic" src="img/c7-act-type.png" style="width:860px;margin:0 auto">
<img class="pic" src="img/c8-cite.png" style="width:860px;margin:10px auto 0">

<div class="card" style="margin-top:14px"><p class="small">「問いを立てる」の記録に「<b>引用した文献</b>」の欄を足した。二次文献の記録を選んで指す。<br>語は HisRePO.ttl に元からある <b>hisrepo:citing</b>（作業 → 参照した文献）を使った。</p></div>

---

<p class="k">8 · 仕組み</p>

## どこから取ってくるか

<div class="cols2" style="margin-top:6px">
<div class="card">
<h3>DOI</h3>
<ol style="font-size:19px">
<li>doi.org に<b>登録機関</b>を尋ねる</li>
<li><b>JaLC</b>（日本の登録機関）なら JaLC の窓口から取る。論文・本・研究データの<b>種類</b>が分かるため</li>
<li>それ以外（<b>Crossref・DataCite</b>）は doi.org から共通の形（CSL JSON）で取る</li>
</ol>
</div>
<div class="card">
<h3>ISBN</h3>
<ol style="font-size:19px">
<li><b>国立国会図書館サーチ</b>で引く（よみも取れる）</li>
<li>無ければ <b>Open Library</b>（洋書向け）</li>
</ol>
<p class="small" style="margin-top:10px">取りに行くのは HistAct のサーバ。JaLC の窓口がブラウザからの直接の呼び出しに応じないため。取り方を 1 か所にまとめ、同じ窓口を CLI・ノートブックからも使える（<code>GET /api/bibliography?id=</code>）。</p>
</div>
</div>

---

<p class="k">9 · 実測（2026-11-01）</p>

## 中村の業績 33 件の DOI を、すべて引いてみた

<div class="cols2">
<div>
<table style="font-size:18px">
<tr><th>登録機関</th><th class="n">件数</th><th>主な誌名</th></tr>
<tr><td>JaLC（日本）</td><td class="n">20</td><td>デジタルアーカイブ学会誌、情報処理学会論文誌、情報の科学と技術、東大リポジトリ</td></tr>
<tr><td>Crossref</td><td class="n">9</td><td>jTEI、Springer LNCS、IEEE（PNC）、情報知識学会誌</td></tr>
<tr><td>DataCite</td><td class="n">3</td><td>Zenodo</td></tr>
<tr><td>KISTI（韓国）</td><td class="n">1</td><td>DCMI 会議録</td></tr>
</table>
<p class="cap">業績一覧: https://nakamura196.github.io/publications/</p>
</div>
<div class="stack">
<div class="card"><p><b>33 件すべてで、題名・著者・発行年が入った</b>（著者の無い 1 件を除く）。</p></div>
<div class="card"><p class="small">本は 3 冊で試した。『デジタル時代のコレクション論』『歴史情報学の教科書』は国立国会図書館サーチで取れた。<b>Springer の会議録（978-3-031-21756-2）はどこにも無かった</b>。そのときは「見つかりません」と出て、手で入れる。</p></div>
</div>
</div>

---

<p class="k">10 · 項目は標準化されているか</p>

## 形はそろっているが、中身は登録機関ごとに違う

<div class="cols2" style="grid-template-columns:1.25fr 1fr">
<table style="font-size:16px">
<tr><th>doi.org が返した項目</th><th class="n">Crossref<br>9 件</th><th class="n">JaLC<br>20 件</th><th class="n">DataCite<br>3 件</th><th class="n">KISTI<br>1 件</th></tr>
<tr><td>項目の数</td><td class="n">29〜39</td><td class="n">9〜12</td><td class="n">14</td><td class="n">12</td></tr>
<tr><td>題名・発行日・出版者</td><td class="n">9</td><td class="n">20</td><td class="n">3</td><td class="n">1</td></tr>
<tr><td>著者</td><td class="n">9</td><td class="n">19</td><td class="n">3</td><td class="n">1</td></tr>
<tr><td>資料の種類</td><td class="n">9</td><td class="n on">0</td><td class="n on">空</td><td class="n">1</td></tr>
<tr><td>誌名・収録書</td><td class="n">9</td><td class="n">20</td><td class="n on">0</td><td class="n">1</td></tr>
<tr><td>巻 / 号 / ページ</td><td class="n">4 / 3 / 6</td><td class="n">20 / <span class="on">0※</span> / 20</td><td class="n">0 / 0 / 0</td><td class="n">1 / 1 / 1</td></tr>
<tr><td>抄録 / 参考文献 / ライセンス</td><td class="n">2 / 7 / 5</td><td class="n">0 / 0 / 0</td><td class="n">3 / 0 / 0</td><td class="n">0 / 0 / 0</td></tr>
</table>
<div class="stack">
<div class="card"><p class="small">登録機関は、それぞれ<b>自分のメタデータの決まり</b>を持つ（Crossref、DataCite、JaLC）。doi.org はそれを<b>共通の形（CSL JSON、引用文献を書くための形）</b>に直して返す。</p></div>
<div class="card dark"><p class="small"><b>4 機関すべてに必ずあったのは 5 つだけ</b>: DOI・URL・題名・発行日・出版者。</p></div>
<div class="card"><p class="small">JaLC は、共通の形にすると<b>種類が落ちる</b>。※号は「号」の欄（issue）ではなく、汎用の欄（number）に入る（号のある 18 件すべて）。そこで JaLC の DOI だけは JaLC の窓口（21〜28 項目）から取っている。</p></div>
</div>
</div>

---

<p class="k">11 · うまくいかない例</p>

## 中身の書き方も、誌ごと・機関ごとに違う

<div class="cols2" style="grid-template-columns:1fr 1fr">
<div>
<img class="pic" src="img/c9-jsik.png" style="width:100%">
<img class="pic" src="img/c9b-jsik.png" style="width:100%;margin-top:6px">
<p class="cap">情報知識学会誌 10.2964/jsik_2022_041（Crossref）</p>
</div>
<div class="stack" style="gap:10px">
<div class="card"><p class="small"><b>日本の学会誌でも英語・ローマ字で返る</b>（左）。題名は英語、誌名は「Joho Chishiki Gakkaishi」、姓は大文字。Crossref に英語で登録されているため。</p></div>
<div class="card"><p class="small"><b>著者が日本語と英語で 2 回ずつ</b>（情報処理学会論文誌）。日本語の名前には言語の印が無い。<b>今回の実測で見つけ、日本語だけ残すよう直した</b>。</p></div>
<div class="card"><p class="small"><b>姓と名が逆</b>（「Satoru, Nakamura」）。情報処理学会論文誌の英語の名前と、KISTI の DCMI 会議録で。</p></div>
<div class="card"><p class="small">発表番号が題名に入る（デジタルアーカイブ学会誌「[A22] …」）。</p></div>
</div>
</div>
<p class="cap">自動では直しきれないので、「内容を確かめてから保存」と画面に出し、人が確かめる前提にした。</p>

---

<p class="k">12 · 項目の持ち方（試作）</p>

## 書誌の欄には schema.org の語を使った

<div class="cols2">
<table style="font-size:17px">
<tr><th>欄</th><th>語</th></tr>
<tr><td>タイトル / よみ</td><td>rdfs:label / schema:alternateName</td></tr>
<tr><td>著者・編者</td><td>schema:author</td></tr>
<tr><td>発行年</td><td>schema:datePublished</td></tr>
<tr><td>掲載誌・収録書</td><td>schema:isPartOf</td></tr>
<tr><td>巻 / 号 / ページ</td><td>schema:volumeNumber / issueNumber / pagination</td></tr>
<tr><td>出版者</td><td>schema:publisher</td></tr>
<tr><td>DOI / ISBN</td><td>schema:sameAs（URL）/ schema:isbn</td></tr>
</table>
<div class="stack">
<div class="card"><p class="small">HisRePO.ttl に書誌の属性が無いため。名前は HistAct のオーバーレイに足した。</p></div>
<div class="card"><p class="small">著者・掲載誌・出版者は<b>文字のまま</b>持つ。人の記録へのつなぎにすると、1 本の論文で 10 人分の記録ができてしまうため。</p></div>
<div class="card"><p class="small">書誌を引用の形の 1 つの文字列で持つ案は却下。項目ごとに並べ替え・検索・書き出しができないため。</p></div>
</div>
</div>

---

<!-- _class: dark -->

<p class="k">13 · 打ち合わせで</p>

## 相談したいこと

<div class="stack" style="margin-top:10px">
<div class="card dark"><h3>(1) 項目の語</h3><p>schema.org の語でよいか。小川さんのエディタや HisRePO のモデルでは、書誌を何で書いているか。HisRePO.ttl に書誌の属性を足すか。</p></div>
<div class="card dark"><h3>(2) 資料の種類</h3><p>論文・本・研究データの区別を、記録の項目として保存するか。今は取得したときに表示するだけ。</p></div>
<div class="card dark"><h3>(3) 研究データの DOI</h3><p>「二次文献」として持つか、「データセット」として持つか。データセットの入力画面には、まだこの入力欄を出していない。</p></div>
</div>
