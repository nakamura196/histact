# Cloudflare への配備（Vite SPA + Hono Worker）

最終更新: 2026-12-09

HistAct を Cloudflare Workers に載せる手順です。設計の理由は [react-hono-migration.md](../design/react-hono-migration.md) にあります。
画面（`web/`）は Workers Assets が配り、`/api/*` だけを Worker（`worker/`、Hono）が処理します。
この文書の手順のうち、Cloudflare 上にものを作る操作（Hyperdrive、シークレット、配備）は所有者が行います。CI は配備しません。

## 1. 事前に決まっていること

- データベースは Supabase の Postgres。Worker との間に Hyperdrive（接続の使い回しと近くへの中継）を置く。
- Dydra への反映と公開 SPARQL は 2026-12-09 に廃止した。`DYDRA_*` のシークレットは要らない。
- 設定ファイルは `wrangler.jsonc`。名前は `histact`。

## 2. シークレットと変数

Worker が読む値は `worker/src/env.ts` にあります。`npx wrangler secret put <名前>` で入れます（値は 1Password から `op read` で渡し、画面やファイルに出さない）。

| 名前 | 種類 | 内容 |
|---|---|---|
| `SESSION_SECRET` | secret | ログインの Cookie を暗号化する鍵。`openssl rand -base64 32` で作る |
| `GAKUNIN_CLIENT_ID` | secret | GakuNin RDM の OAuth アプリの ID |
| `GAKUNIN_CLIENT_SECRET` | secret | 同じ秘密鍵 |
| `DATABASE_URL` | secret | Supabase の接続文字列。Hyperdrive を使うときは未設定でもよい（あれば Hyperdrive が優先される） |
| `APP_URL` | var / secret | 公開する URL（例 `https://histact.ldas.jp`） |
| `CRON_SECRET` | secret | 定期実行の呼び出しを守る値（任意） |
| `GAKUNIN_OAUTH_ACCESS_TYPE` | var | `offline` にすると更新トークンを求める。確認が取れるまで設定しない |
| `OSF_SCOPE` | var | 既定は `wrangler.jsonc` の `osf.full_read osf.full_write` |

入れてはいけないもの: `DEV_LOGIN`、`RDM_API_BASE`、`RDM_AUTHORIZE_URL`、`RDM_TOKEN_URL`（本物の RDM ではなく手元の模擬 RDM を指すための値。本番に入れると誤動作する）。

```
op read "op://Personal/<item>/SESSION_SECRET" | npx wrangler secret put SESSION_SECRET
op read "op://Personal/<item>/GAKUNIN_CLIENT_ID" | npx wrangler secret put GAKUNIN_CLIENT_ID
op read "op://Personal/<item>/GAKUNIN_CLIENT_SECRET" | npx wrangler secret put GAKUNIN_CLIENT_SECRET
```

`APP_URL` は秘密ではないので、`wrangler.jsonc` の `vars` に書いても構いません。

## 3. Hyperdrive（データベースへの接続）

Worker は `env.HYPERDRIVE.connectionString` があればそれを使い、無ければ `DATABASE_URL` を使います（`worker/src/env.ts` の `databaseUrl()`）。
そのため、Hyperdrive を作るまでは `DATABASE_URL` のシークレットだけで動きます。

作るとき（所有者の操作）:

```
npx wrangler hyperdrive create histact-db --connection-string="$(op read 'op://Personal/<item>/DATABASE_URL')"
```

表示された id を `wrangler.jsonc` の `hyperdrive` の行（コメントアウトされている）に書いて、コメントを外します。

注意:

- Hyperdrive は自分で接続を使い回すので、Supabase の接続は Transaction pooler（6543）ではなく、直接の接続（5432）かセッション用の pooler を選ぶ。どれが Hyperdrive と相性がよいかは、作ったあとに実測して決める（未確認）。
- スキーマの変更（`prisma migrate`）は Worker からは行わない。手元から `DIRECT_URL` で行う。
- 手元の `wrangler dev` では Hyperdrive を使わず、`DATABASE_URL` の変数で動かす。

## 4. GakuNin RDM の OAuth

戻り先（コールバック）の URL は `${APP_URL}/api/auth/callback/gakunin`（以前の Next 版と同じ。RDM 側の登録はそのまま使える）。
独自ドメインに切り替えるときだけ、RDM の OAuth アプリに新しい戻り先を追加します。

## 5. 配備

```
npm ci
npx prisma generate
npm run web:build
npx wrangler deploy --dry-run --outdir .wrangler/dry-run   # 先に大きさを見る
npx wrangler deploy
```

- 圧縮後の大きさ（`gzip:` の値）は、無料プランの上限 3 MiB に対し 2.5 MiB 以内にする。CI（`.github/workflows/cloudflare.yml`）が超えると失敗にする。直近の実測は約 0.9 MiB。
- 画面のファイルは Worker を通らないので、ページを開くだけでは Worker の実行回数を使わない。

## 6. 定期実行

Cron Trigger は `wrangler.jsonc` の `triggers.crons` に書く。今あるのは 1 つだけで、毎日 03:17 UTC に Supabase へ 1 回問い合わせて、無料プランの休止を防ぐ（`worker/src/cron.ts` の `keepalive`）。
Vercel Cron は使わない（Next を外した 2026-12-10 に `vercel.json` も消した）。
Cron を増やすときは、`wrangler.jsonc` と `worker/src/cron.ts` の時刻の文字列を同じにする。

## 7. 監視（CPU 時間の見かた）

`observability` を有効にしてある。無料プランの CPU は 1 回 10 ms なので、重い処理が超えていないかを見る。

- Cloudflare のダッシュボード → Workers & Pages → `histact` → Observability（ログ）と Metrics（CPU time の分位点、エラー率）
- 個々の呼び出しの `cpuTime` はログ（Workers Logs）の各行にある。`wrangler tail histact --format json` でも流せる
- エラー 1102 は CPU 超過。見つかったら、その経路が全件を走査していないかを確認し、設計書の §7 の方針で分割する

## 8. 手元での開発

模擬の RDM と Docker の Postgres を使い、本物には何も書き込みません。

```
npm run db:up
MOCK_RDM_PORT=4010 npm run demo:rdm            # 別の端末、または background
zsh scripts/dev/worker-dev.zsh                  # Worker（:8787）
npm run web:dev                                 # SPA（:5173、/api は :8787 へ）
open http://localhost:5173/api/auth/dev-login   # デモ利用者でログイン
```

ポートは `WORKER_PORT` / `WEB_PORT` / `MOCK_RDM_PORT` で変えられる。型の確認は `npm run web:typecheck` と `npm run worker:typecheck`。
