# GitHub のセキュリティ自動化

このリポジトリに置いた自動化のファイルと、所有者が一度だけ行う設定をまとめます。

## 置いたファイル

- `.github/dependabot.yml`
  npm と GitHub Actions の更新 PR を毎週作ります。
  minor / patch は 1 つの PR にまとめます。
  公開されたばかりの版は数日待ってから取り込みます（`cooldown`）。
  乗っ取られた版は数時間〜数日で取り下げられることが多いためです。
  セキュリティ修正は待たずにすぐ PR になります。
- `.github/workflows/ci.yml`
  main 向けの PR ごとに動く検査です。
  最初に文書チェック（`npm run docs:check`）を main との差分に対して流します。コードを変えたのに対応する文書が変わっていないものを一覧にし、エラー（マイグレーションが無い、`.env.example` に無い環境変数など）があるときだけ落ちます。規則は `CONTRIBUTING.md` の対応表です。差分を取るため、チェックアウトは履歴をすべて取得します（`fetch-depth: 0`）。
  オントロジーの点検（`npm run ontology:check`）も流します。`ontology/` の TTL から作る `src/lib/ontology/generated.ts` が古いまま、あるいはクラス・日本語名に抜けがあると落ちます（手順は `docs/ontology/README.md`）。
  `npm ci --ignore-scripts`（インストール時のスクリプトを実行しない）、`npm audit`、型検査、ESLint、DB を使わない単体テストを行います。
  続いて使い捨ての Postgres を立て、マイグレーションを空の DB に当て、`test:store` と検索正規化のテストを流します。
  画面の組み立て・Worker の型検査と容量の確認は、別の workflow（`.github/workflows/cloudflare.yml`）で行います。
- `.github/workflows/audit.yml`
  毎週月曜 00:00 UTC に `npm audit --audit-level=high` を流します。
  PR が来ない週でも、新しく公表された脆弱性に気づけます。
- `.github/workflows/dependabot-auto-merge.yml`
  Dependabot の PR のうち、セキュリティ勧告（GHSA）に紐づくものだけを自動マージします。
  普通の版上げは人が見てからマージします。
- `.github/pull_request_template.md`
  PR を作ると本文に入るひな形です。確認したテストと、直した文書のチェック欄があります。

すべての `uses:` は、タグではなくコミットの SHA で固定しています。
タグは後から付け替えられるためです。
更新は Dependabot が SHA と `# vX` のコメントを一緒に書き換えます。

## 所有者が一度だけ行うこと

### 1. リポジトリ設定（ターミナル）

Dependabot のセキュリティ更新を有効にします。

```
gh api -X PUT repos/nakamura196/histact/automated-security-fixes
```

自動マージと、マージ後のブランチ削除を有効にします。

```
gh api -X PATCH repos/nakamura196/histact -F allow_auto_merge=true -F delete_branch_on_merge=true
```

### 2. Secret scanning と Push protection（画面）

Settings → Advanced Security（旧 Code security）で次を ON にします。

- Dependabot alerts
- Secret scanning
- Push protection（シークレットを含む push をその場で止めます）

private リポジトリでは、プランによっては Secret scanning が選べません。
その場合は gitleaks などを手元で使います。

### 3. main のブランチ保護（画面）

Settings → Branches（または Rules → Rulesets）で main に規則を作ります。

- Require a pull request before merging
- Require status checks to pass → `check`（CI のジョブ名）を指定

CI が一度も走っていないと、候補に `check` が出ません。
この PR の CI が走ったあとに設定します。
自動マージ（`gh pr merge --auto`）は、この必須チェックが通るのを待ってからマージします。

### 4. 自動マージ用のトークン（任意）

どの PR がセキュリティ修正かを調べるには、Dependabot alerts を読める権限が要ります。
Actions が標準で持つトークンでは読めません。
設定しない場合、自動マージは何もしません（安全側に倒れます）。

使う場合は次の手順です。

1. fine-grained PAT を作る。対象はこのリポジトリだけ。権限は「Dependabot alerts: Read-only」だけ。有効期限を付ける
2. 1Password に保存する
3. **Dependabot 用の** secret として登録する（Actions 用ではありません。Dependabot が起こしたワークフローには Actions 用の secret が渡りません）

```
op read "op://Personal/<item-name>/token" | gh secret set DEPENDABOT_ALERTS_TOKEN --app dependabot --repo nakamura196/histact
```

ブランチ保護でレビュー承認を必須にした場合は、Settings → Actions → General の「Allow GitHub Actions to create and approve pull requests」も ON にします。
