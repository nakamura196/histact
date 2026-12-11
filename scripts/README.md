# HisRepo スクリプトドキュメント

このディレクトリには、DrupalのJSON:APIからコンテンツタイプとフィールド定義を取得し、TypeScript型定義やSHACLシェイプを生成するスクリプトが含まれています。

## 目次

- [フィールド定義のエクスポート](#フィールド定義のエクスポート)
- [SHACLシェイプの生成](#shaclシェイプの生成)
- [TypeScript型定義の生成](#typescript型定義の生成)
- [出力ファイル](#出力ファイル)

## フィールド定義のエクスポート

### スクリプト: `export-field-definitions.js`

DrupalのJSON:APIからコンテンツタイプのフィールド定義を取得し、詳細な情報をJSON形式で出力します。

#### 出力される情報

各フィールドについて以下の情報が含まれます:

- **fieldName**: Drupalのフィールド名
- **label**: フィールドのラベル
- **fieldType**: フィールドタイプ（例: `string`, `entity_reference`, `datetime`）
- **cardinality**: カーディナリティ（`1` = 単一値、`unlimited` = 無制限）
- **isMultiple**: 複数値を許可するかどうか
- **required**: 必須フィールドかどうか
- **description**: フィールドの説明
- **isEntityReference**: エンティティ参照（関係性）かどうか
- **targetEntityType**: 参照先のエンティティタイプ（エンティティ参照の場合）
- **targetBundles**: 参照可能なバンドル（コンテンツタイプ）のリスト
- **settings**: フィールド設定
- **storageSettings**: ストレージ設定

### 使い方

#### すべてのコンテンツタイプをエクスポート:

```bash
npm run export-fields
```

出力: `scripts/output/all-content-types-fields.json`

#### 特定のコンテンツタイプをエクスポート:

```bash
npm run export-fields hisrespo_collecting
```

出力: `scripts/output/hisrespo_collecting-fields.json`

### 出力例

```json
{
  "exportDate": "2025-10-15T06:36:17.409Z",
  "source": "https://histact.aws.ldas.jp/jsonapi",
  "contentType": {
    "contentTypeId": "hisrespo_collecting",
    "contentTypeName": "hisrespo:Collecting",
    "description": "",
    "fieldCount": 10,
    "fields": [
      {
        "fieldName": "field_prov_startedattime",
        "label": "prov:startedAtTime",
        "fieldType": "datetime",
        "cardinality": 1,
        "isMultiple": false,
        "required": true,
        "description": "",
        "storageSettings": {
          "datetime_type": "datetime"
        }
      },
      {
        "fieldName": "field_prov_wasassociatedwith",
        "label": "prov:wasAssociatedWith",
        "fieldType": "entity_reference",
        "cardinality": 1,
        "isMultiple": false,
        "required": false,
        "description": "",
        "isEntityReference": true,
        "targetEntityType": "node",
        "targetBundles": {
          "prov_organization": "prov_organization",
          "prov_person": "prov_person"
        }
      }
    ]
  }
}
```

## SHACLシェイプの生成

### スクリプト: `generate-shacl-shapes.js`

エクスポートされたフィールド定義からSHACL (Shapes Constraint Language) RDF/Turtleファイルを生成します。

### 前提条件

SHACLシェイプを生成する前に、フィールド定義をエクスポートしておく必要があります:

```bash
npm run export-fields
```

### 使い方

#### すべてのコンテンツタイプのSHACLシェイプを生成:

```bash
npm run generate-shacl
```

出力:
- 個別ファイル: `scripts/output/shacl/{content-type}-shape.ttl`
- 統合ファイル: `scripts/output/shacl/all-shapes.ttl`

#### 特定のコンテンツタイプのSHACLシェイプを生成:

```bash
npm run generate-shacl hisrespo_collecting
```

出力: `scripts/output/shacl/hisrespo_collecting-shape.ttl`

### 生成されるSHACL形式の特徴

- **名前空間の自動認識**: `prov:`, `hisrepo:`, `schema:` などの既知のプレフィックスを自動的に認識
- **データタイプ制約**: フィールドタイプに応じたXSDデータタイプ（`xsd:string`, `xsd:dateTime`など）
- **カーディナリティ制約**: `sh:minCount`, `sh:maxCount`による制約
- **エンティティ参照**: `sh:nodeKind sh:IRI`による参照の表現
- **ターゲットタイプ**: コメントで参照可能なコンテンツタイプを記載

### 出力例

```turtle
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix hisrepo: <https://hisrepo.ndl.go.jp/ontology#> .
@prefix prov: <http://www.w3.org/ns/prov#> .

hisrepo:HisrespoCollectingShape
  a sh:NodeShape ;
  sh:targetClass hisrepo:HisrespoCollecting ;
  rdfs:label "hisrespo:Collecting" ;
  sh:property
    [
      sh:path prov:startedAtTime ;
      sh:name "prov:startedAtTime" ;
      sh:datatype xsd:dateTime ;
      sh:maxCount 1 ;
      sh:minCount 1
    ] ,
    [
      sh:path prov:wasAssociatedWith ;
      sh:name "prov:wasAssociatedWith" ;
      sh:nodeKind sh:IRI ;
      # Target types: prov_organization, prov_person
      sh:maxCount 1
    ] .
```

## TypeScript型定義の生成

### 既存のスクリプト

以下のスクリプトでTypeScript型定義を生成できます:

```bash
# 基本的な型定義
npm run generate-types

# 直接型定義
npm run generate-types-direct

# 関係性を含む型定義
npm run generate-types-with-relationships
```

## 出力ファイル

### ディレクトリ構造

```
scripts/
├── output/
│   ├── all-content-types-fields.json      # 全コンテンツタイプのフィールド定義
│   ├── {content-type}-fields.json         # 個別のコンテンツタイプのフィールド定義
│   └── shacl/
│       ├── all-shapes.ttl                  # 全コンテンツタイプのSHACLシェイプ（統合）
│       └── {content-type}-shape.ttl        # 個別のコンテンツタイプのSHACLシェイプ
└── ...
```

## ワークフロー例

### 1. フィールド定義のエクスポートからSHACL生成まで

```bash
# ステップ1: フィールド定義をエクスポート
npm run export-fields

# ステップ2: SHACLシェイプを生成
npm run generate-shacl

# ステップ3: TypeScript型定義を生成（オプション）
npm run generate-types-with-relationships
```

### 2. 特定のコンテンツタイプのみ処理

```bash
# ステップ1: 特定のコンテンツタイプのフィールド定義をエクスポート
npm run export-fields hisrespo_collecting

# ステップ2: そのコンテンツタイプのSHACLシェイプを生成
npm run generate-shacl hisrespo_collecting
```

## フィールドタイプとXSDデータタイプのマッピング

| Drupalフィールドタイプ | XSDデータタイプ |
|----------------------|---------------|
| `boolean` | `xsd:boolean` |
| `integer` | `xsd:integer` |
| `decimal` | `xsd:decimal` |
| `float` | `xsd:float` |
| `string` | `xsd:string` |
| `text` | `xsd:string` |
| `datetime` | `xsd:dateTime` |
| `link` | `xsd:anyURI` |
| `entity_reference` | `sh:IRI` (ノード参照) |

## カスタマイズ

### 環境変数

スクリプトは以下の環境変数をサポートしています:

- `DRUPAL_API_KEY`: Drupal APIキー（デフォルト値あり）

### 名前空間プレフィックスの追加

`generate-shacl-shapes.js`の`knownPrefixes`配列に新しい名前空間を追加できます:

```javascript
const knownPrefixes = ['prov', 'hisrepo', 'schema', 'rdfs', 'rdf', 'dcterms', 'foaf'];
```

## トラブルシューティング

### フィールド定義が見つからない

SHACLシェイプを生成する前に、まずフィールド定義をエクスポートしてください:

```bash
npm run export-fields
```

### 重複フィールド警告

フィールド定義のエクスポート時に重複フィールドが検出されると警告が表示されますが、自動的にスキップされます。

## 将来の拡張

このスクリプトは、以下のような拡張を想定して設計されています:

1. **アプリケーションプロファイルの生成**: RDF Application Profiles (DCAT-AP等)の生成
2. **JSON-LDコンテキストの生成**: JSON-LDでの利用のためのコンテキスト定義
3. **OWLオントロジーの生成**: より詳細なセマンティック定義
4. **データバリデーション**: 実データに対するSHACLバリデーション
