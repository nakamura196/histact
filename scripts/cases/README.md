# Journal of Digital History (JDH) Case Studies

1論文 = 1プロジェクトとして構造化した JDH 論文のケーススタディ一式です。
複数プロジェクト横断検索・比較機能で、共通のソフトウェア（pandas、Matplotlib 等）やデータ・文献のつながりを検証できます。

## 収録ケース（4論文）

| スラッグ | 既定のローカル PJ ID | 論文 |
|---|---|---|
| `jdh-inscriptions-as-data` | `zzjdh001` | Heřmánková, Kaše & Sobotková (2021), *Inscriptions as data: digital epigraphy in macro-historical perspective* |
| `jdh-jinpingmei` | `zzjdhjpm` | Vierthaler (2024), *Machine-aided detection of sources in Jinpingmei* |
| `jdh-shell-companies-luxembourg` | `zzjdhlux` | Majerus, Wieneke & Vasques Filho, *Local and global geographies. Shell companies in Luxembourg (1929-2016)* |
| `jdh-senate` | `zzjdhsenate` | Adinolfi, *Senatorial Worlds Between Absolutism and Democracy* |

## 使い方

```zsh
# 全4ケースの整合性検証（DB不要）
npx tsx scripts/cases/import-jdh.ts --all --check

# 1ケースを Turtle 出力して CLI で取り込む場合
npx tsx scripts/cases/import-jdh.ts --case jdh-inscriptions-as-data --emit-ttl case.ttl --project <PROJECT_ID>
npm run -s hisrepo -- rdf import <PROJECT_ID> case.ttl

# ローカル Postgres（127.0.0.1:54329）へ全4ケースを一括投入（デモ・検証用）
env DATABASE_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo \
    DIRECT_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo \
    npx tsx scripts/cases/import-jdh.ts --all
```
