# RDF ストアは「公開」には強いが「日常編集」には向かない — 実際に運用して気づいたこと

> **廃止（2026-12-09）:** Dydra への定期反映と公開 SPARQL（`/api/sparql`）は廃止した。RDF の公開は Turtle の書き出しだけである。以下は当時の記録として残している。

## 概要

研究データ管理システム HistAct を開発する過程で、メタデータの正本(source of truth)を RDF ストア(Dydra)に置く構成を試した結果、**定常的な編集ワークロードに RDF ストアを使う限界**にぶつかりました。本記事ではその具体的な痛点と、Postgres を編集の正本に据えて RDF ストアは LOD 公開専用ミラーに格下げするハイブリッド構成への移行判断を整理します。

## 背景: なぜ最初は RDF ストア一本だったか

HistAct は歴史研究プロセスを `prov:Activity` のサブクラスとして構造化し、PROV-O / Dublin Core / 独自 HisRePOnto 語彙を使って表現するシステムです。GakuNin RDM のプロジェクトを Named Graph として束ね、Activities・Entities・Agents をその graph に書き込んでいきます。SHACL Profile (`sh:NodeShape`) でフォームのスキーマを動的に決められるため、RDF だけで完結する設計には強い吸引力がありました。

公開・横断検索の観点では確かに筋がよく、SPARQL 一発でプロジェクトをまたいだ問い合わせができます。しかしアプリの実装が進むにつれ、**「ユーザーが日常的にフォームでメタデータを編集する」というワークロード**で構造的な問題が次々に表面化してきました。

## 痛点1: 単純な更新が SPARQL DELETE/INSERT パターンになる

たとえば「Activity の説明文を一文字直す」を実装すると、こうなります。

```sparql
DELETE {
  GRAPH <https://api.rdm.nii.ac.jp/v2/nodes/abc12/> {
    <...activities/uuid> ?p ?o .
  }
}
INSERT {
  GRAPH <https://api.rdm.nii.ac.jp/v2/nodes/abc12/> {
    <...activities/uuid> a <...#Collecting> .
    <...activities/uuid> dcterms:created "2024-09-01T..."^^xsd:dateTime .
    <...activities/uuid> dcterms:modified "2026-05-28T..."^^xsd:dateTime .
    <...activities/uuid> rdfs:label "新しいラベル"^^xsd:string .
    # ...他の全プロパティを再構築...
  }
}
WHERE {
  GRAPH <...> { <...activities/uuid> ?p ?o . }
}
```

「全消し → 全入れ直し」になる理由は、`dcterms:modified` のような単一プロパティを RDF で「上書き」する素直なオペレーションが存在しないからです(同じ主語+述語でも複数オブジェクトを取れる仕様なので、`UPDATE` 一発で 1 つに絞ることができない)。

結果として、

- 既存の `dcterms:created` を **削除前に取り出して保存**(これも別の SPARQL クエリ)
- 全プロパティ消去
- 取り出した `created` も含めて全部入れ直し

という 3 ステップになります。RDB なら `UPDATE activities SET description = $1, modified_at = NOW() WHERE id = $2` の 1 行で済む話です。

## 痛点2: 単純な「最終アクセス時刻の刻印」すら不安定

API キー周りの実装で、認証成功時に `lastUsedAt` を更新したかったのですが、コードベースには次のコメントが残っています。

```typescript
export async function touchLastUsed(id: string): Promise<void> {
  // Updating lastUsedAt requires DELETE+INSERT pattern matching, which Dydra
  // appears not to support reliably. Skip silently for now;
  void id;
}
```

トランザクション境界・並行更新・DELETE/INSERT パターンの組み合わせは、トリプルストアの実装ごとに挙動が変わります。ベンダー依存のバグに突き当たると、**RDB なら 5 分で書ける機能が、いきなり「諦める or ベンダーに問い合わせる」になる**。これは編集ワークロードを担う基盤として致命的です。

## 痛点3: スキーマ強制が緩い

述語名のタイポは黙って通ります。`prov:wasAssociatedWith` を `prov:wasassociatedwith` と書いてもエラーにはならず、SPARQL の WHERE 句で引かれなくなるだけ。アプリのフロントで生成したフォーム値を triples に組み立てるロジックの中に、こんなコードが入り込んできます。

```typescript
function normalizeProvUri(uri: string): string {
  // SHACL profile 側の URI が小文字化されてしまうので
  // PROV 仕様のキャメルケースに戻すマッピング
  const provTerms: Record<string, string> = {
    'startedattime': 'startedAtTime',
    'wasassociatedwith': 'wasAssociatedWith',
    // ...20件くらい続く...
  };
  // ...
}
```

このコードは「あるべきではない」 — 本来は SHACL バリデーションがスキーマ違反を検出すべきです。しかしほとんどのトリプルストアは書き込み時に SHACL を自動適用しないので、別途バリデーションパスを通すか、アプリ側で URI を正規化するかになります。RDB なら `CHECK` 制約や `ENUM` 型で同等のことが宣言的に書けます。

## 痛点4: 履歴・監査・下書き・楽観ロックがネイティブにない

「誰が・いつ・どのプロパティを・どう変えたか」を追跡したいだけで、

- Named Graph に versioned ID を付けて差分管理する
- すべての書き込みを `prov:wasGeneratedBy` でラップする
- 別 graph に audit log を吐く

など、設計判断と実装が必要になります。「下書き保存」「公開取り消し」も同様で、トリプル単位で `draft:`/`published:` を分けて回す独自仕組みになりがちです。

RDB なら `updated_at` カラム、`history` テーブル + トリガ、`status ENUM` カラム、`version INT` (楽観ロック用) を足すだけで全部解決します。

## 痛点5: パフォーマンス

これは実装に依存しますが、多くのトリプルストアは **大量の細粒度書き込み**に最適化されていません。SPARQL UPDATE 経由の単発 INSERT は HTTP レイテンシ + パーサ + 制約評価 + index 更新を毎回踏みます。Dydra のような managed サービスでは、`Connection: close` を入れないと socket 半閉じで `UND_ERR_SOCKET` が出るような事象にも遭遇しました(これもコードベースに retry ロジックが残っています)。

「数百件の Activity を一括登録する」場合、RDB の `INSERT ... VALUES (...), (...), ...` や `COPY` 相当の機能が標準で揃っていないと、毎件 HTTP round trip でこの種のシステムは即座に詰まります。

## 結論: 「正本」と「公開」を分ける

ここまでの痛点はすべて「RDF ストアを編集の正本にする」ことから来ています。逆に **公開・LOD・SPARQL 横断検索**の文脈では RDF ストアは強力です。Linked Open Data の URI 解決、Federated Query、PROV や SHACL の表現力 — これらは RDB では出せない価値です。

したがって筋のいい構成は次のようになります。

```
編集 ── Postgres (正本)
           │
           └── 夜間バッチで graph 再構築 ──→ RDF ストア (公開ミラー)
                                                 │
                                                 └── SPARQL endpoint / LOD URI 解決
```

- 編集 UI からは Postgres にしか書かない
- Activity・Entity・Agent は共通カラム + JSONB プロパティ(SHACL profile が拡張されてもマイグレーション不要)
- 夜間バッチで Postgres から RDF を生成し、対象 Named Graph を `DROP GRAPH` → `INSERT DATA` で置き換え
- 公開 SPARQL endpoint は引き続き RDF ストア側

「日次でしか反映されない」と聞くと一見退化に見えますが、**公開メタデータは編集中の動く対象ではなく、確定したスナップショット**として扱うべきもので、これは退化ではなく分業です。むしろリアルタイム双方向同期を諦めることで、編集側に普通の RDB 機能(トランザクション・履歴・楽観ロック・下書き)を取り戻せます。

## まとめ

- RDF ストアは **「読み・公開・横断」** には強い
- RDF ストアは **「日常的な編集 CRUD」** には構造的に弱い
- 「全部 RDF で完結」は理想だが、編集ワークロードが本格化する前にどこかで限界が来る
- **Postgres を正本、RDF をプロジェクション**するハイブリッドが、現実的な落とし所
- 「メタデータは編集される生き物 / RDF は公開された静物」と割り切ると設計判断が楽になる

HistAct はこの方針で改修を進めています。同じく研究データ管理や LOD 系のシステムで RDF ストア一本に倒したくなった人にとって、本記事が「思い止まる前に検討しておきたい論点」のチェックリストになれば幸いです。

## タグ

- RDF
- SPARQL
- Postgres
- Dydra
- アーキテクチャ
- 研究データ管理
