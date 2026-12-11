# 残っている課題

公開した時点（2026-12）で分かっている課題です。運用の細かな記録はここに書きません。

## 運用

- [ ] 定期実行（keepalive）の登録。`wrangler.jsonc` の `triggers.crons` は空です。Supabase の無料プランは、しばらく使われないと DB を休止します。Cloudflare の Cron を使うか、外から `/api/cron/keepalive` を定期的に呼んでください
- [ ] 大きなプロジェクト（記録が数千件）での CPU 時間の計測。年表（timeline）は全件を読んで並べるので、Cloudflare の無料プランの上限（1 回 10 ms）を超えるおそれがあります
- [ ] 全プロジェクト検索（`/api/search`）は GakuNin RDM にプロジェクトの一覧を問い合わせるため、CPU が 50 ms ほどかかります。プロジェクトの一覧も DB の控えから先に返す形にできます

## 語彙（HisRePO）

- [ ] HisRePO への提案（[ontology/proposals/README.md](ontology/proposals/README.md)）の扱い
- [ ] アプリが使っているのに HisRePO.ttl に無い語の扱い（[docs/ontology/README.md](docs/ontology/README.md)）
- [ ] `schema:` の `http` / `https` のそろえ方
- [ ] 記録の IRI のドメイン。今は `https://api.rdm.nii.ac.jp/v2/nodes/<id>/…` を借りています
- [ ] HistAct 独自の語の名前空間（`histact:`）が、開発中のリポジトリの URL（`https://github.com/nakamura196/hisrepo_next/…`）のままです。保存済みのデータに入っているので、変えるときはデータの書き換えも要ります

## 機能

- [ ] 本物の GakuNin RDM での確認: 添付画像のプレビュー、更新トークン（`GAKUNIN_OAUTH_ACCESS_TYPE=offline`）を受け付けるか
- [ ] 辞書による「よみ」の候補表示（人が確認して採用する形）
- [ ] Excel 取り込みのプレビューに、日付をどう読んだかを表示する
- [ ] 同じクラスを対象にする入力項目の設定が複数あるときの選び方（今は最後に更新したもの）
- [ ] 実際の研究者に使ってもらう試験（使いやすさの評価は、想定利用者を置いた机上評価まで。[docs/usability/](docs/usability/)）
