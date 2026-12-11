# オントロジーを変更したときの手順

最終更新: 2026-12-09

HisRePO オントロジーを拡張・変更したときに、HistAct のどこを直せばよいかをまとめたものです。
RDF・OWL の知識は前提にしていますが、HistAct のコードは読んだことがない方を想定しています。

---

## 先に結論（よくある質問）

**Q. オントロジーを拡張・変更したら、どこを編集すればよいですか。データベースは変わりますか。**

A. 編集するのは次の 2 か所だけです。データベースの構造は変わりません。

1. **HisRePOnto リポジトリの `HisRePO.ttl`**（これまでどおり）。
   HistAct 側では `npm run ontology:update` を 1 回実行すると、最新版を取り込み、何が変わったかを表示します。
2. **HistAct の `ontology/histact-overlay.ttl`**（必要なときだけ）。
   画面に出す日本語・英語の名前、種類を選ぶカードに出すかどうか、などを書くファイルです。

データベースは、記録ごとに「`rdf:type` の IRI の並び」と「述語 IRI → 値」をそのまま保存しています。
クラスや属性ごとに表や列を作っていないので、クラスや属性を足しても消しても、表の変更（マイグレーション）は要りません。

改名したときに、既存の記録に入っている古い IRI を新しい IRI に書き換えるかどうかは任意です。
書き換える場合は `scripts/ontology/rename-iri.ts` を使います（後述）。

---

## 何がどこにあるか

| ファイル | 中身 | 誰が直すか |
|---|---|---|
| `ontology/HisRePO.ttl` | HisRePOnto の `HisRePO.ttl` の写し | 手で直さない。`npm run ontology:update` が取り直す |
| `ontology/HisRePO.source.json` | 写しを取ったコミットと日付 | 同上 |
| `ontology/proposals/*.ttl` | HisRePO への追加を提案中の語（今は「書かれたとおりの日付」の 10 属性と、出典の箇所 `hisrepo:sourceLocator`） | HisRePO.ttl に取り込まれたら、このファイルを消す |
| `ontology/proposals/drafts/*.ttl` | 相談のための下書き（HistAct では使わない。`ontology:build` も読まない）。説明は `ontology/proposals/README.md` | 承認されたら HisRePO.ttl へ |
| `ontology/histact-overlay.ttl` | HistAct が足す情報（画面の名前、ヒント、並び順、種類の分け方、日付の属性） | HistAct の担当者、または小川さん |
| `src/lib/ontology/generated.ts` | 上の 3 種類から自動で作るもの | 手で直さない。`npm run ontology:build` が作る |

HistAct の画面・API・Excel の取り込み・記録の種類の判定は、すべて `generated.ts` から読んでいます。
以前はクラスの一覧や名前がコードの 10 か所ほどに散らばっていましたが、2026-09-14 にここへまとめました。

### 取り込みの流れ

```
HisRePOnto/HisRePO.ttl (GitHub)
        │  npm run ontology:update   … 取得（読むだけ）、差分の表示、要対応の一覧
        ▼
ontology/HisRePO.ttl ─┐
ontology/proposals/   ├─ npm run ontology:build ─→ src/lib/ontology/generated.ts ─→ 画面・API・Excel・種類の判定
ontology/histact-overlay.ttl ─┘   （Turtle を読み、型付きの TypeScript を書き出す）
```

- `generated.ts` はリポジトリにコミットします。アプリの起動時に GitHub へは取りに行きません。
- CI（プルリクエストの自動検査）では `npm run ontology:check` が走ります。
  `.ttl` を直したのに `generated.ts` を作り直していない、HisRePO のクラスに日本語名が無い、などのときに失敗します。

### オーバーレイで使う注釈

オーバーレイは普通の Turtle です。HisRePO の語を主語にして、次の注釈を付けます。

| 注釈 | 意味 |
|---|---|
| `skos:prefLabel "…"@ja , "…"@en` | 画面に出す名前。無いと画面には局所名（`Collecting` など）が出る |
| `skos:definition "…"@ja , "…"@en` | 種類を選ぶカードに出す短い説明 |
| `rdfs:comment "…"@ja` | クラスの一覧（語彙・設定の画面）に出す短い注記 |
| `skos:hiddenLabel "…"@ja` | Excel の「種類」欄で受け付ける別名（古い様式の言葉など） |
| `histact:offerAsKind true` | 記録がまだ無いプロジェクトでも「新しく登録」の候補に出す |
| `histact:chooserGroup "…"` と `histact:chooserOrder n` | 種類を選ぶカードのまとまりと並び順。Excel の様式の選択肢も同じ |
| `histact:browseOrder n` | 「種類別の一覧」に、記録が無くても出す（数字は兄弟の間の並び順） |
| `histact:entityGroup "place"` / `"file"` | 史料・成果物のうち、場所・所蔵機関、添付ファイルとして別に数える |
| `histact:treeParent <クラス>` | 上位クラスが定められていない外部のクラス（`schema:Person` など）を、HistAct の木のどこに置くか |
| `histact:kind "activity"` など | 作業・史料・人の分け方を明示する（例外のときだけ。ふつうは下の自動判定） |
| `histact:isDate true` | 入力項目の設定が無くても日付として扱う属性 |
| `histact:predicateListOrder n` と `histact:suggested…` | 入力項目の設定で、最初から候補に出す属性と、そのときに提案する型 |

各注釈の定義は `ontology/histact-overlay.ttl` の冒頭にもあります。
知らない `histact:` の注釈を書くと `ontology:build` が止まります（綴りの誤りを見つけるため）。

**作業・史料・人の分け方は、`rdfs:subClassOf` から自動で決まります。**
`prov:Activity` までたどれるクラスは「作業の記録」、`prov:Agent` までは「人・組織」、`prov:Entity` までは「史料・成果物」です。
`hisrepo:Colligating rdfs:subClassOf hisrepo:Interpreting` と書けば、`Interpreting` を経由して作業になります。
どれにもたどれないクラス（`hisrepo:ColligationType` など）で型付けされた記録は、PROV の考え方に合わせて「史料・成果物」として扱います。

---

## 手順

作業は HistAct のリポジトリで行います。コマンドは macOS のターミナル（zsh）で、リポジトリの直下で実行します。

### (a) クラスや属性を追加したとき

1. HisRePOnto の `HisRePO.ttl` にクラス・属性を追加し、GitHub に push します（これまでどおり）。
2. HistAct で最新版を取り込みます。

   ```
   npm run ontology:update -- --dry-run
   ```

   `--dry-run` を付けると、ファイルは書き換えず、差分と「HistAct 側で対応が要るもの」だけを表示します。
   内容を確認したら、`--dry-run` を外して実行します。

   ```
   npm run ontology:update
   ```

   push 前の手元の `HisRePO.ttl` で試したいときは、`-- --file ~/git/HisRePOnto/HisRePO.ttl` のように指定できます。

3. 表示された「日本語の名前が無いクラス」をオーバーレイに足します（手順 (c)）。
4. 画面で「新しく登録」の候補に出したいクラスなら、オーバーレイに次を足します。

   ```turtle
   hisrepo:Reviewing
       skos:prefLabel "査読"@ja , "Peer review"@en ;
       skos:definition "投稿論文を読み、意見を返す"@ja , "Reading a submission and returning comments"@en ;
       histact:offerAsKind true ; histact:browseOrder 8 ;
       histact:chooserGroup "activityWriting" ; histact:chooserOrder 8 .
   ```

   カードのまとまり（`activitySources` など）は既存のものを使うのが簡単です。
   新しいまとまりを作るときは、見出しの文言を `src/messages/ja/forms.json` と `src/messages/en/forms.json` の `FormsKind.groups` にも足します。

5. 作り直して確かめます。

   ```
   npm run ontology:build
   npm run ontology:check
   npm run typecheck
   ```

6. `ontology/` と `src/lib/ontology/generated.ts` をコミットします。

追加しただけのクラスは、候補に出さなくても使えます。
研究者が RDF の取り込みや「詳しい表示」の「その他（固有番号を入力）」でそのクラスを使えば、そのプロジェクトの一覧に現れます。

属性も同じです。入力項目の設定では、どの属性でも項目にできます。
最初から候補の一覧に出したいときだけ、`histact:predicateListOrder` を足します。

### (b) 改名・廃止したとき

**おすすめは、古い IRI を消さずに残し、`owl:deprecated true` を付けることです。**

```turtle
:Colligating rdf:type owl:Class ;
    owl:deprecated true ;
    dcterms:isReplacedBy :Synthesizing ;
    rdfs:subClassOf :Interpreting .

:Synthesizing rdf:type owl:Class ;
    rdfs:subClassOf :Interpreting .
```

理由は、すでに公開・書き出しされた RDF や、他の人の手元のデータが古い IRI を使っているからです。
古い IRI を消すと、それらが「HisRePO に無い語」になります。

HistAct での手順:

1. `npm run ontology:update -- --dry-run` で差分を見ます。
   削除と追加の組で説明文（`rdfs:comment`）が同じもの、上位クラスなどが同じで名前が近いものは「改名かもしれないもの」として表示します。
   `owl:deprecated` になった語、消えた語をコードやデモデータが参照している箇所も、ファイル名と行番号で表示します。
2. `npm run ontology:update`（`--dry-run` なし）で写しを取り込みます。
   オーバーレイに直す所があるときは、`generated.ts` を作らずに止まり、何を直すかを表示します。
3. オーバーレイを直します。
   - 新しいクラスに `skos:prefLabel` を付けます。
   - 古いクラスから `histact:offerAsKind` と `histact:chooserGroup` を外し、新しいクラスに付けます（新しく登録するときに古い名前を選ばせないため）。
   - 古いクラスの `skos:prefLabel` は残してかまいません。既存の記録が引き続きその名前で表示されます。
   - HisRePO.ttl から完全に消えた語は、オーバーレイからも消します（残っていると `ontology:build` がエラーにします）。
4. `npm run ontology:build` → `npm run ontology:check` → `npm run typecheck`。
   標準の入力項目の設定などのコードが古い語を指していれば、ここで型エラーになります。そこを新しい語に直します。
5. 既存の記録の IRI を書き換えるかを決めます（次の節）。

#### 既存の記録はどうなるか

**記録そのものは何も変わりません。** データベースの記録は IRI の文字列を持っているだけなので、オントロジーを変えても消えたり書き換わったりはしません。
RDF の書き出しも、保存されている IRI をそのまま出します。

`owl:deprecated` にして残した場合は、画面も API もこれまでどおり動きます。

HisRePO.ttl から**完全に消した**場合は、次のようになります。

- 画面の名前: オーバーレイからも名前を消すと、局所名（`Colligating`）で表示されます。
- 作業・史料・人の分け方: 記録を次に保存したときに判定し直します。
  `prov:Activity` までたどれなくなったクラスの記録は「史料・成果物」に移ります。
  プロジェクトが自分で `rdfs:subClassOf` を宣言していれば、そちらが使われます。
- 種類を選ぶカード・Excel の選択肢: 出なくなります。
- `npm run ontology:build` は、オーバーレイに残った古い語を「HisRePO.ttl で宣言されていません」というエラーで知らせます。

#### 既存の記録の IRI を書き換える（任意）

`scripts/ontology/rename-iri.ts` を使います。**既定では何も書き換えず、対象の件数だけを表示します。**

```
DATABASE_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo npx tsx scripts/ontology/rename-iri.ts --from hisrepo:Colligating --to hisrepo:Synthesizing --project zzexample
```

表示を確かめてから、`--apply` を付けて実行します。全プロジェクトを対象にするときは `--project` の代わりに `--all-projects` を付けます。

書き換えるもの:

- 記録の `rdf:type`（古いクラスの記録）
- 述語（古い属性に入っていた値。新しい属性に同じ値があれば 1 つにまとめる）
- 値として入っている IRI（入力項目の設定の `sh:targetClass`・`sh:class`・`sh:path`、`rdfs:subClassOf`、`schema:additionalType` など）

1 件ずつ、画面から保存したときと同じ仕組み（版番号の確認、変更前の内容を履歴に保存）で書き換えます。
間違えたときは、記録の「履歴」から 1 件ずつ元に戻せます。
（公開用のトリプルストア Dydra への反映は 2026-12-09 に廃止しました。）

- **先に手順 (b) の 1〜4 を済ませてください。** 新しい IRI が `generated.ts` に無いと、作業・史料・人の判定が付きません（スクリプトも注意を表示します）。
- 本番のデータベースに対して実行するときは `--allow-remote` が必要です。事前にバックアップを取ってください。
- 1 件だけ直すなら、API や CLI でも同じことができます（`npm run -s hisrepo -- resources update <project> <id> --type hisrepo:Synthesizing --version N`）。

### (c) 日本語の名前を付ける・変える

オーバーレイで、その語に `skos:prefLabel` を書きます。@ja と @en の両方を書いてください。

```turtle
hisrepo:Colligation
    skos:prefLabel "知見どうしの関係"@ja , "Relation between findings"@en .
```

そのあと `npm run ontology:build` を実行し、`ontology/histact-overlay.ttl` と `src/lib/ontology/generated.ts` をコミットします。

- `HisRePO.ttl` の `rdfs:label` は画面の名前には使いません。画面の言葉は利用者の評価に合わせて変えることがあり、そのたびにオントロジーの版を変えたくないからです。
- 画面の名前は研究者向けの普段の言葉にしています（`docs/usability/2026-09-evaluation.md` の用語の置き換え表）。
- プロジェクトの入力項目の設定で項目名（`sh:name`）を付けている場合、日本語の画面ではそちらが優先されます。

### (d) データベースの移行が要るもの・要らないもの

**要らないもの（ほぼすべて）**

- クラス・属性の追加、削除、改名、`owl:deprecated`
- `rdfs:subClassOf`・`rdfs:domain`・`rdfs:range` の変更
- 画面の名前、ヒント、並び順の変更
- 新しい名前空間の語を使うこと

**要るかもしれないもの**

- 既存の記録の IRI をそろえたいとき。これは表の構造の変更ではなく、値の書き換えです（上の `rename-iri.ts`）。
- 作業・史料・人の分け方が変わる変更（例: あるクラスの上位を `prov:Entity` から `prov:Activity` に変える）。
  記録の一覧用に保存している「分け方」の列は、各記録を次に保存したときに作り直されます。
  すぐにそろえたいときは、該当する記録を保存し直すか、そのプロジェクトの RDF を取り込み直します（取り込みは分け方を判定し直します）。

**表の構造の変更が要るのは**、「作業・史料・人・入力項目の設定・語彙・その他」という 6 つの大分類そのものを増やすときだけです。
これはオントロジーの変更ではなく、HistAct の設計の変更にあたります。

---

## プロジェクトごとの語彙

プロジェクトは、自分の `rdfs:Class` / `rdf:Property` の宣言（RDF の取り込みや「語彙・設定」の画面）を持てます。
それらは、上で説明した組み込みのオントロジーの上に、実行時に重ねて使います（これまでどおり）。

- プロジェクトの `rdfs:subClassOf` は、作業・史料・人の判定に使います。
- クラスの一覧では、プロジェクトの `rdfs:label` が組み込みの局所名より優先されます。
- 画面の名前（用語集）は、組み込みのオーバーレイの名前がプロジェクトの `rdfs:label` より優先されます。

---

## いまの状態（2026-09-14）

- 取り込んだ HisRePO.ttl: コミット `902e8193`（2025-03-12）。
- **HisRePO.ttl に無いのに `hisrepo:` の名前空間で使っている語**があります。`npm run ontology:build` のたびに一覧を表示します。
  - 以前のデータで使われていた名前: `hisrepo:HistoricalSource` `hisrepo:Interpretation` `hisrepo:Place` `hisrepo:Hence` `hisrepo:respecting`
  - HistAct が「新しく登録」で使っている: `hisrepo:Data`（翻刻テキストなど） `hisrepo:Publication`（論文・出版物）
  - 提案中: `hisrepo:dateAsWritten` と、`hisrepo:startedAtTimeText` など 10 の属性（`ontology/proposals/hisrepo-date-text-properties.ttl`）
  - 提案中: `hisrepo:sourceLocator`（出典の中の箇所。`ontology/proposals/hisrepo-source-locator.ttl`、2026-12-09）

  HisRePO に正式に入れるか、別の語に置き換えるかを相談させてください。
  HisRePO.ttl に入ったら、オーバーレイの `a owl:Class` の行（または提案のファイル）を消すだけで済みます。
- **デジタル・ヒストリーの研究過程**（データ → スクリプト → 図 → 解釈）は、新しい `hisrepo:` の語を使わず、`schema:Dataset`・`schema:SoftwareSourceCode`・`schema:ImageObject`・`prov:SoftwareAgent` で記録しています（オーバーレイで画面の名前とカードを付けました）。
  HisRePO 側で決めていただきたい点（`appliedMethod` の domain、条件・パラメータ、プロンプト、「可視化」のクラス）は [ontology/proposals/README.md](../../ontology/proposals/README.md) にまとめました。
- HisRePO.ttl は `schema:` を `https://schema.org/` で宣言していますが、HistAct のデータは `http://schema.org/` を使っています。
  いまの HisRePO.ttl は `schema:` の接頭辞で語を使っていないので実害はありません。
  `https://schema.org/` の語が使われると、`ontology:build` が注意を表示します。

---

## 関係するコード（HistAct の開発者向け）

- `scripts/ontology/lib.ts` Turtle の読み込み、分け方の判定、`generated.ts` の書き出し
- `scripts/ontology/build.ts` `npm run ontology:build` / `ontology:check`
- `scripts/ontology/update.ts` `npm run ontology:update`（`--dry-run` `--ref` `--file` `--db`）
- `scripts/ontology/rename-iri.ts` 既存の記録の IRI の書き換え
- `scripts/dev/test-ontology.ts` 検査（`ontology:check` から実行）
- `src/lib/ontology/index.ts` 生成データからの導出（種類の一覧、木、カードのまとまり、日付の属性）
- 使う側: `src/lib/ui/glossary.ts`（`CLASS_TERMS` `PREDICATE_TERMS` `KIND_GROUPS`）、`src/lib/store/classify.ts`、`src/lib/store/classes.ts`、`src/lib/store/queries.ts`、`src/lib/dates/index.ts`、`src/lib/profiles/standard/`、`src/lib/excel/workbook.ts`、`src/components/resources/forms/linkTargets.ts`
- コードでクラスや属性を参照するときは `TERM.hisrepo.Collecting` のように書きます。オントロジーから消えた語は型エラーになり、直す場所が分かります。
