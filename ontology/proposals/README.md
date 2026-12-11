# HisRePO への提案（HistAct から）

最終更新: 2026-12-09

このフォルダには、HistAct が HisRePO に追加・変更をお願いしたい語をまとめています。

- `*.ttl`（このフォルダの直下）: **HistAct がすでに使っている**提案中の語です。`npm run ontology:build` が読み込みます。
  いまは「書かれたとおりの日付」の 10 属性（`hisrepo-date-text-properties.ttl`）と、出典の箇所（`hisrepo-source-locator.ttl`、2026-12-09）です。
- `drafts/*.ttl`: **相談のための下書き**です。`ontology:build` は読み込まず、HistAct のコードとデータでは使っていません。
  承認されたら HisRePO.ttl に入れていただき、HistAct 側は `npm run ontology:update` で取り込んでから使い始めます。

---

## デジタル・ヒストリーの研究過程について（2026-09-14）

「データにスクリプトをかけて図を作り、解釈する過程を記録する」ための提案です。

**新しい `hisrepo:` の語は使わずに記録できるようにしました。**
データセットは `schema:Dataset`、スクリプトは `schema:SoftwareSourceCode`（`schema:codeRepository`・`schema:version`）、
使ったソフトウェアや AI モデルは `prov:SoftwareAgent`（`prov:wasAssociatedWith`）、できた図は `schema:ImageObject` です。
作業は既存の `hisrepo:Extracting`（図を作る）、`hisrepo:Interpreting`（図を読む）、`hisrepo:Colligating` を使い、
入力は `prov:used`、出力は `prov:generated` でつないでいます。
記録の形と、選ばなかった案は [docs/design/architecture.md](../../docs/design/architecture.md) §4「デジタル・ヒストリーの研究過程」にあります。
架空の碑文データでの例（ユースケース C）は `scripts/demo/seed/seed-usecase-c.zsh` で作れます。

そのうえで、HisRePO 側で決めていただきたい点が 4 つあります。下書きは [drafts/hisrepo-digital-history.ttl](drafts/hisrepo-digital-history.ttl) です。

| # | ご相談 | いま HistAct での代わり |
|---|---|---|
| P1 | `hisrepo:appliedMethod` と `hisrepo:appliedAlgorithm` の `rdfs:domain` が `hisrepo:Collecting` になっています。推論すると、方法を書いた「情報の取り出し」「解釈」の記録がすべて「収集」でもあることになります。`prov:Activity` に広げてよいでしょうか | そのまま使っています（HistAct は推論をしないので画面には影響なし） |
| P2 | 計算の条件（乱数の種、閾値など）を、アルゴリズムと分けて書く属性（案: `hisrepo:appliedParameter`）は要りますか | `hisrepo:appliedAlgorithm` に文章で書いています（画面の名前は「条件・パラメータ」） |
| P3 | 生成 AI に与えたプロンプトを書く属性（案: `hisrepo:prompt`）は要りますか。それとも、プロンプトはファイルとして残すのがよいでしょうか | 要点を「条件・パラメータ」に、全文はファイルにして作業に添付しています |
| P4 | 「計算する」「可視化する」を `hisrepo:Interpreting` の下の独立したクラスにするか、`hisrepo:Extracting` のままでよいか | `hisrepo:Extracting` を使っています |

生成 AI の扱いについて、HistAct では次のように記録する形にしました（語は増やしていません）。ご意見をいただけると助かります。

- モデルは `prov:SoftwareAgent` の記録 1 件にし、`schema:softwareVersion` に提供元の示す識別子、説明に「クラウドか手元か」を書く。
- AI の出力（下書き）を生んだ作業と、人がそれを確かめて使えるデータや知見にした作業を、別の記録に分ける。誰がどの段階で判断したかを PROV の上で追えるようにするためです。

---

## 出典の箇所と、先行研究との関係について（2026-12-09）

公刊された論文の研究過程を HistAct の記録に起こす試作からの提案です。

| # | ご相談 | いま HistAct での代わり |
|---|---|---|
| P5 | 他人の論文から起こした記録に「論文の中のどこか」（節・ページ・セル・図）を書く属性 `hisrepo:sourceLocator` を HisRePO に入れてよいでしょうか（`hisrepo-source-locator.ttl`）。`bibo:locator` は定義域が `bibo:Document` なので使いませんでした | 提案中の語のまま使っています。論文そのものは `dcterms:source` で指します |
| P6 | 知見と先行研究の関係に CiTO の `cito:supports`・`cito:qualifies`・`cito:disputes` を使いました。HisRePO の推奨に入れるか、`hisrepo:citing` のように作業の側にも同じ区別が要るか | 知見・記述の記録に直接付けています（オーバーレイで画面の名前だけ付けた） |
