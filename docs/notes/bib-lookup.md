# 書誌情報の自動入力（Issue #7）実験ノート

## 2026-11-01

- 何を試したか: DOI・ISBN から二次文献の書誌を自動入力する。DOI は `https://doi.org/doiRA/<doi>` で登録機関を調べ、
  doi.org の CSL JSON（`Accept: application/vnd.citationstyles.csl+json`）を基本に、JaLC だけは JaLC REST API
  （`api.japanlinkcenter.org/dois/<二重エンコードした DOI>`）から取る。ISBN は国立国会図書館サーチ → Open Library。
- 測り方: 中村の業績（https://nakamura196.github.io/publications/ ）の DOI 33 件で、doi.org の CSL JSON のキーを数えた。
  スクリプト `bib-lookup/run.mts`、結果 `bib-lookup/result.json`。
- 実数:

  | | Crossref | JaLC | DataCite | KISTI |
  |---|---|---|---|---|
  | DOI 件数 | 9 | 20 | 3 | 1 |
  | 1 件あたりのキー数 | 29–39 | 9–12 | 14 | 12 |
  | type あり | 9/9 | 0/20 | 3/3（ただし空文字） | 1/1 |
  | volume / issue / page | 4 / 3 / 6 | 20 / 0 / 20 | 0 / 0 / 0 | 1 / 1 / 1 |

  4 機関すべてにあったキーは DOI・URL・title・issued・publisher の 5 つだけ。
- 自明でない事実:
  - CSL JSON は「形」がそろうだけで、中身は登録機関の元データしだい。JaLC は CSL にすると type と issue が落ちる
    （JaLC の API 自身は `content_type` と `issue` を持つ。21–28 キー）。
  - 情報処理学会論文誌（10.20729/00232297）は JaLC で日本語名に `lang` が無く、英語名にだけ `lang: en` がある。
    `lang === 'ja'` だけで判定すると日英の著者が二重になる → かな・漢字を含む名前を日本語とみなして解決。
  - jsik（10.2964/jsik_2022_041）は英語・ローマ字だけ、姓名の入れ替わり、題名に「[A22]」が入る例もあった。
  - ISBN 9783031217562（Springer の章の本）はどこにも無かった。
  - よみ（読み）が取れるのは国立国会図書館サーチだけ。CSL には読みも名前ごとの言語も無い。
- 却下した案: CSL JSON だけで全機関を済ませる（JaLC で種類・号が落ちるため）。保存の形を CSL にする
  （保存は HisRePO・RDF と合わせるため schema.org の語。CSL は取り込み時の共通の形として使う）。
- 先行情報: CrossCite「DOI Content Negotiation」https://citation.crosscite.org/docs 、
  JaLC「Brief Guide of DOI Content Negotiation」https://japanlinkcenter.org/top/doc/Brief_Guide_of_DOI_Content_Negotiation.pdf
  （所属・ORCID が CSL で落ちることは書いてあるが、type・issue の欠落には触れていない）、
  Crossref コミュニティ「Invalid CSL-JSON record types」https://community.crossref.org/t/invalid-csl-json-record-types/14332 。
- 主張の候補: doi.org の CSL JSON は登録機関をまたいで形はそろうが、共通に頼れる項目は 5 つだけで、JaLC の DOI では
  種類と号が得られない（上の表）。
- 説明 PDF（リポジトリには入れていない。Marp 原稿 `bib-lookup/slides.md`、画像 `bib-lookup/img/`）。
- 本番 https://histact.ldas.jp に反映（コミット 846b1d6、Next.js の CVE 修正と follow-redirects 1.16.2 を含む）。
- 確かめていないこと: 本番での実際の DOI 取得（本物の GakuNin RDM ログインが要る）。Crossref の実測は 9 件と少ない。

## 2026-11-01（訂正）

- 訂正: 「国立国会図書館サーチはブラウザからの呼び出し（CORS）に応じない」は誤り。`Origin: https://example.org` を付けて取り直すと、
  NDL サーチの OpenSearch（`/api/opensearch?isbn=9784585303046`）は `access-control-allow-origin: *` を返した。
  返さなかったのは JaLC の REST API（`api.japanlinkcenter.org/dois/…`）と、doi.org から JaLC の DOI の CSL JSON へ転送された先（転送の 302 自体は返す）。
  最初の確認で curl の出力の順を読み違えた。記事のファクトチェック（実測の再現）で見つかった。
- サーバで取る判断は変わらない（JaLC の API が CORS を許さない・CLI やノートブックと同じ処理を使う）。直すべき所: `docs/design/architecture.md`
  の「書誌情報の自動入力」の 2 か所（決めたこと・却下した案）、説明 PDF の 8 枚目。
- 追記: JaLC の REST API の `issue` は 20 件中 18 件（全件ではない）。`/` はエンコードしなくても、1 回エンコードした URL へ転送される。

## 2026-11-01（訂正 2）

- 訂正: 「JaLC は CSL JSON にすると issue（号）が落ちる」は誤り。号は `issue` ではなく `number` に入っていた。
  - 確かめ方: `curl -sL -H 'Accept: application/vnd.citationstyles.csl+json' https://doi.org/10.20729/00232297` のキーは
    DOI・URL・author・container-title・issued・language・number・page・publisher・title・volume。`number` が `"2"`（REST API の `issue` も 2）。
  - `result.json` を数え直すと、JaLC 20 件のうち CSL の `number` は 18 件で、REST API に `issue` がある 18 件と同数。Crossref・DataCite・KISTI に `number` は 0 件。
  - `type` が 20 件すべてで無いことは変わらない。
  - 見落とした理由: CSL の号の項目名 `issue` だけを探していた。`number` は CSL では報告書番号などにも使う汎用の項目。
- JaLC だけ REST API を使う理由は「種類が取れる・号を号の項目として受け取れる」に言い直す（方針は変えない）。
- 記事のファクトチェック（独立 3 系統）で見つかった。スライド（slides.md 223 行目）と、その PDF にも同じ誤りが残っている。

## 2026-11-01（訂正の反映）

- `slides.md` の 10 枚目: 「種類と号が落ちる」を「種類が落ちる。号は issue ではなく number に入る（号のある 18 件すべて）」に直した。表の JaLC の号の 0 に ※ を付けた。
- `docs/design/architecture.md` の 2 か所: CORS に応じないのは NDL サーチではなく JaLC の窓口、に直した。直前に curl で再確認した（NDL OpenSearch は `access-control-allow-origin: *` を返し、JaLC REST API は返さない）。
- PDF を作り直した。
- 追記: `docs/design/architecture.md` の実測の表（JaLC の号「0」）と直後の説明にも訂正 2 の誤りが残っていたので直した（表の 0 に ※、号は `number` に入ると注記）。
