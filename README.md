# HistAct - 研究データ管理システム

デジタル・ヒストリー研究支援「行為」の構造化を軸とする研究データ管理システム

- **本番:** https://histact.ldas.jp （API の仕様書: [/api-docs](https://histact.ldas.jp/api-docs)）
- **使い方:** [利用者マニュアル](docs/manual/README.md)
- **開発に参加する:** [CONTRIBUTING.md](CONTRIBUTING.md)（手元での動かし方、変更したら直す文書の対応表）
- **AI エージェントで作業する:** [AGENTS.md](AGENTS.md)（Claude Code は [CLAUDE.md](CLAUDE.md) 経由で読む）
- **文書の一覧:** [docs/README.md](docs/README.md)
- **設計の判断:** [docs/design/architecture.md](docs/design/architecture.md)

## 📖 概要

歴史研究の過程で生成されるデータ資源と、それを生成・利用する研究「行為」の接続に基づく、新しい研究データ管理手法を提供します。GakuNin RDMとの連携により、研究プロセスの文脈情報を含めた包括的なデータ管理を実現します。

## 🎯 主な機能

### 研究行為の記録
データの作成・編集・分析などの研究行為を構造化して記録します。

### 文脈情報の保存
データがどのような文脈で作成・利用されたかを記録し活用できます。

### 研究プロセス管理
エージェントやワークフローを活用した研究プロセスの効率化を実現します。

## 🚀 技術スタック

- **画面**: Vite + React の SPA（React Router）
- **API**: Hono の Worker（Cloudflare Workers）。画面のファイルは Workers Assets が配る
- **データ**: Postgres（Prisma）が正本。RDF（Turtle 等）はそこから書き出し。Dydra への反映と公開 SPARQL は 2026-12-09 に廃止
- **認証**: GakuNin RDM（OAuth）、API キー
- **国際化**: use-intl（日本語が既定、英語は `/en/`）
- **スタイリング**: Tailwind CSS
- **API仕様**: OpenAPI 3.1 with Zod validation

## 📦 セットアップ

手元での動かし方（ローカル Postgres、1Password なしの `npm run worker:dev`、画面確認用のデモ）は
**[CONTRIBUTING.md](CONTRIBUTING.md#1-手元で動かす)** を見てください。

```zsh
npm ci
npm run db:up
npm run prisma:local -- migrate deploy
npm run demo:rdm     # モックの GakuNin RDM（別のターミナルで）
npm run demo:app
```

[http://localhost:8787](http://localhost:8787) で起動します（ログインは http://localhost:8787/api/auth/dev-login ）。

## 🏗️ プロジェクト構造

ディレクトリごとの役割は [AGENTS.md の「地図」](AGENTS.md#地図) にまとめています。

## 🌍 多言語対応

現在、日本語と英語に対応しています。デフォルトは日本語で、URLにプレフィックスはつきません。

- 日本語: `/` (プレフィックスなし)
- 英語: `/en/`

### 翻訳の使用方法

```tsx
import { useTranslations } from 'use-intl';

export default function Component() {
  const t = useTranslations('HomePage');
  return <h1>{t('title')}</h1>;
}
```

## 🎨 ダークモード

システム設定に連動したダークモード切り替えに対応しています。

```tsx
<div className="bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100">
  {/* コンテンツ */}
</div>
```

## 📡 API

画面でできる操作は、API からも行えます（API ファースト）。
詳しい説明は **[docs/api/README.md](docs/api/README.md)** を参照してください。

- 仕様書: `/api-docs`（Swagger UI）、`/api/openapi.json`（OpenAPI 3.1）
- 認証: プロフィール画面で API キーを発行し、`Authorization: Bearer hisrepo_...` を付けます
- 主なエンドポイント: `/api/projects/{id}/resources`（一覧・作成）、`/api/projects/{id}/resources/{resourceId}`（取得・更新・削除、版番号で競合検出）、`/api/projects/{id}/rdf/export`、`/api/projects/{id}/rdf/import`

## 💻 CLI

API をコマンドラインから操作する `hisrepo` を同梱しています。

```bash
export HISREPO_URL=http://localhost:8787
export HISREPO_API_KEY_OP='op://Personal/HistAct API key/credential'
npm run -s hisrepo -- resources list zzexample --kind activity
npm run -s hisrepo -- resources create zzexample --kind activity --type hisrepo:Collecting --set rdfs:label="資料調査"
npm run -s hisrepo -- rdf export zzexample -o zzexample.ttl
```

API キーは引数では渡せません（シェル履歴に残るため）。環境変数か `--api-key-stdin` を使います。
コマンド一覧は `npm run -s hisrepo -- --help`、使い方は [docs/api/README.md](docs/api/README.md#4-clihisrepo)。

## 🧪 開発コマンド

```bash
# 開発サーバー起動（API は :8787、画面は :5173 で、変更がすぐ反映される）
npm run worker:dev
npm run web:dev

# 画面のビルドと Worker の容量の確認（配備はしない）
npm run cf:build

# コード品質チェック
npm run lint
npm run typecheck

# 文書の更新漏れの確認（origin/main との差分）
npm run -s docs:check
```

確かめるべきテストの一覧は [CONTRIBUTING.md](CONTRIBUTING.md#4-確かめること) にあります。

## 🚀 デプロイ

Cloudflare Workers に配置し、DB は Supabase の Postgres を Hyperdrive 経由で使います。手順は [docs/deploy/cloudflare.md](docs/deploy/cloudflare.md)。

## 📄 ライセンス

MIT License（[LICENSE](LICENSE)）。

`ontology/HisRePO.ttl` は小川 潤さんの HisRePO オントロジーの写しで、CC BY 4.0 です（[ontology/HisRePO.LICENSE.md](ontology/HisRePO.LICENSE.md)）。

## 🤝 貢献

プルリクエストを歓迎します。手順と、コードを変えたときに直す文書は [CONTRIBUTING.md](CONTRIBUTING.md) を見てください。

## 📞 お問い合わせ

GakuNin RDMアカウントでログインして、研究データと研究プロセスの統合管理を始めましょう。