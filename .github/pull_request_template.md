## 何を変えたか

<!-- 画面や API で何がどうなるかを先に。コードの話はその後。 -->

## 確認したこと

- [ ] `npm run typecheck` / `npx eslint .` / `npm run -s typecheck:cli`
- [ ] 単体テスト（`scripts/dev/test-*.ts`）と `npm run test:store`
- [ ] 画面を変えた場合: デモ（`npm run demo:app`）で開いて確認した（変更前後の写真を下に貼る）
- [ ] テストはローカル DB とモック RDM だけに向けた（Supabase・Dydra・本物の RDM に書き込んでいない）
- [ ] 秘密情報を含めていない（`git add <パス>` で追加し、`git diff --cached` を読んだ）

## 文書（該当するものだけ。対応表は CONTRIBUTING.md）

`npm run -s docs:check` の結果: <!-- 例: エラー 0 / 注意 1（ui-manual: 文言の言い換えだけで操作は同じ） -->

- [ ] API を足した・変えた → OpenAPI（`src/lib/openapi/paths/`）、`docs/api/README.md`、利用者向けなら CLI と §4
- [ ] CLI を変えた → `docs/api/README.md` §4
- [ ] DB の表を変えた → マイグレーション、`docs/design/architecture.md` §4
- [ ] 画面の文言を変えた → `src/messages/ja` と `en` を同じキーで
- [ ] 画面の操作・流れ・見た目を変えた → `docs/manual/README.md`（写真・動画の撮り直し: 要 / 不要）
- [ ] 呼び名を変えた → `src/lib/ui/glossary.ts`、マニュアル・動画の台本・docs/api の古い呼び名
- [ ] クラス・語彙を変えた → `ontology/`、`docs/ontology/README.md`
- [ ] 設計を判断した → `docs/design/architecture.md`（却下した案と理由、変更記録）
- [ ] 環境変数を足した → `.env.example`、必須なら `docs/deploy/cloudflare.md`
- [ ] 依存を足した・上げた → `package-lock.json`、版の固定、公開 7 日以上、`npm audit` 0 件
- [ ] CI・Dependabot を変えた → `docs/deploy/github-security.md`
- [ ] 文書を足した → `docs/README.md` の索引
- [ ] 使いやすさの指摘（U-xx）を直した → `docs/usability/`
- [ ] 残課題が済んだ・増えた → `TODO.md`

## 直さなかった文書と理由

<!-- 注意が出たが直さなかったもの。無ければ「なし」。 -->
