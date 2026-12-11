# 文書の一覧

HistAct の文書を、読む人ごとにまとめた索引です。
文書を足したら、ここに 1 行足してください（`npm run docs:check` が確認します）。

- 本番: https://histact.ldas.jp
- API の仕様書（画面）: https://histact.ldas.jp/api-docs

## 研究者（利用者）向け

| 文書 | 内容 |
|---|---|
| [manual/README.md](./manual/README.md) | 利用者マニュアル。ログイン、作業の記録、史料の登録、添付、検索、Excel 取り込み、困ったとき |
| [manual/video/](./manual/video/) | 操作動画（機能ごと、利用例ごと）。一覧は [manual/video/README.md](./manual/video/README.md)、台本は `video/scripts/*.json` |

## 開発に参加する人（人と AI エージェント）向け

| 文書 | 内容 |
|---|---|
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | 手元での動かし方、ブランチ、コミット、確かめること、**変更の種類 → 更新すべき文書** |
| [../AGENTS.md](../AGENTS.md) | AI エージェント向けの地図・コマンド・決まり（Claude Code は `CLAUDE.md` 経由で読む） |
| [design/architecture.md](./design/architecture.md) | 設計書。何を決めたか、なぜか、却下した案。設計に関わる変更の前に読む |
| [design/react-hono-migration.md](./design/react-hono-migration.md) | Cloudflare への移行計画（Vite + React の SPA と Hono の API Worker）。構成・ログイン・作業の分担表（英語） |
| [ontology/proposals/hisrepo-date-text-properties.ttl](../ontology/proposals/hisrepo-date-text-properties.ttl) | 書かれたとおりの日付を持つ述語の定義案（HisRePOnto への提案） |
| [ontology/README.md](./ontology/README.md) | オントロジー（クラス・語彙）の説明と、`ontology/` の定義の直し方 |
| [../src/messages/README.md](../src/messages/README.md) | 画面の文言ファイルの分け方、用語（glossary）と詳しい表示の決まり |
| [../TODO.md](../TODO.md) | 残っている作業（所有者の操作が要るもの、本番の切り替え、開発側） |
| [../.env.example](../.env.example) | 必要な環境変数の一覧（値は 1Password の参照） |

## API・CLI を使う人向け

| 文書 | 内容 |
|---|---|
| [api/README.md](./api/README.md) | 認証（API キー、7 日・30 日のルール）、データの形、curl の例、CLI `hisrepo`、RDF の入出力、添付。§7 は API を足す開発者向け |
| [api/cli-guide.md](./api/cli-guide.md) | CLI だけで「プロジェクトを作る → 取り込む → 照合する → 書き出す」を行う手順。トークンの扱い、各コマンドの期待される出力、失敗の読み方、本番の手順（英語。人と AI エージェント向け） |
| [api/profiles.md](./api/profiles.md) | 入力項目の設定（プロファイル）とクラスの API（英語） |
| `/api/openapi.json` | OpenAPI 3.1。正本は `src/lib/openapi/` |

## 配置・運用する人（所有者）向け

| 文書 | 内容 |
|---|---|
| [deploy/cloudflare.md](./deploy/cloudflare.md) | Cloudflare（Vite SPA + Hono Worker）への配備、シークレット、Hyperdrive、定期実行、監視、手元での開発 |
| [deploy/github-security.md](./deploy/github-security.md) | Dependabot、CI（文書チェックを含む）、週次の audit、自動マージと、所有者が一度だけ行う設定 |

## 評価・報告（その日時点の記録。後から書き換えない）

| 文書 | 内容 |
|---|---|
| [usability/2026-09-evaluation.md](./usability/2026-09-evaluation.md) | 使いやすさの評価（初回）。ペルソナ 2 人・10 タスク、用語の置き換え表 |
| [usability/2026-09-reevaluation.md](./usability/2026-09-reevaluation.md) | 使いやすさの再評価と第 2 回の修正結果 |
| [usability/2026-09-persona-c.md](./usability/2026-09-persona-c.md) | ペルソナ C（デジタル・ヒストリアン）での評価。データ・スクリプト・図・解釈の記録と、RDF での PROV の鎖の確認 |

## ブログ記事の下書き

| 文書 | 内容 |
|---|---|
| [blog/why-rdf-store-is-not-suitable-for-routine-editing.md](./blog/why-rdf-store-is-not-suitable-for-routine-editing.md) | RDF ストアを正本にしていて起きた問題と、Postgres 正本へ移した判断 |
| [notes/bib-lookup.md](./notes/bib-lookup.md) | 実験ノート: DOI・ISBN からの書誌自動入力。登録機関ごとの CSL JSON の違いの実測（33 DOI）と、計測スクリプト・説明 PDF |

## その他

- `scripts/README.md` は Drupal 時代の型生成スクリプトの説明で、今の構成には当てはまりません。
