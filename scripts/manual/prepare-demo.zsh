#!/usr/bin/env zsh
# 利用者マニュアル・操作動画の撮影用に、架空のデモプロジェクトを毎回同じ状態へ戻す。
#
# 前提:
#   - ローカル DB（npm run db:up）
#   - モック RDM とアプリが起動している
#       DEMO_PROJECT_ID=demo1 MOCK_RDM_PORT=4091 npx tsx scripts/demo/mock-rdm.ts
#       WORKER_PORT=3901 MOCK_RDM_PORT=4091 npm run demo:app
# 使い方:
#   zsh scripts/manual/prepare-demo.zsh [--no-seed | --empty]
#   --empty: 記録なし・標準の入力項目だけの状態にする（利用例の動画用。下の 1〜5 の代わり）
# 何をするか:
#   0. ポート 4091 のモック RDM を起動し直す（KEEP_MOCK_RDM=1 で飛ばす）
#   1. demo1 を demo:reset で初期状態に戻す（架空データ）
#   2. ローカル用 API キーを作り、scripts/demo/seed/seed-via-cli.zsh で研究の流れ一式を登録する
#   3. 年表の「江戸時代」を見せるため、天保期の出来事を作業として 3 件足す
#   4. 同じ種類に 2 つできた入力項目の設定を 1 つずつにする
#   5. 撮影用に作ったローカル API キーを取り消す
#   すべて架空のデータ。ローカル以外には書き込まない。
set -euo pipefail

REPO=${0:A:h:h:h}
cd "$REPO"
P=demo1
export HISREPO_URL=${HISREPO_URL:-http://localhost:3901}

# モック RDM のファイル置き場はメモリ上にあるので、起動し直して空の状態（見本ファイル 3 件）に戻す
if [[ -z ${KEEP_MOCK_RDM:-} ]]; then
  for pid in $(lsof -ti tcp:4091 -sTCP:LISTEN 2>/dev/null); do kill $pid; done
  sleep 1
  DEMO_PROJECT_ID=$P MOCK_RDM_PORT=4091 nohup npx tsx scripts/demo/mock-rdm.ts > ${TMPDIR:-/tmp}/histact-manual-mock-rdm.log 2>&1 &
  i=0; while ! curl -s -o /dev/null http://127.0.0.1:4091/v2/nodes/$P/ && [ $i -lt 30 ]; do sleep 1; i=$((i+1)); done
  print "mock RDM: restarted"
fi
LOCALDB=(env DATABASE_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo DIRECT_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo)
revoke_keys() {
  # 撮影のたびに増えるローカル用 API キーを取り消す（付録の画面に並ばないように）
  local cookie=$(npm run -s demo:cookie)
  for kid in $(curl -s -H "Cookie: histact_session=$cookie" "$HISREPO_URL/api/api-keys" | jq -r '.data[].id'); do
    curl -s -o /dev/null -X DELETE -H "Cookie: histact_session=$cookie" "$HISREPO_URL/api/api-keys/$kid"
  done
  print "api keys: revoked"
}

if [[ ${1:-} == --empty ]]; then
  # 利用例の動画用: 記録も入力項目の設定もない状態に、標準の入力項目だけを入れる
  # （プロジェクト名は DEMO_PROJECT_TITLE で変えられる。利用例 C はローマ期碑文の題にする）
  DEMO_PROJECT_ID=$P $LOCALDB npx tsx scripts/manual/reset-empty.ts
  export HISREPO_API_KEY=$(DEV_USER_ID=demouser npm run -s dev:key -- $P | tail -1)
  npx tsx cli/hisrepo.ts profiles install-standard $P > /dev/null
  print "standard form settings: installed"
  unset HISREPO_API_KEY
  revoke_keys
  exit 0
fi

DEMO_PROJECT_ID=$P npm run -s demo:reset > /dev/null
print "reset: $P"
[[ ${1:-} == --no-seed ]] && exit 0

export HISREPO_API_KEY=$(DEV_USER_ID=demouser npm run -s dev:key -- $P | tail -1)
SEED_LOG=$(mktemp -t histact-manual-seed) SEED_EXPORT=$(mktemp -t histact-manual-export) zsh scripts/demo/seed/seed-via-cli.zsh $P > /dev/null
print "seed: done"

hr() { npx tsx cli/hisrepo.ts "$@"; }
lit() { print -r -- "\"$1\""; }
hr resources create $P --kind activity --type prov:Activity --set rdfs:label="$(lit '名主による宗門人別改帳の書き上げ（天保5年）')" \
  --set prov:startedAtTime="$(lit '天保5年')" --set schema:description="$(lit '村の名主が家ごとの人数を書き上げ、代官所へ提出した。')" > /dev/null
hr resources create $P --kind activity --type prov:Activity --set rdfs:label="$(lit '代官所による年貢割付状の作成')" \
  --set prov:startedAtTime="$(lit '1833年頃')" > /dev/null
hr resources create $P --kind activity --type prov:Activity --set rdfs:label="$(lit '過去帳への死亡者の記入')" \
  --set prov:startedAtTime="$(lit '天保年間')" > /dev/null
print "edo: 3 records"
# デモ初期データとシードで同じ種類の入力項目の設定が 2 つずつできるので、1 つずつにする。
# 一次史料はデモ初期の設定（所蔵機関なし）を残す: マニュアル 2 章で「所蔵機関」を足す操作を見せるため。
#   （一次史料の項目数: デモ初期 5 = タイトル・よみ・成立年代・請求記号・説明、シード 6 = それに所蔵機関。多い方を消す）
# 史料の調査・収集はシードの設定（項目が多い方）を残す。
for id in $(hr profiles list $P --json | jq -r '.data[] | select(((.targetClass | endswith("#PrimarySource")) and .propertyCount == 6) or ((.targetClass | endswith("#Collecting")) and (.activeFor | length) == 0)) | .id'); do
  hr profiles delete $P $id > /dev/null
done
print "profiles: duplicates removed"
unset HISREPO_API_KEY
revoke_keys
