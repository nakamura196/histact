# HistAct の開発に参加する

コードを変えるときは、**同じ変更の中で文書も直す**。
どの変更でどの文書を直すかは、下の「[変更の種類 → 更新すべき文書](#変更の種類--更新すべき文書)」の表に従う。
AI エージェントに作業を頼む場合も同じで、エージェントはリポジトリ直下の [AGENTS.md](AGENTS.md) を読む。

- 本番: https://histact.ldas.jp
- 文書の一覧: [docs/README.md](docs/README.md)
- 設計の判断と理由: [docs/design/architecture.md](docs/design/architecture.md)

### Issue を受けて作業する人へ

- **作業はプルリクエストを出すところまで。** 取り込み（マージ）と本番への反映は中村が行う。**main に入った変更は、そのまま本番（https://histact.ldas.jp ）に出る**
- 進め方の全体（「そのまま作る」依頼と「先に方針の確認をもらう」依頼の違い）は [開発の進め方](https://github.com/nakamura196/maintenance/blob/main/%E9%96%8B%E7%99%BA%E3%81%AE%E9%80%B2%E3%82%81%E6%96%B9%EF%BC%88%E5%A6%BB%E5%90%91%E3%81%91%EF%BC%89.md) を先に読む
- 手元では `npm run worker:dev` かデモ（下の表）で動かす。鍵は要らない
- 共同研究のリポジトリなので、Issue やプルリクエストには作業の話だけを書く

## 1. 手元で動かす

前提: Node.js 22 以上、Docker。1Password の `op` CLI は任意（本物の GakuNin RDM でログインするときだけ要る）。

```zsh
npm ci
npm run db:up
npm run prisma:local -- migrate deploy
npm run prisma:local -- generate
```

起動の仕方は目的で選ぶ。

| 目的 | コマンド | ログイン |
|---|---|---|
| API・CLI を試す | `npm run worker:dev`（書き込み用のキーは `npm run -s dev:key -- <プロジェクトID>`） | なし（API キー） |
| 画面を作る | `npm run worker:dev` と `npm run web:dev`（http://localhost:5173 、変更がすぐ反映される） | `/api/auth/dev-login` を開く（モックの RDM が要る） |
| 画面を確かめる（デモ） | `npm run demo:reset` → `npm run demo:rdm` → `npm run demo:app`（http://localhost:8787 ） | 架空の利用者「史料 花子」。`/api/auth/dev-login`、または `npm run -s demo:cookie` の値を Cookie `histact_session` に |

- デモはモックの GakuNin RDM（`scripts/demo/mock-rdm.ts`）と架空のデータで動く。画面の写真や動画もこれで撮る。
- 本物の GakuNin RDM でのログインは本番（https://histact.ldas.jp ）でだけ確かめる。手元から本物の RDM に繋ぐ起動の仕方は、Next を外した 2026-12-10 から無い。
- ポートを変えるときは `WORKER_PORT=3101 MOCK_RDM_PORT=4101 npm run demo:app` のように前に付ける。デモの組み合わせ方は `scripts/manual/prepare-demo.zsh` の冒頭を見る。

## 2. ブランチと worktree

- `main` に直接コミットしない。1 つの作業を 1 ブランチにする（`feat/…`、`fix/…`、`docs/…`、`chore/…`）。
- 並行して作業するとき（人と AI、AI 同士）は git worktree で分ける。置き場所は本体の隣の `histact.worktrees/<topic>`。

  ```zsh
  git worktree add ../histact.worktrees/<topic> -b feat/<topic>
  ```

- worktree ごとに `npm ci` が要る（`node_modules` は共有されない）。DB は 1 つを共用し、テスト用のプロジェクト ID は `zz` で始める。
- `prisma/schema.prisma`、`src/lib/store/`、`src/lib/rdf/`、`src/lib/openapi/index.ts` は取り合いになりやすい。並行作業では同時に触らない。
- マージしたら `git worktree remove` とブランチの削除を行う。

## 3. コミット

- **秘密情報を入れない。** API キー・トークン・パスワード・接続文字列は 1Password に置き、`.env.*` には `op://` の参照だけを書く（`.env.example` を見る）。
- `git add -A` / `git add .` を使わず、`git add <パス>` でファイルを指定する。コミット前に `git diff --cached` を読む。
- メッセージは `種類(範囲): 内容` の形（例: `feat(search): …`、`fix(forms): …`、`docs(manual): …`）。英語でも日本語でもよい。
- 文書の更新が本当に不要な規則は、メッセージに `docs-check: skip <規則ID>` と書く（下の「文書チェック」）。

## 4. 確かめること

プルリクエストの前に、少なくとも次を通す。CI（`.github/workflows/ci.yml`）も同じものを流す。

```zsh
npm run typecheck
npx eslint .
npm run -s typecheck:cli
npx tsx scripts/dev/test-dates.ts
npx tsx scripts/dev/test-merge.ts
npm run test:store
npx tsx scripts/dev/test-search-normalize.ts
npm run -s docs:check
```

触った場所に応じて足すもの（前提と実行方法は各スクリプトの冒頭に書いてある）:

- 権限: `scripts/dev/test-access.ts`、`scripts/dev/test-read-access.ts`
- ファイル添付・プレビュー: `scripts/dev/test-attachments.ts`、`scripts/dev/test-file-content.ts`（デモのアプリとモック RDM を起動して）
- CLI: `scripts/dev/test-cli.zsh`（起動中のサーバに対して）
- Excel 取り込みの日付: `scripts/dev/test-convert-dates.ts`

テストは**ローカルの DB とモックの RDM だけ**に向ける。Supabase・Dydra・本物の GakuNin RDM に書き込むテストを書かない。

## 5. 依存パッケージ

- 追加は本当に要るときだけ。追加するなら版を固定する（`npm install --save-exact <名前>@<版>`）。
- **公開から 7 日以上たった版だけ**を入れる（乗っ取られた版は数日で取り下げられることが多い）。`npm view <名前> time` で確かめるか、`--min-release-age=7` を付ける。
- 孫依存の脆弱性は `package.json` の `overrides` で固定する。`npm audit --audit-level=high` が 0 件であること。
- `package-lock.json` を必ず一緒にコミットする。CI は `npm ci --ignore-scripts` で入れるので、インストール時のスクリプトに頼る依存は避ける。

## 変更の種類 → 更新すべき文書

この表は `AGENTS.md` と `scripts/dev/check-docs.ts`（`npm run docs:check`）と対応している。変えるときは 3 か所をそろえる。
「規則」列はチェックの規則 ID。**太字**はエラー（CI が落ちる）、それ以外は注意か確認。

| 変えたもの | 直すもの | 規則 |
|---|---|---|
| API の追加・削除、メソッドの増減（`worker/src/api/**/route.ts`） | OpenAPI（`src/lib/openapi/paths/<module>.ts`、新しいモジュールは `index.ts` の `MODULES`）、[docs/api/README.md](docs/api/README.md)。利用者が使う操作なら CLI（`cli/`）と docs/api §4 | api-openapi, api-docs, api-cli |
| API の引数・応答・エラーコード | OpenAPI、docs/api の説明と例 | api-openapi, openapi-docs |
| CLI のコマンド・オプション・環境変数 | docs/api/README.md §4 | cli-docs, env-cli |
| DB の表（`prisma/schema.prisma`） | 新しいマイグレーション（`prisma/migrations/`）、設計書 §4「データの持ち方」 | **prisma-migration**, prisma-design |
| 画面の文言 | `src/messages/ja/<area>.json` と `en/` を同じキーで（[src/messages/README.md](src/messages/README.md)） | **messages-parity** |
| 画面の操作・流れ・見た目 | [docs/manual/README.md](docs/manual/README.md)。写真（`docs/manual/img/`）と動画の台本（`docs/manual/video/scripts/`）の撮り直しが要るか確認し、要るなら `scripts/manual/` で作り直す | ui-manual |
| 呼び名（用語） | `src/lib/ui/glossary.ts`。マニュアル・動画の台本・docs/api に古い呼び名が残っていないか検索 | glossary |
| クラス・語彙（オントロジー） | `ontology/`、[docs/ontology/README.md](docs/ontology/README.md) | ontology-docs |
| 設計の判断 | [docs/design/architecture.md](docs/design/architecture.md) に「決めたこと」「却下した案と理由」を書き、末尾の「変更記録」に日付の行を足す | design-log |
| 環境変数 | [.env.example](.env.example)（任意の変数はコメント行で）。必須なら [docs/deploy/cloudflare.md](docs/deploy/cloudflare.md) | **env-example**, env-deploy |
| 依存パッケージ | `package-lock.json`、版の固定、公開 7 日以上、必要なら `overrides`（上の §5） | **deps-lock**, deps-pin, deps-age |
| CI・Dependabot | [docs/deploy/github-security.md](docs/deploy/github-security.md) | github-docs |
| マニュアル作成スクリプト（`scripts/manual/`） | マニュアル末尾「このマニュアルの作り直し方」 | manual-scripts |
| 新しい文書（`docs/**`） | [docs/README.md](docs/README.md) の索引 | docs-index |
| 使いやすさの指摘（U-xx）を直した | `docs/usability/` の該当項目に対応を追記 | — |
| 残課題が済んだ・増えた | [TODO.md](TODO.md) | — |
| 文書チェックの規則 | この表と AGENTS.md の表 | rules-table |


## 文書チェック（`npm run docs:check`）

`origin/main` との差分を見て、上の表で直すべき文書が変わっていないものを一覧にする。

```zsh
npm run -s docs:check
npm run -s docs:check -- --base HEAD~1
npm run -s docs:check -- --worktree
```

- `--worktree` はまだコミットしていない変更も含める（新しく作ってまだ `git add` していないファイルは見えない）。
- 判定は「エラー」「注意」「確認」。エラーのときだけ終了コードが 1 になり、CI が落ちる。
- ファイル名と差分の行から推定しているだけなので、注意が出ても文書の更新が不要なことはある。その場合はコミットメッセージに `docs-check: skip <規則ID>` と書く。

## プルリクエスト

テンプレート（`.github/pull_request_template.md`）のチェック欄を埋める。
画面を変えたときは、デモで撮った変更前後の写真を貼る。
