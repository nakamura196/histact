# AGENTS.md — HistAct で作業するエージェントへ

HistAct は歴史研究の「作業」と史料・成果物を記録する研究データ管理システム。
画面は Vite + React の SPA、API は Hono の Worker（Cloudflare Workers）、DB は Postgres（Prisma）。データの正本は Postgres で、RDF はそこから書き出す。
GakuNin RDM でログインし、権限も RDM に確認する。本番は https://histact.ldas.jp 。

人間向けの詳しい手順は [CONTRIBUTING.md](CONTRIBUTING.md)、文書の一覧は [docs/README.md](docs/README.md)。
**設計の判断は [docs/design/architecture.md](docs/design/architecture.md) にある。設計に関わる変更の前に必ず読む。**

## 最重要の決まり

1. **コードを変えたら、同じ変更の中で文書も直す。** 下の対応表に従い、最後に `npm run -s docs:check -- --worktree` を流す。
2. **テストや試行でリモートに書き込まない。** Supabase、Dydra（`DYDRA_*`）、本物の GakuNin RDM は対象外。使うのはローカル DB（`127.0.0.1:54329`）とモック RDM だけ。テスト用のプロジェクト ID は `zz` で始める。
3. **秘密情報をファイル・コミット・ログに出さない。** `.env.*` には `op://` 参照だけ。`git add -A` / `git add .` を使わず、パスを指定する。
4. **依存を勝手に増やさない。** 要るなら理由を説明し、版を固定し、公開から 7 日以上の版にする（CONTRIBUTING.md §5）。
5. **並行作業は git worktree で分ける**（`../histact.worktrees/<topic>`）。他の worktree のファイルを編集しない。

## 地図

| 場所 | 中身 |
|---|---|
| `web/src/pages/` | 画面。フォルダは URL と同じ形（`projects/[id]/` の下に一覧・年表・検索・取り込みなど）。道順は `web/src/routes/` |
| `worker/src/api/` | 公開 REST API の処理（`projects/[id]/…/route.ts`）。どの URL に載せるかは `worker/src/routes/` |
| `worker/src/auth/` | GakuNin RDM でのログインとセッションの Cookie |
| `src/lib/store/` | Postgres への読み書き（`resources.ts`、権限は `access.ts`） |
| `src/lib/rdf/` | 名前空間（`terms.ts`）、Turtle の読み書き |
| `src/lib/openapi/` | OpenAPI 定義（zod から生成。`/api/openapi.json`、画面は `/api-docs`） |
| `src/lib/dates/` | 歴史的な日付（和暦・年間・頃）の解析と表示 |
| `src/lib/ui/` | 用語（`glossary.ts`）、詳しい表示（`advanced-mode.tsx`）、エラー文（`errors.ts`） |
| `src/lib/rdm/` | GakuNin RDM の API クライアント |
| `src/lib/ontology/`、`ontology/` | クラス・語彙の定義（説明は `docs/ontology/README.md`） |
| `src/messages/{ja,en}/` | 画面の文言（画面のまとまりごとの JSON） |
| `src/components/` | 画面の部品（`resources/` が記録の表示・編集） |
| `prisma/` | DB の表とマイグレーション |
| `cli/` | CLI `hisrepo`（API キーで API を叩く） |
| `scripts/dev/` | テストとローカル用の道具（`check-docs.ts` もここ） |
| `scripts/demo/` | デモ用のモック RDM・架空データ |
| `scripts/manual/` | マニュアルの写真・動画・PDF を作り直すスクリプト |
| `docs/` | 文書（索引は `docs/README.md`） |

## コマンド

```zsh
npm ci
npm run db:up                                   # ローカル Postgres（docker compose）
npm run prisma:local -- migrate deploy          # 表を作る
npm run prisma:local -- migrate dev --name <名前>  # schema.prisma を変えたとき
npm run worker:dev                              # 1Password なし。API・CLI の確認用（:8787、API だけ）
npm run web:dev                                 # 画面の開発（:5173、/api は :8787 へ）
npm run -s dev:key -- zzexample                 # ローカル DB 用の書き込みキー
npm run demo:reset && npm run demo:rdm          # デモ（別々のターミナルで）
npm run demo:app                                # デモのアプリ（画面を組み立てて Worker が配る。ログインは
                                                #   /api/auth/dev-login か、npm run -s demo:cookie の値を histact_session Cookie に）
npm run -s hisrepo -- --help                    # CLI
```

長く動くサーバは前景で待たずにバックグラウンドで起動し、ポートは作業ごとにずらす（`WORKER_PORT=3107`、モックの RDM は `MOCK_RDM_PORT`。同時に複数動かすときは `-- --inspector-port 9341` も）。

確認（CI と同じ）:

```zsh
npm run typecheck
npx eslint .
npm run -s typecheck:cli
npx tsx scripts/dev/test-dates.ts
npx tsx scripts/dev/test-merge.ts
npm run test:store
npx tsx scripts/dev/test-search-normalize.ts
npm run -s docs:check -- --worktree
```

権限・添付・CLI を触ったら `scripts/dev/test-access.ts`、`test-read-access.ts`、`test-attachments.ts`、`test-cli.zsh` も（前提は各ファイルの冒頭）。ノートブック用の `public/histact.py` やアップロード・添付の認証を触ったら `test-histact-py.py` も。

## コードの決まり

- **API ファースト。** 画面の操作はすべて `/api/...` を通す。画面専用の裏口を作らない。API を足したら OpenAPI（`src/lib/openapi/paths/<module>.ts`）にも足す。手順は `docs/api/README.md` §7。
- **権限の確認を省かない。** プロジェクトのデータを返すルートは最初に
  `const read = await authorizeProjectRead(request, projectId); if (!read.ok) return read.response;`
  （`src/lib/auth-helper.ts`）。書き込みは `assertCanWrite(user, projectId)`（`src/lib/store/access.ts`）。
- **編集は版番号で守る。** 更新は版番号を受け取り、食い違えば 409。変更前の内容は履歴に残す。
- **呼び名は `src/lib/ui/glossary.ts` から取る。** 「作業の記録」「史料・成果物」「人・組織」などを画面に直接書かない（`KIND_TERMS` `CLASS_TERMS` `PREDICATE_TERMS` `UI_TERMS`）。
- **画面の文言は `src/messages/<locale>/<area>.json`。** コンポーネントに日本語・英語を直書きしない（`aria-label` も）。`ja` と `en` は同じキー。同じ名前空間を 2 つのファイルに書かない（[src/messages/README.md](src/messages/README.md)）。
- **内部名は「詳しい表示」のときだけ。** `prov:used` などの述語、IRI、トリプル数は `useAdvancedMode()` / `<Advanced>`（`src/lib/ui/advanced-mode.tsx`）の中に置く。研究者向けの画面の既定では出さない。
- **日付は `src/lib/dates` を通す。** 正規化した値（`xsd:gYear` 等）を述語に、書かれたとおりの文（「天保5年」）を `dateTextPredicate(predicate)` に持つ。自前で解析しない。
- **エラー文は読み手を責めない。** `src/lib/ui/errors.ts` を使う。HTTP の番号を文に出さない。
- **Dydra と公開 SPARQL は 2026-12-09 に廃止した。** 再導入しない。RDF の公開は Turtle の書き出し（`/api/projects/{id}/rdf/export`）だけ。
- 既定の言語は日本語（URL に接頭辞なし）、英語は `/en/`。
- 画面を変えたら、デモで開いて実際に見る（`demo:app`、ブラウザ操作は `scripts/manual/lib.cjs` のログイン方法が参考になる）。

## 変更の種類 → 更新すべき文書

`CONTRIBUTING.md` の表と `scripts/dev/check-docs.ts` の規則と同じもの。変えるときは 3 か所をそろえる。

| 変えたもの | 直すもの |
|---|---|
| API の追加・削除、メソッドの増減（`worker/src/api/**/route.ts`、載せる先は `worker/src/routes/`） | OpenAPI（`src/lib/openapi/paths/<module>.ts`、新モジュールは `index.ts` の `MODULES`）、`docs/api/README.md`。利用者が使う操作なら `cli/` と docs/api §4 |
| API の引数・応答・エラーコード | OpenAPI、docs/api の説明と例 |
| CLI のコマンド・オプション・環境変数 | `docs/api/README.md` §4 |
| DB の表（`prisma/schema.prisma`） | 新しいマイグレーション（**無いと CI が落ちる**）、`docs/design/architecture.md` §4 |
| 画面の文言 | `src/messages/ja/` と `en/` を同じキーで（**そろわないと CI が落ちる**） |
| 画面の操作・流れ・見た目 | `docs/manual/README.md`。写真 `docs/manual/img/` と動画の台本 `docs/manual/video/scripts/` の撮り直しが要るかを報告に書く |
| 呼び名（用語） | `src/lib/ui/glossary.ts`。マニュアル・動画の台本・docs/api の古い呼び名を検索して直す |
| クラス・語彙（オントロジー） | `ontology/`、`docs/ontology/README.md` |
| 設計の判断 | `docs/design/architecture.md` に決めたこと・**却下した案と理由**、末尾「変更記録」に日付の行 |
| 環境変数 | `.env.example`（**無いと CI が落ちる**。任意ならコメント行）。必須なら `docs/deploy/cloudflare.md` |
| 依存パッケージ | `package-lock.json`（**無いと CI が落ちる**）、版の固定、公開 7 日以上、必要なら `overrides` |
| CI・Dependabot | `docs/deploy/github-security.md` |
| マニュアル作成スクリプト | `docs/manual/README.md` 末尾「このマニュアルの作り直し方」 |
| 新しい文書（`docs/**`） | `docs/README.md` の索引 |
| 使いやすさの指摘（U-xx）を直した | `docs/usability/` の該当項目 |
| 残課題が済んだ・増えた | `TODO.md` |

- マニュアルの PDF と動画はリポジトリに入れない（重いため）。作るときは `scripts/manual/`。
- 文書の書き方: 利用者向け（マニュアル）は専門用語を避け、画面の名前と手順を 1 つずつ。開発者向け（docs/api、設計書）は根拠と実測値を書く。

## 文書チェック

```zsh
npm run -s docs:check                  # origin/main との差分（コミット済み）
npm run -s docs:check -- --worktree    # 未コミットの変更も含める（新規ファイルは git add 後）
npm run -s docs:check -- --base HEAD~1
```

エラーは直す。注意は、文書を直すか、不要な理由を報告に書く。
本当に不要な規則はコミットメッセージに `docs-check: skip <規則ID>` と書く。

## 作業の終わりに報告すること

- 変えたこと（画面で何がどうなるか）
- 直した文書と、直さなかった文書とその理由
- 流した確認と結果（`docs:check` を含む）
- 写真・動画の撮り直しが要るか
