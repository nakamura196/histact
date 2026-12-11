@AGENTS.md

## 最初に: あなたは誰の Claude か

`gh api user --jq .login` で、いま GitHub にログインしている人を確かめる。

- **`nakamura196` 以外なら、[`CONTRIBUTING.md`](CONTRIBUTING.md) の冒頭「Issue を受けて作業する人へ」に従う。** 作業はプルリクエストを出すところまで。マージ・本番への反映・本物の GakuNin RDM での試験はしない
- 分からないときは、できることが少ない側に倒す

## Claude Code 向けの補足

- `docs/**` の PDF と `docs/manual/video/**` の動画は読み込まない（重い）。動画の中身は `docs/manual/video/README.md` と台本 `docs/manual/video/scripts/*.json` で分かる。
- 作業ブランチの worktree の外（本体や他の `histact.worktrees/*`）を編集しない。
