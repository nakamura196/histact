# HistAct API と CLI

HistAct の画面でできる操作は、API からも行えます。
API の仕様書（OpenAPI 3.1）は次の 2 か所で見られます。

- 画面で見る: `/api-docs`（Swagger UI）
- 機械向け: `/api/openapi.json`

同じ操作をコマンドラインから行うための CLI（`hisrepo`）も用意しています。

データの正本は Postgres です。
RDF（Turtle など）は、書き出し・取り込みのための形式です。

仕様書に載っている操作は、すべて実装済みです。
（実装前の操作を載せるときは `x-hisrepo-status: planned` を付けます。）

---

## 1. 認証

API は 3 通りの認証を受け付けます。

- **GakuNin RDM の個人用アクセストークン**: `Authorization: Bearer <RDM のトークン>`。RDM の「設定」→「個人用アクセストークン」で作ります。**ノートブックやスクリプトからは、これ 1 つで足ります**（2026-09-28〜）。権限はブラウザでのログインと同じく、その場で RDM に確かめます（下の 7 日・30 日ルールはかかりません）。RDM のファイルを扱う操作（アップロード・添付）も使えます。HistAct はトークンを保存しません（持ち主の確認結果を、トークンのハッシュで 5 分だけ覚えます）。
- **API キー**: `Authorization: Bearer hisrepo_...` ヘッダを付けます。RDM のトークンを HistAct に渡したくないとき、CLI で読むだけのときに使います。
- **ブラウザのセッション**: GakuNin RDM でログインした状態のブラウザからの呼び出しです。

**読み取りにも権限が要ります。** GakuNin RDM でそのプロジェクトを見られる人だけが読めます。
RDM で **公開** になっているプロジェクトだけは、認証なしでも読めます。
作成・更新・削除には、これまでどおり認証と書き込み権限が必要です。

| 呼び出し方 | 非公開プロジェクトを読めるか | 読めないときの応答 |
| --- | --- | --- |
| 認証なし | 読めない（公開プロジェクトだけ読める） | 401 `{"code": "unauthorized"}` |
| ブラウザのセッション | RDM のメンバーなら読める | 403 `{"code": "access_forbidden"}` |
| RDM のトークン | RDM のメンバーなら読める（その場で確認） | 403 `{"code": "access_forbidden"}` |
| API キー | 同じユーザーが **30 日以内** にブラウザでプロジェクトを開いていれば読める | 403 `{"code": "access_forbidden"}` |

- 対象は、プロジェクトのデータを返す API すべてです（一覧・取得・履歴・削除した記録・検索・統計・年表・書き出し・入力項目の設定・添付ファイル一覧など）。
- 無効な API キーは、公開プロジェクトでも 401 `invalid_api_key` になります（認証なし扱いにはしません）。RDM のトークンも同じで、使えないトークンは 401 `invalid_rdm_token`、RDM に確認できないときは 401 `rdm_unavailable` です。
- 複数プロジェクトをまたぐ検索（`GET /api/search`）は、読めるプロジェクトだけを対象にします。読めないプロジェクトは、エラーにせず結果から外します。
- ブラウザのセッションでは、24 時間以内に RDM で確かめた結果を使って先に答え、5 分より古ければ応答の後に RDM に確かめ直します。そのため、RDM でメンバーから外されてから 5 分を過ぎた最初の 1 回までは読めます（複数プロジェクトをまたぐ検索は 60 秒）。

### API キーの発行

1. ブラウザで HistAct にログインします。
2. 右上のメニューから「プロフィール」を開きます。
3. 「API キー」の欄で、用途（例: `研究室 PC の CLI`）を入れて「キーを発行」を押します。
4. 表示された `hisrepo_...` をコピーし、1Password などに保存します。
   **平文が表示されるのはこの 1 回だけです。**

使わなくなったキーは、同じ欄の「失効」で無効にできます。
キーの発行と失効はブラウザからのみ行えます（API キーで新しいキーは作れません）。

### API キーで書き込むときの「7 日ルール」

API キーは GakuNin RDM のトークンを持っていません。
そのため、書き込み権限は次のように確かめています。

- 同じユーザーが **ブラウザでログインして、プロジェクト一覧か詳細を開いた** ときに、RDM が返す権限を記録します（一覧を開くと、並んだ全プロジェクトの分が記録されます）。
- API キーでの書き込みは、その記録が **7 日以内** のときだけ許可されます。

7 日を過ぎると 403 が返ります。

```
権限の確認期限が切れています。ブラウザでログインしてプロジェクトを開き直してください
```

この場合は、ブラウザでプロジェクトを一度開き直してから、もう一度実行してください。

### API キーで読むときの「30 日ルール」

読み取りも、書き込みと同じ記録を使います。
違いは期限で、読み取りは **30 日** です（権限の種類は read だけでも構いません）。
30 日を過ぎた非公開プロジェクトは 403（`access_forbidden`）になります。

```
このプロジェクトの閲覧権限が確認できません。一度ブラウザでログインしてプロジェクトを開いてください（確認から 30 日間、API キーで読めます）
```

公開プロジェクトは、期限に関係なく読めます。
自分のキーで何が読めるかは `GET /api/me`（CLI は `hisrepo me`）の `verifiedAt` で確かめられます。

---

## 2. リソースと値のモデル

### リソース

アクティビティ（調査・翻刻などの行為）、エンティティ（史料・画像など）、エージェント（人・機関）を、まとめて「リソース」と呼びます。

| 項目 | 意味 |
| --- | --- |
| `id` | プロジェクト内の ID。API の URL に使います |
| `uri` | RDF 上の IRI |
| `kind` | `activity` / `entity` / `agent`（ほかに `profile` / `schema` / `other`） |
| `types` | `rdf:type` のクラス IRI の配列 |
| `props` | 述語 IRI → 値（RDF の項）の配列 |
| `version` | 版番号。保存するたびに 1 つ増えます |

### 値の送り方（`values`）

作成・更新では、値を次の形で送ります。

```json
{
  "http://www.w3.org/2000/01/rdf-schema#label": ["東京大学史料編纂所での資料調査"],
  "http://www.w3.org/ns/prov#used": [
    "https://api.rdm.nii.ac.jp/v2/nodes/zzexample/entities/5e1d2c3b-4a59-4687-b7c8-d9e0f1a2b3c4"
  ]
}
```

決まりは 4 つです。

1. **キーは述語の完全な IRI** です（API では接頭辞付きの `rdfs:label` は使えません。CLI は自動で展開します）。
2. **値は配列** です。1 つでも `["..."]` にします。
   要素はふつう文字列です。型を決めて送りたいときは `{"value": "1834", "type": "literal", "datatype": "http://www.w3.org/2001/XMLSchema#gYear"}` の形も使えます（そのまま保存します）。
3. **送った述語だけが、配列ごと置き換わります。** 送らなかった述語はそのまま残ります。
   空配列 `[]` を送ると、その述語を削除します。
4. 値が URI（`https:` や `urn:` で始まる、またはプロファイルで IRI と指定された項目）なら IRI として、それ以外は文字列（リテラル）として保存されます。

### 日付の送り方

日付の項目には、研究者が書くとおりの文字を送れます。
日付の項目とは、入力項目の設定でデータ型が `xsd:date` / `xsd:dateTime` / `xsd:gYear` / `xsd:gYearMonth` / EDTF のもの、
または設定がなく述語が `prov:startedAtTime` / `prov:endedAtTime` / `schema:dateCreated` などのものです。

| 送る文字 | 保存される値 | 元の文字も残すか |
| --- | --- | --- |
| `2026/9/10`、`2026年9月10日` | `"2026-09-10"^^xsd:date` | 残さない |
| `1834` | `"1834"^^xsd:gYear` | 残さない |
| `天保5年` | `"1834"^^xsd:gYear` | 残す |
| `1834年頃` | `"1834~"^^edtf:EDTF` | 残す |
| `天保年間` | `"1830/1844"^^edtf:EDTF` | 残す |
| `不明` | `"XXXX"^^edtf:EDTF` | 残す |
| `前44年`、`紀元前44年`、`44 BC`、`-44` | `"-0043"^^xsd:gYear` | 残さない |
| `後14年`、`AD 14`、`14 CE` | `"0014"^^xsd:gYear` | 残さない |
| `前27年〜後14年`、`27 BC–AD 14` | `"-0026/0014"^^edtf:EDTF` | 残さない |
| `2世紀`、`2nd century` | `"0101/0200"^^edtf:EDTF` | 残す |
| `前1世紀`、`1st century BC` | `"-0099/0000"^^edtf:EDTF` | 残す |
| `2世紀中頃`、`mid-2nd century` | `"0134~/0166~"^^edtf:EDTF` | 残す |

**紀元前の年は天文学的な年の数え方で保存します。** 紀元前1年が `0000`、紀元前44年が `-0043` です（ISO 8601、EDTF、XSD 1.1 の `xsd:gYear` と同じ）。
型付きで `-0044` を送ると、それは紀元前45年です。「-44」のように 4 桁でない負の数は、研究者の書き方として紀元前44年と読みます。
世紀は `01XX` ではなく区間で持ちます（EDTF の `01XX` は 100〜199 年で、2世紀の 101〜200 年と 1 年ずれるため）。
「中頃」などの範囲は `docs/design/architecture.md`「歴史的な日付の持ち方」を参照。

EDTF（`1834~`、`1830/1844`、`183X`、`XXXX`）もそのまま送れます。
年号・「頃」・「年間」のように、書いた文字が値より多くを表すときは、元の文字を
`hisrepo:<述語のローカル名>Text`（例 `hisrepo:startedAtTimeText`）に一緒に保存します。
その述語を自分で送ったときは、送った内容が使われます。
読めない日付（例 `天保99年`）は 400 になります。

CLI でも同じです: `--set prov:startedAtTime=天保5年`

### 入力項目の設定による検証

`types[0]` のクラスにプロファイル（入力項目の定義、SHACL）があると、必須項目・件数・日時の形式が検証されます。
違反すると 400 と `fieldErrors` が返ります。

### 版番号と 409（同時編集の保護）

更新と削除では、**読み込んだ時点の `version`** を送ります。
その間に他の人が保存していると、上書きせずに 409 を返します。

```json
{ "error": "他の人が先に保存しました。最新の内容を読み込み直してから編集してください", "currentVersion": 4 }
```

409 が返ったら、もう一度 GET して最新の内容を確認し、必要な変更を加えてから送り直してください。

削除は論理削除です。変更履歴（`/revisions`）には残ります。
削除した記録は `GET /api/projects/{id}/trash` で一覧でき、`POST …/resources/{resourceId}/restore` で元に戻せます。

`GET …/resources/{resourceId}/revisions` は、版の一覧（`data`）に加えて、記録そのものの情報（`resource`: `version` / `createdAt` / `createdBy` / `updatedAt` / `updatedBy` / `deletedAt`）を返します。

### 利用者の名前

`createdBy` / `updatedBy` / 履歴の `userId` は利用者 ID です。画面に出す名前は次で引けます。

```zsh
curl -sS "$HISREPO_URL/api/users/names?ids=abc12,def34&project=zzexample" -H "Authorization: Bearer $HISREPO_API_KEY"
```

応答は `{"names": {"abc12": "史料 花子"}}` です。分からない ID は含まれません。

### 入力項目の設定（プロファイル）の送り方

`POST /api/projects/{id}/profiles` の `properties` の各項目では、次も使えます。

- `path` は空文字または省略できます。保存時に、よく使う述語（場所・所蔵機関 → `prov:atLocation` など）か、項目名からプロジェクトの語彙を自動で決めます。
- `valueKind`（入れるもの）: `text`（文章 1 行）/ `longText`（長い文章）/ `date`（日付）/ `agent`（人・組織）/ `source`（史料・成果物）/ `place`（場所・所蔵機関）/ `work`（作業の記録）/ `number`（数）/ `boolean`（はい・いいえ）/ `choice`（選択肢から選ぶ）/ `url`（URL、`xsd:anyURI`）。
  `datatype` / `nodeKind` / `class` をどれも送らないときに、形を決めます。
- `in`: 選択肢の文字列の配列（`sh:in`）。`choice` では必須です。
- `singleLine`: `false` で長い文章（`dash:singleLine`）。

```json
{ "label": "史料の調査・収集", "targetClass": "hisrepo:Collecting", "properties": [
  { "path": "", "name": "場所・所蔵機関", "valueKind": "place" },
  { "path": "", "name": "調査の方法", "valueKind": "choice", "in": ["閲覧", "撮影", "複写の入手"] },
  { "path": "prov:startedAtTime", "name": "開始日", "valueKind": "date", "maxCount": 1 }
] }
```

### 一覧・検索・ダッシュボード用の API

- `POST /api/projects` `{"title": "…", "description"?: "…", "standardProfiles"?: true}` は、GakuNin RDM に **非公開** のプロジェクトを作り、HistAct に登録します（2026-09-28〜）。作るのは呼び出した本人の RDM アカウントで、本人が管理者になります。標準の入力項目も入れます（`standardProfiles: false` で入れない）。RDM を呼ぶので、ブラウザのセッションか RDM のトークンが要ります（HistAct の API キーだけでは 403 `rdm_token_required`）。同じ名前でも新しく作ります。応答は 201 `{project: {id, title, rdmUrl, histactUrl}, standardProfiles: {created}}`。
- `GET /api/projects` の各プロジェクトの `histact.recordCount` は、研究記録（作業・史料・人）の件数です。`resourceCount` は設定・語彙を含む全件数です。
- `GET /api/projects/{id}/search` の `kind` はカンマ区切りで複数指定できます（例 `kind=activity,entity,agent`）。
- `GET /api/projects/{id}/recent` は最近の操作（`actions`: 作成・更新・削除・復元）を返します。
- `GET /api/projects/{id}/activities/network?uri=<IRI>&depth=N` は、その記録から N 段先（1〜5）までの PROV のつながり（`nodes`、`edges`）を返します。叙述から、元になったデータセットやスクリプトまで（4 段）をたどれるよう、2026-09-14 に上限を 3 から 5 にしました。
  逆向きの語は 1 本にまとめます（作業の `prov:generated` と記録の `prov:wasGeneratedBy` は、どちらも `predicate: prov:wasGeneratedBy` の 1 本）。各 `edge` の `stated` に、実際に保存されている述語（`["prov:generated"]`、両方なら 2 つ）が入ります。
- `GET /api/projects/{id}/entity?uri=<IRI>`（または `resourceId=`）の `inferredProperties` は、**この記録には保存されていないが、相手の記録が逆向きの語で述べている値**です。作業の「できた成果」（`prov:generated`）に入っている記録では、ここに `prov:wasGeneratedBy` → その作業 が入り、`inverseOf` は `prov:generated` です（PROV-O の `owl:inverseOf`: generated / wasGeneratedBy、influenced / wasInfluencedBy、invalidated / wasInvalidatedBy）。`properties` には入らず、保存も書き出しもされません。作業の `related.generated` の `direction`（`outgoing` / `incoming` / `both`）も同じ考え方です。
- `GET /api/projects/{id}/entities/by-type/{type}` の `wasGeneratedByList` にも、作業の `prov:generated` から分かる作業が `inferred: true` 付きで入ります。
- `GET /api/bibliography?id=<DOI か ISBN>` は、書誌情報を引きます（2026-11-01〜、試作）。何も保存しません。応答は `{bibliography, fields}` で、`bibliography` は共通の形（`kind`、`title`、`authors`、`issued`、`containerTitle`、`publisher`、`volume`、`issue`、`pages`、`doiUrl`、`isbn`、`url`、`source` など。無い項目は入りません）、`fields` は標準の「二次文献」の入力項目のどこに何を入れるか（`predicate` と `values`）です。DOI は `10.…`、`doi:…`、`https://doi.org/…` のどれでも、ISBN は 10 桁・13 桁（ハイフン可）。読めない番号は 400 `unrecognized_identifier`、見つからないときは 404 `not_found`、提供元が答えないときは 502 `upstream`。ログインか API キーが要ります。取り方と実測は docs/design/architecture.md「書誌情報の自動入力」。
- `GET /api/projects/{id}/structure` は、記録を役割（問い・歴史的知見・歴史叙述・知見どうしの関係・データ・引用文献）で整理して返します（画面「研究の構造」の元データ、2026-12-10〜）。`stages`（研究の段階ごとの作業と成果、引用した文献）、`questions` / `descriptions` / `findings` / `relations`（論証。関係は `sourceId` → `targetId` と `kindOfRelation`）、`unansweredDescriptionIds`（問いに答えていない叙述）、`unusedFindingIds`（どの叙述にも使われていない知見）、`counts`。DB の読み取りは 1 回で、何も保存しません。
- `GET /api/projects/{id}/stats` は件数（`records`、`settings`、`byClass`）とデータの点検（`quality`）を返します。
  「日付の書き方が標準でない記録」（`nonStandardDates`）は、上の日付の読み取りと同じ仕組みで判定します。

---

## 3. curl での例

以下では、キーを環境変数に入れておきます。
**キーをコマンドラインに直接書かないでください**（シェル履歴に残ります）。

```zsh
export HISREPO_URL=http://localhost:8787
export HISREPO_API_KEY="$(op read 'op://Personal/HistAct API key/credential')"
```

作成（資料調査の記録）:

```zsh
curl -sS -X POST "$HISREPO_URL/api/projects/zzexample/resources" -H "Authorization: Bearer $HISREPO_API_KEY" -H 'Content-Type: application/json' -d '{"kind":"activity","types":["https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#Collecting"],"values":{"http://www.w3.org/2000/01/rdf-schema#label":["東京大学史料編纂所での資料調査"],"http://www.w3.org/ns/prov#startedAtTime":["2026-09-01T10:00:00+09:00"]}}'
```

取得:

```zsh
curl -sS "$HISREPO_URL/api/projects/zzexample/resources/<id>"
```

更新（コメントだけを追加。ほかの述語は変わりません）:

```zsh
curl -sS -X PUT "$HISREPO_URL/api/projects/zzexample/resources/<id>" -H "Authorization: Bearer $HISREPO_API_KEY" -H 'Content-Type: application/json' -d '{"version":1,"values":{"http://www.w3.org/2000/01/rdf-schema#comment":["宗門人別改帳 3 冊を閲覧"]}}'
```

削除:

```zsh
curl -sS -X DELETE "$HISREPO_URL/api/projects/zzexample/resources/<id>?version=2" -H "Authorization: Bearer $HISREPO_API_KEY"
```

---

## 4. CLI（`hisrepo`）

リポジトリの中で次のように実行します。

```zsh
npm run -s hisrepo -- --help
npx tsx cli/hisrepo.ts --help
```

`npm link` すると `hisrepo` コマンドとしても使えます。

プロジェクトの作成から、取り込み、照合、書き出しまでを CLI だけで行う手順（AI エージェント向け、英語）は [cli-guide.md](./cli-guide.md) にあります。

### 設定

| 環境変数 | 意味 |
| --- | --- |
| `HISREPO_URL` | API の URL（既定 `http://localhost:8787`） |
| `HISREPO_API_KEY` | API キー |
| `HISREPO_API_KEY_OP` | 1Password の参照（例 `op://Personal/HistAct API key/credential`）。`op read` で読みます |
| `TSX_TSCONFIG_PATH` | 通常は設定不要。`bin/hisrepo.mjs` がリポジトリの `tsconfig.json` を指すように自動で入れます（CLI が `src/` の変換処理を `@/` の別名で読み込むため） |

標準入力から渡すこともできます。

```zsh
op read 'op://Personal/HistAct API key/credential' | npm run -s hisrepo -- --api-key-stdin me
```

`--api-key <値>` のようにキーを引数で渡す方法は、シェル履歴に残るため受け付けません。

### 主なコマンド

```zsh
hisrepo me
hisrepo projects list
hisrepo projects create "碑文ネットワークの分析" --description "説明"   # RDM に非公開で作る（HISREPO_API_KEY に RDM のトークン）
hisrepo members list zzexample                                  # メンバー（RDM の共同研究者）の一覧。HISREPO_API_KEY に RDM のトークン
hisrepo members find 田中                                   # RDM のユーザーを名前で探す（同名は登録日・所属で見分ける）
hisrepo members add zzexample <rdm-user-id> --permission write --dry-run   # --dry-run を外すと追加
hisrepo resources list zzexample --kind activity --type hisrepo:Collecting
hisrepo resources get zzexample <id>
hisrepo resources create zzexample --kind activity --type hisrepo:Collecting --set rdfs:label="資料調査" --set prov:used=https://example.org/source/1 --set prov:startedAtTime=2026-09-01T10:00:00+09:00
hisrepo resources update zzexample <id> --set rdfs:comment="宗門人別改帳 3 冊を閲覧" --unset dcterms:description
hisrepo resources delete zzexample <id>
hisrepo resources history zzexample <id>
hisrepo profiles list zzexample
hisrepo profiles for-class zzexample hisrepo:Collecting
hisrepo profiles create zzexample --from-json profile.json
hisrepo rdf export zzexample --format turtle -o zzexample.ttl
hisrepo rdf import zzexample zzexample.ttl --dry-run
hisrepo rdf verify zzexample zzexample.ttl                          # ファイルのトリプルがすべてプロジェクトにあるか（足りなければ終了コード 1）
hisrepo excel template zzexample -o zzexample_excel_template.xlsx
hisrepo excel import zzexample filled.xlsx --dry-run
hisrepo search zzexample 宗門人別改帳
hisrepo stats zzexample
hisrepo api GET /api/projects/zzexample/resources
hisrepo api GET "/api/bibliography?id=10.1093/llc/fqab040"   # DOI・ISBN から書誌情報を引く（保存はしない）
```

- `projects create` は、RDM の個人用アクセストークンを `HISREPO_API_KEY` に入れて実行します。`--json` で `project.id` を機械的に取り出せます。
- `members` は HistAct を通さず、GakuNin RDM の API を直接呼びます（権限の正本が RDM で、本番を再配備せずに使えるため）。`HISREPO_API_KEY` に RDM の個人用アクセストークン（scope `osf.full_read` / `osf.full_write`）を入れます。`hisrepo_` で始まる HistAct の API キーでは、日英のメッセージで止まります（終了コード 3）。URL は環境変数 `RDM_API_BASE`（既定 `https://api.rdm.nii.ac.jp/v2`）で変えられます。
  - `members list <project>`: `GET /v2/nodes/{id}/contributors/`。USER（RDM のユーザー ID）・NAME・PERMISSION・BIBLIOGRAPHIC を表示します。
  - `members find <name>`: `GET /v2/users/?filter[full_name]=`。同じ名前のアカウントを複数持つ人がいるため、ID・登録日・所属（`employment`）を出します。
  - `members add <project> <rdm-user-id> [--permission read|write|admin] [--dry-run]`: `POST /v2/nodes/{id}/contributors/`。既定は `write`。すでにメンバーなら何もしません。RDM から追加された人にメールが届くことがあります。
- `rdf import` は件数（作成・更新・変更なし、種類別）と、別のプロジェクト用の IRI が含まれているときの警告（`warning:`）を表示します。`--json` で応答全体と `warnings` を出します。
- `rdf import --batch-size <n>` は 1 回の要求で送る件数（既定 200、上限 500）を変えます。本番は 1 回の書き込みを 5 秒で打ち切るので、時間切れ（500 エラー、ログに `expired transaction`）で失敗したら `--batch-size 25` などで小分けにします。失敗した回は全体が取り消され、送り直しても重複しません（2026-12-10、190 件で 5.3 秒かかり失敗した）。
- `rdf verify` は、ファイルの各トリプルがプロジェクトにあるかを照合し、無いものを述語ごとに数えます。サーバは受け取った述語を捨てないので、取り込みの確認はこれで行います。
- 既定の出力は表形式です。`--json` を付けると API の応答をそのまま JSON で出します。
- `--set 述語=値` は繰り返せます。同じ述語を複数回指定すると、値の配列になります。
- 述語と値には `rdfs:` `prov:` `hisrepo:` などの接頭辞が使えます（一覧は `hisrepo prefixes`）。
  値を `"..."` で囲むと、接頭辞付きに見えても文字列として扱います。
- `update` は `--version` を省略すると、直前に GET した最新の版を使います。
  他の人の変更と競合させたくないときは、`get` で確かめた版を `--version` で指定してください。
- `--from-json` にはファイルを渡します。配列を渡すとまとめて作成・更新します。

```json
[
  { "kind": "entity", "types": ["prov:Entity"], "values": { "rdfs:label": ["宗門人別改帳 元禄三年"] } },
  { "kind": "entity", "types": ["prov:Entity"], "values": { "rdfs:label": ["宗門人別改帳 元禄四年"] } }
]
```

更新の一括指定では、各要素に `id` を入れます（`version` は省略可）。

### 終了コード

| コード | 意味 |
| --- | --- |
| 0 | 成功 |
| 1 | その他のエラー |
| 2 | 使い方の誤り（引数不足、未知の接頭辞など） |
| 3 | 認証・権限（401 / 403） |
| 4 | 見つからない（404） |
| 5 | 版の競合（409） |
| 6 | 入力不正（400） |
| 7 | サーバに接続できない |
| 8 | サーバにその API がない（未実装） |

---

## 5. RDF の取り込みと書き出し

Turtle の読み取り・書き出しと Excel の変換は、**API を呼ぶ側（ブラウザ・CLI）で行います**。
API が受け渡しするのは JSON だけで、1 回のリクエストは小さく保ちます。
Cloudflare Workers の無料プランでは、1 回のリクエストに使える処理時間（CPU 10 ms）が短いためです（2026-12 に変更。`docs/design/react-hono-migration.md` §7）。

### 書き出し

```zsh
hisrepo rdf export zzexample --format turtle -o zzexample.ttl      # turtle / ntriples / jsonld / csv（--lang en で英語の列名）
curl -sS "$HISREPO_URL/api/projects/zzexample/rdf/subjects?limit=1000" -H "Authorization: Bearer $HISREPO_API_KEY"
```

`GET /api/projects/{id}/rdf/subjects` は、リソースを IRI 順に 1 ページずつ JSON で返します（`{ subjects: [{ uri, kind, types, props }], next }`）。
`next` を `after` に渡し、`null` になるまで読みます。ファイルへの書き出しは手元で行います（`src/lib/rdf/serialize.ts`、CSV は `src/lib/rdf/csv.ts`）。
CLI と書き出し画面はこの形です。

`GET /api/projects/{id}/rdf/export?format=turtle|ntriples|jsonld|csv` も残しています。ただしプロジェクト全体を 1 回で書き出すため、大きなプロジェクトでは処理時間の上限に当たることがあります。
`?stats=1` は件数だけを返します（SQL で数えるので軽い）。

### 取り込み

```zsh
hisrepo rdf import zzexample zzexample.ttl --dry-run   # 手元で読み取り、200 件ずつ JSON で送る
hisrepo rdf import zzexample zzexample.ttl
```

`POST /api/projects/{id}/rdf/import` の本文は JSON です（**Turtle の本文と multipart は 415 になります**）。

```json
{ "subjects": [ { "uri": "https://…/activities/…", "types": ["https://…#Collecting"], "props": { "http://www.w3.org/2000/01/rdf-schema#label": [ { "type": "literal", "value": "資料調査" } ] } } ],
  "context": [] }
```

- `subjects` は 1 回に 500 件・4 MB まで。相対 IRI は送る前にプロジェクトのグラフ URI（`https://api.rdm.nii.ac.jp/v2/nodes/<id>/`）で解決しておきます
- 既存のトリプルは残り、同じものを何度送っても増えません。途中で失敗したら、全部をもう一度送れば続きから揃います
- `rdfs:subClassOf` を含むデータは、そのクラスの宣言を毎回 `context` に添えます（どの回でも同じように分類されるように）
- `?dryRun=1` は書き込まずに件数とプレビューを返します。回ごとの結果は `src/lib/import/batches.ts` の `mergeResponses` で 1 つにまとめられます
- 記録の ID（IRI の末尾の UUID）は全プロジェクトで一意です。自分のプロジェクトの IRI の UUID が別のプロジェクトの記録の ID と重なると、409 `resource_id_in_use`（`count`、`examples` 付き）を返し、何も書き込みません。他のプロジェクト用の IRI（別のプロジェクトのグラフ URI）はそのまま受け付け、新しい ID を付けます
- 分け方と送り方は `src/lib/import/batches.ts`（`importInBatches`）にあり、ブラウザと CLI が同じものを使います

### Excel から取り込む

テンプレートの作成と変換も手元で行います（`src/lib/excel/template.ts`、`workbook.ts`）。

```zsh
hisrepo excel template zzexample -o zzexample_excel_template.xlsx   # 参加者の一覧は、ブラウザのログインのときだけ入る
hisrepo excel convert zzexample filled.xlsx -o filled.ttl         # Turtle にするだけ（送らない）
hisrepo excel import zzexample filled.xlsx --dry-run              # 変換して取り込む
```

API は、名前の照合に使う記録のタイトル（`GET /api/projects/{id}/convert/existing`、2000 件ずつ）と、
テンプレートに載せる参加者（`GET /api/projects/{id}/convert/participants`）を返すだけです。
以前の `POST /api/projects/{id}/convert`（.xlsx を送ると Turtle が返る）と `GET …/convert/template` はなくなりました。

公開 SPARQL と Dydra への反映は 2026-12-09 に廃止しました。RDF は書き出し（`GET /api/projects/{id}/rdf/export`、読み取り権限が必要）で取り出してください。

---

## 6. ファイルの添付（GakuNin RDM のファイル）

画像や翻刻のファイルは、GakuNin RDM に置きます。
HistAct はファイル本体を保存せず、「どのファイルか」の情報だけを持ちます。

仕組みは 2 段階です。

1. **ファイルを登録する。** RDM のファイル 1 つにつき、HistAct のリソースを 1 つ作ります（クラスは `schema:MediaObject`、kind は `entity`）。
2. **記録と結び付ける。** 史料などの記録に `schema:associatedMedia` でそのリソースの IRI を加えます。

登録したリソースには次の値が入ります。

| 述語 | 値 |
| --- | --- |
| `rdfs:label` / `schema:name` | ファイル名 |
| `schema:contentUrl` | RDM でファイルを開く URL（例 `https://rdm.nii.ac.jp/x83fn/files/osfstorage/6aa6…`） |
| `schema:encodingFormat` | MIME タイプ（拡張子から推定。分からなければ入りません） |
| `schema:contentSize` | バイト数（`xsd:integer`、登録した時点） |
| `schema:dateModified` | RDM 上の更新日時（登録した時点） |
| `dcterms:identifier` | RDM のファイル ID |
| `schema:isPartOf` | プロジェクトの IRI |

### 認証の違い

RDM に問い合わせる操作は、**ブラウザでのログインが必要**です。
API キーには RDM のアクセストークンが入っていないため、403（`code: rdm_token_required`）が返ります。

RDM のトークンで呼べば（§1）、アップロードと登録も使えます。
HistAct の API キーで呼ぶときは、本人の RDM 個人用アクセストークンを `X-RDM-Access-Token` ヘッダで添えればアップロードと登録を使えます。
サーバーはトークンの持ち主を RDM に問い合わせ、API キーの持ち主と同じ人のときだけ、その 1 回に使います（保存しません）。
別人のトークンは 403 `rdm_token_user_mismatch`、期限切れなどは 401 `rdm_token_invalid` です。

| 操作 | API | API キー |
| --- | --- | --- |
| ストレージ・フォルダの中身を見る | `GET /api/projects/{id}/storage`、`GET …/storage/{storageId}?fid=` | 使えない |
| RDM にアップロード | `POST …/storage/{storageId}/upload`（multipart の `file`） | 本人の RDM トークンを添えれば使える |
| ファイルを登録 | `POST /api/projects/{id}/attachments` `{"fileId": "…"}` | 本人の RDM トークンを添えれば使える |
| 記録の添付ファイル一覧 | `GET /api/projects/{id}/attachments?resourceId=…` | 使える（読み取り権限が必要。公開プロジェクトは認証不要） |
| 記録と結び付ける・外す | `PUT /api/projects/{id}/resources/{resourceId}`（`schema:associatedMedia`） | 使える |
| ファイルの中身（プレビュー） | `GET /api/projects/{id}/files/{fileId}/content?variant=thumb\|full` | 使えない（未ログインは公開プロジェクトでも 401） |

### 登録（`POST /attachments`）

```json
{ "fileId": "6aa6d7201589e00011b58698" }
```

- アップロード応答の `data.id`（`osfstorage/6aa6…`）をそのまま渡しても構いません。
- 同じファイル（`schema:contentUrl` が同じ）が登録済みなら、新しく作らずに既存のものを返します。新規は 201、既存は 200 です。応答の `created` でも分かります。
- フォルダを指定すると 400（`code: not_a_file`）です。

### 結び付ける・外す

普通のリソース更新です。**送った述語は配列ごと置き換わる**ので、既にある添付も含めて送ります。
空配列を送ると、添付がすべて外れます。
外しても、登録したリソースと RDM のファイルは消えません。

```zsh
curl -sS -X PUT "$HISREPO_URL/api/projects/zzexample/resources/<史料の id>" -H "Authorization: Bearer $HISREPO_API_KEY" -H 'Content-Type: application/json' -d '{"version":3,"values":{"http://schema.org/associatedMedia":["https://api.rdm.nii.ac.jp/v2/nodes/zzexample/entities/<登録したリソースの id>"]}}'
```

CLI は既存の値を読んでから足し引きします。

```zsh
hisrepo attachments zzexample <史料の id>
hisrepo attach zzexample <史料の id> --media <登録したリソースの id>
hisrepo detach zzexample <史料の id> --media <登録したリソースの id>
hisrepo files list zzexample --storage osfstorage --folder <フォルダの id>   # ブラウザのログインが必要なので、API キーでは終了コード 3
```

### 画面

記録の詳細画面に「添付ファイル」の欄があります。添付と取り外しは、この欄だけで行います。
編集画面は添付に触れません（保存しても添付はそのまま残ります）。
「ファイルを添付」から、パソコンのファイルを RDM に保存して添付するか、RDM にあるファイルを選んで添付します。
欄にファイルをドラッグしても添付できます。

### 画像のプレビュー（`GET /files/{fileId}/content`）

```
GET /api/projects/{id}/files/{fileId}/content?variant=thumb   # 縮小画像（既定）
GET /api/projects/{id}/files/{fileId}/content?variant=full    # 拡大表示用の画像、または PDF のダウンロード
```

画面の縮小表示と拡大表示が使います。HistAct はファイルを保存せず、その都度 RDM から取ってきます。

- **サインインした本人の RDM トークンで取得します。** そのためブラウザのセッションが必要です。未ログインの人は、公開プロジェクトでも 401 です（画面ではアイコンと「サインインするとプレビューを表示します」を出します）。API キーは 403 `rdm_token_required` です。
- 先にプロジェクトの読み取り権限を確かめ、次にファイルがそのプロジェクトのものかを確かめます（RDM のファイル情報の `node` / `target` と、ダウンロード URL の `resources/<id>`）。違えば 403 `other_project` です。
- 表示する種類は JPEG / PNG / GIF / WebP だけです。**SVG はスクリプトを含められるので表示しません**（415 `unsupported_type`）。PDF は `full` でだけ、ダウンロード（`Content-Disposition: attachment`）として返します。
- 拡張子だけでなく、先頭のバイト列でも画像かどうかを確かめます。画像でなければ 415 `not_an_image` です。
- 大きさの上限: `thumb` は 20 MB、`full` の画像は 50 MB、PDF は 100 MB。超えると 413 `too_large` です。
- 縮小: `thumb` は長辺 360 px の WebP にします。`full` は 4 MB を超える画像だけ、長辺 2560 px の WebP にします（ホスティング先の応答サイズの上限に掛からないように）。
  縮小には sharp を使います。sharp は HistAct の依存には入れておらず、Cloudflare Workers では読み込めないため、本番では元の画像をそのまま返し、ブラウザ側で縮めて表示します（Node で動かす試験で sharp が入っていれば縮めます）（`X-HistAct-Preview: resized | original`）。
- ダウンロード先の転送（リダイレクト）は、RDM のホストへのものだけ最大 3 回たどります。**RDM 以外のホストへ転送されたら、トークンを送らずに止めて 502 `redirect_refused`** を返します。
- 時間切れは `thumb` 15 秒、`full` 60 秒で 504 `timeout` です。
- 成功時のヘッダは `Cache-Control: private, max-age=300`、`X-Content-Type-Options: nosniff`、`Content-Security-Policy: …; sandbox` です。エラーは `Cache-Control: no-store` の JSON です。

### 試験（ローカルのみ）

実際の RDM は呼びません。模擬 RDM（`scripts/demo/mock-rdm.ts`）に対して実行します。

```zsh
DEMO_PROJECT_ID=zzfile npm run -s demo:reset
DEMO_PROJECT_ID=zzfile MOCK_RDM_PORT=4031 npm run demo:rdm
WORKER_PORT=3401 MOCK_RDM_PORT=4031 npm run demo:app
HISREPO_URL=http://localhost:3401 HISREPO_API_KEY="$(npm run -s dev:key -- zzfile)" npx tsx scripts/dev/test-attachments.ts zzfile
```

プレビューの試験は `scripts/dev/test-file-content.ts` です（模擬 RDM に直接アップロードもするので、`MOCK_RDM_URL` も渡します）。

```zsh
HISREPO_URL=http://localhost:3401 MOCK_RDM_URL=http://127.0.0.1:4031 npx tsx scripts/dev/test-file-content.ts zzfile
```

模擬 RDM のダウンロードは、拡張子に応じた `Content-Type` を返します。
ファイル名で試験用の動きを選べます。`*.redirect-rdm.png` は同じホストへ転送、`*.redirect-external.png` は RDM 以外のホストへ転送、`other-project-*` は別プロジェクトのファイルとして振る舞います。

---

### RDM のファイルを削除する

```
DELETE /api/projects/{id}/files/{fileId}[?force=1]
hisrepo files delete <project> <fileId> [--force]
```

- GakuNin RDM の保存場所から**完全に削除**します。RDM（osfstorage）にごみ箱はなく、元に戻せません。
- **ブラウザでのログインが必要です**（RDM 側で本人の権限を確かめるため）。API キーでは 403 `rdm_token_required` になります。
- 記録に添付されているファイルは 409 `file_in_use` で拒否し、添付している記録の一覧を返します。`force=1`（CLI は `--force`）を付けると、それらの記録から添付を外してから削除します。外す前の状態は各記録の履歴に残ります。
- 削除後、そのファイルの「添付ファイル」記録は削除済みになります（履歴には残ります）。フォルダは削除できません。
- 画面では、添付ファイルの「外す」→「RDM からも削除」→「元に戻せないことを理解しました」にチェック、の順で操作します。

## 7. 仕様書に API を追加するとき（開発者向け）

仕様書は `src/lib/openapi/` にあり、zod のスキーマから生成しています。

1. `src/lib/openapi/paths/<module>.ts` に `register<Module>Paths(registry)` を書きます。
2. `src/lib/openapi/index.ts` の `MODULES` に 1 行足します。
3. 共通の型は `src/lib/openapi/schemas.ts`、エラー応答は `errors(400, 401, ...)`（`responses.ts`）を使います。
4. 実装がまだの操作にだけ `...PLANNED` を付け、マージされたら外します。

CLI の結合テストは、起動中のサーバに対して次で実行します。

```zsh
HISREPO_URL=http://localhost:3107 HISREPO_API_KEY="$(npm run -s dev:key -- zzcli1)" zsh scripts/dev/test-cli.zsh zzcli1
```

## 8. ノートブックから記録する（Google Colab・GakuNin RDM の Jupyter）

Python のノートブックで分析したとき、最後に数行を足すと、HistAct に次の記録ができます。
設計の判断は [architecture.md「ノートブックからの記録」](../design/architecture.md)。

- 作業（既定は「情報の取り出し」）: 使ったデータ、スクリプト、関わった人、実行環境、方法、条件・パラメータ、できた図
- スクリプト: 実行したコードの版（SHA-256 の先頭 12 桁）、Python と使ったライブラリの版、実行環境、ノートブックの URL。実行したコードは `.py` にして RDM に置き、添付します
- 図: 画像を RDM に置いて添付します。「どの作業から生まれたか」「元になったデータ」も入ります
- 実行環境（Google Colab、GakuNin RDM の Jupyter、手元の計算機）: ソフトウェアとして 1 件。2 回目からは同じものを使います

### 準備

1. GakuNin RDM の「設定」→「個人用アクセストークン」でトークンを作ります。書き込みの権限（`full_write`）を付けます。**鍵はこれ 1 つです。** 権限はその場で RDM に確かめるので、7 日ルールもかかりません。
2. 鍵はノートブックに書きません。Colab なら左の鍵マーク（シークレット）に `RDM_TOKEN` という名前で入れ、このノートブックからのアクセスを許可します。Jupyter なら環境変数に入れます。
3. （RDM のトークンを HistAct に渡したくないとき）HistAct の API キーを `HISTACT_API_KEY` に入れても動きます。この場合、書き込めるのはブラウザでプロジェクトを開いてから 7 日以内で、図は RDM に添付されません（`RDM_TOKEN` も入れれば添付されます）。

### 使い方

```python
!wget -q https://histact.ldas.jp/histact.py
import histact

# project = histact.create_project("碑文ネットワークの分析")   # プロジェクトを新しく作るとき（RDM に非公開で。ID が返る）

run = histact.start("zzexample", "碑文データからネットワーク図を作る")   # GakuNin RDM のプロジェクト ID と、作業のタイトル（鍵は RDM_TOKEN）
run.used("架空の碑文データセット inscriptions.csv")                  # HistAct に登録済みの記録（名前をそのまま、または IRI）
run.person("碑文 葵（架空）")                                        # 関わった人（登録済み。任意）
run.method("社会ネットワーク分析")
run.params(seed=42, layout="spring")

# …分析…
plt.savefig("network.png")
run.figure("network.png", "碑文に見える人的関係のネットワーク図")

run.finish(script="build_network.ipynb", url="https://colab.research.google.com/drive/…")
```

- `start(..., kind="interpreting")` で作業の種類を変えられます（`extracting` 情報の取り出し、`interpreting` 解釈、`editing` 史料の編集、`activity` 種類を決めない）。
- 使ったデータ・人は、先に HistAct に登録しておきます（名前が同じ記録が 2 件以上あると止まるので、そのときは IRI で指定します）。
- 同じコードで 2 回実行すると、スクリプトの記録は同じものを使います。コードを 1 文字でも変えると、新しい版の記録ができます。
- 鍵は `histact.start(..., api_key=..., rdm_token=...)` でも渡せますが、ノートブックを共有すると鍵も渡るので勧めません。
- 送り先を変えるときは `HISTACT_URL`（既定 `https://histact.ldas.jp`）。

### 試験（ローカルのみ）

```zsh
DEMO_PROJECT_ID=zzpy1 MOCK_RDM_PORT=4321 npx tsx scripts/demo/mock-rdm.ts
WORKER_PORT=3121 MOCK_RDM_PORT=4321 npm run demo:app
HISTACT_URL=http://localhost:3121 HISTACT_API_KEY=$(DEV_USER_ID=demouser npm run -s dev:key -- zzpy1 | tail -1) python3 scripts/dev/test-histact-py.py zzpy1
```

RDM なし・あり・別人のトークン（何も書き込まずに止まる）・ノートブックのセル・RDM のトークンだけ・別人／期限切れの RDM トークン・RDF の書き出しを確かめます。

---

## 9. 複数プロジェクト横断比較（`/api/cross-project/compare`）と全体プロセス図

閲覧権限のある複数プロジェクト（論文）を横断し、共通のソフトウェア・史料・データセット・引用文献・場所・人物・作業と、各プロジェクトでそこから導かれた知見・叙述（`hisrepo:HistoricalKnowledge` / `hisrepo:HistoricalDescription`）を Postgres のみで比較できます（トリプルストア不使用）。

```zsh
curl -H "Authorization: Bearer $HISREPO_API_KEY" \
  "https://histact.ldas.jp/api/cross-project/compare?q=pandas&category=software&minProjects=2"
```

| クエリ引数 | 意味 |
|---|---|
| `q` | 名称・URL の絞り込み（任意、200 文字まで） |
| `category` | `software` / `source` / `cited` / `place` / `agent` / `activity` / `other`（任意） |
| `minProjects` | 共通要素とみなす最小プロジェクト数（1〜50、既定 `2`） |
| `project` | 対象プロジェクト ID（繰り返し指定可。省略時は閲覧権限のある参加プロジェクト全体） |
| `limit` | 返すグループ数の上限（1〜200、既定 `100`） |

また、`GET /api/projects/{id}/activities/network` は `includeCitations=1` を付けると引用文献（`hisrepo:citing`）と CiTO 関係（`cito:supports` / `qualifies` / `disputes`）も含めて返します（既定は `false`）。画面「研究の構造」の「プロセス図」タブがこのオプションを使ってプロジェクト全体の研究フローを俯瞰表示します。
