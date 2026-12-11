#!/usr/bin/env zsh
# ユースケース C（デジタル・ヒストリー）: 架空の碑文データ → スクリプト → ネットワーク図 → 解釈 → 叙述 を CLI で登録する。
#
# 前提（すべてローカル。実在の RDM・Supabase・Dydra には書き込まない）:
#   DEMO_PROJECT_ID=zzdh DEMO_DATA=none DEMO_PROJECT_TITLE='ローマ期碑文の人的ネットワーク（架空・デモ）' npm run -s demo:reset
#   DEMO_PROJECT_ID=zzdh MOCK_RDM_PORT=4311 MOCK_RDM_EMPTY=1 DEMO_PROJECT_TITLE='ローマ期碑文の人的ネットワーク（架空・デモ）' npm run demo:rdm
#   WORKER_PORT=4301 MOCK_RDM_PORT=4311 npm run demo:app
#   HISREPO_API_KEY に書き込めるキー:  DEV_USER_ID=demouser npm run -s dev:key -- zzdh
# 使い方:
#   HISREPO_URL=http://localhost:4301 zsh scripts/demo/seed/seed-usecase-c.zsh [projectId]
# 何をするか:
#   1. 入力項目: 碑文（profile JSON）→ 標準の入力項目（データセット・スクリプト・ソフトウェア・図を含む）
#   2. 人・ソフトウェア・AI モデル → 碑文集成と代表的な碑文 → 問い
#   3. 生成 AI による人名・関係の下書き（作業）→ 人による照合（作業）→ データセット v1.2
#   4. スクリプトでネットワーク図を作る（作業: 使ったデータ・スクリプト、ソフトウェア、条件・パラメータ、できた図）
#   5. 図の解釈 → 歴史的知見 2 件 → まとめ上げ → 歴史叙述「解放奴隷を介した人的紐帯が、二つの共同体を結んでいた」
#   6. ファイルを模擬 RDM に上げて添付（PNG・CSV・スクリプト・プロンプト。アップロードと登録はブラウザのセッションが要るので
#      demo:cookie の Cookie で API を呼び、記録への添付は CLI の attach）
#   7. つながり API で図の周り、RDF 書き出しで PROV の鎖を確かめる
#   データはすべて架空（実在の碑文・人物・リポジトリではない）。
#   SEED_UNTIL=script: 5 のスクリプトまでで止める（図から先は利用例 C の動画の中で画面から入れる。
#     データ・スクリプト・プロンプトのファイルは添付しておく）。プロジェクトは撮影用の demo1 も可
set -euo pipefail

P=${1:-zzdh}
export HISREPO_URL=${HISREPO_URL:-http://localhost:4301}
: "${HISREPO_API_KEY:?HISREPO_API_KEY を設定してください（DEV_USER_ID=demouser npm run -s dev:key -- $P）}"
case "$HISREPO_URL" in
  http://localhost:*|http://127.0.0.1:*) ;;
  *) print -u2 "ローカル以外への登録は拒否します: $HISREPO_URL"; exit 2 ;;
esac
[[ $P == zz* || $P == demo1 ]] || { print -u2 "テスト用のプロジェクト ID は zz で始めてください（撮影用の demo1 も可）: $P"; exit 2 }

ROOT=${0:A:h}
REPO=${ROOT:h:h:h}
ASSETS=$ROOT/usecase-c
LOG=${SEED_LOG:-$(mktemp -t histact-seed-c)}
: > "$LOG"

hr() {
  print -r -- "\$ hisrepo ${(q-)@}" >> "$LOG"
  (cd "$REPO" && npx tsx cli/hisrepo.ts "$@")
}
mk() {
  local kind=$1 type=$2; shift 2
  hr resources create "$P" --kind "$kind" --type "$type" "$@" --json | jq -r '.resource.uri'
}
idof() { print -r -- "${1:t}"; }
lit() { print -r -- "\"$1\""; }

COOKIE="histact_session=$(cd "$REPO" && npm run -s demo:cookie)"
# upload <file> → registered MediaObject id (session: RDM upload + register)
upload() {
  local file=$1 raw
  local res code
  res=$(curl -sS -X POST "$HISREPO_URL/api/projects/$P/storage/osfstorage/upload" -H "Cookie: $COOKIE" -F "file=@$file" -w '\n%{http_code}')
  code=${res##*$'\n'}
  if [[ $code != 200 ]]; then
    print -u2 "アップロードできません（${file:t}、HTTP $code）。模擬 RDM に同じ名前のファイルが残っているときは、模擬 RDM を起動し直してください"
    exit 1
  fi
  raw=$(print -r -- "${res%$'\n'*}" | jq -r '.data.id')
  curl -sS -f -X POST "$HISREPO_URL/api/projects/$P/attachments" -H "Cookie: $COOKIE" -H 'Content-Type: application/json' -d "$(jq -n --arg id "$raw" '{fileId:$id}')" | jq -r '.resource.id'
}

print "== 0. 認証の確認"
hr me > /dev/null

print "== 1. 入力項目（碑文の設定 → 標準の入力項目）"
hr profiles create "$P" --from-json "$ASSETS/profile-inscription.json" --json | jq -r '"  \(.profile.label // .label)"'
hr profiles install-standard "$P" --json | jq -r '"  標準: \(.created | length) 件を入れた（\([.created[].label] | join("、"))）"'

print "== 2. 人・ソフトウェア・AI モデル"
AOI=$(mk agent prov:Person --set rdfs:label="$(lit '碑文 葵（架空）')" --set schema:alternateName="$(lit 'ひぶみ あおい')" --set schema:affiliation="$(lit '架空大学 文学研究科（ポスドク）')")
NX=$(mk agent prov:SoftwareAgent --set rdfs:label="$(lit 'NetworkX')" --set schema:softwareVersion="$(lit '3.3')" \
  --set schema:description="$(lit 'Python のネットワーク分析ライブラリ。手元の計算機で実行')" --set schema:url="$(lit 'https://networkx.org/')")
LLM=$(mk agent prov:SoftwareAgent --set rdfs:label="$(lit '架空の生成 AI「FictLM」')" --set schema:softwareVersion="$(lit 'fictlm-2026-06-01')" \
  --set schema:description="$(lit '架空の大規模言語モデル。手元の計算機で実行し、碑文のテキストは外部に送っていない')")
print "  3 件"

print "== 3. 史料（碑文集成と代表的な碑文）と問い"
CORPUS=$(mk entity hisrepo:SecondarySource --set rdfs:label="$(lit '架空碑文集成 CIF 第1巻（Corpus Inscriptionum Fictarum）')" \
  --set schema:description="$(lit 'Aquae Fictae と Vicus Imaginarius の碑文 40 件を収める架空の碑文集成')")
INS1=$(mk entity hisrepo:PrimarySource --set rdfs:label="$(lit 'Imaginia Tyche と M. Fictius Hermes の墓碑')" --set schema:identifier="$(lit 'CIF I 35（VI-016）')" \
  --set schema:dateCreated="$(lit '2世紀')" --set dcterms:isPartOf="<$CORPUS>" \
  --set schema:description="$(lit 'D(is) M(anibus) Imaginiae Tyches M. Fictius Hermes coniugi b(ene) m(erenti)（架空）— 解放奴隷どうしの夫婦を示す')")
INS2=$(mk entity hisrepo:PrimarySource --set rdfs:label="$(lit 'M. Fictius Eros の奉献碑（Vicus Imaginarius）')" --set schema:identifier="$(lit 'CIF I 39（VI-020）')" \
  --set schema:dateCreated="$(lit '2世紀')" --set dcterms:isPartOf="<$CORPUS>" \
  --set schema:description="$(lit 'A の解放奴隷が B の組合の仲間と連名で奉献（架空）')")
Q1=$(mk entity hisrepo:Question --set rdfs:label="$(lit 'Aquae Fictae と Vicus Imaginarius の人々は、どのような人的関係で結ばれていたか')")
print "  4 件"

print "== 4. 生成 AI による下書き → 人による照合 → データセット"
DRAFT=$(mk entity schema:Dataset --set rdfs:label="$(lit '人名・関係の下書き（AI 出力、43 行）')" \
  --set schema:description="$(lit '生成 AI が碑文の翻刻から取り出した人物・身分・関係の下書き。未確認')" --set prov:wasDerivedFrom="<$CORPUS>")
E1=$(mk activity hisrepo:Extracting --set rdfs:label="$(lit '生成 AI による人名・関係の下書き')" \
  --set prov:startedAtTime="$(lit '2026-06-02')" --set prov:used="<$CORPUS>" \
  --set prov:wasAssociatedWith="<$AOI>" --set prov:wasAssociatedWith="<$LLM>" --set prov:generated="<$DRAFT>" \
  --set hisrepo:appliedMethod="$(lit '生成 AI に翻刻を渡し、人物・身分・関係を JSON で出力させる')" \
  --set hisrepo:appliedAlgorithm="$(lit 'temperature=0、1 回だけ実行。推測した項目に guess を付けさせる。プロンプトの全文は添付の prompt.txt')")
hr resources update "$P" "$(idof "$DRAFT")" --set prov:wasGeneratedBy="<$E1>" > /dev/null
DATA=$(mk entity schema:Dataset --set rdfs:label="$(lit '架空の碑文データセット inscriptions.csv')" --set schema:version="$(lit '1.2')" \
  --set schema:description="$(lit '碑文 40 件の人物 28 人と関係（夫婦・親子・保護者と解放奴隷・同じ組合など）。1 行 = 碑文 1 件の関係 1 つ。架空')" \
  --set prov:wasDerivedFrom="<$DRAFT>" --set prov:wasDerivedFrom="<$CORPUS>" --set prov:wasAttributedTo="<$AOI>")
E2=$(mk activity hisrepo:Extracting --set rdfs:label="$(lit 'AI の下書きと翻刻の照合')" \
  --set prov:startedAtTime="$(lit '2026-06-03')" --set prov:endedAtTime="$(lit '2026-06-10')" \
  --set prov:used="<$DRAFT>" --set prov:used="<$CORPUS>" --set prov:wasAssociatedWith="<$AOI>" --set prov:generated="<$DATA>" \
  --set hisrepo:appliedMethod="$(lit '全 43 行を翻刻と突き合わせ、重複 2 行と読み誤り 1 行を削除、身分の推測 5 件を修正')")
hr resources update "$P" "$(idof "$DATA")" --set prov:wasGeneratedBy="<$E2>" > /dev/null

print "== 5. スクリプトとネットワーク図"
SCRIPT=$(mk entity schema:SoftwareSourceCode --set rdfs:label="$(lit 'build_network.py')" \
  --set schema:description="$(lit 'CSV から人物ネットワークを作り、媒介中心性を計算して図にする')" \
  --set schema:codeRepository="$(lit 'https://example.org/fictional-epigraphy/network-analysis')" \
  --set schema:version="$(lit 'v0.3（commit 4f2a9c1）')" --set schema:programmingLanguage="$(lit 'Python 3.12（NetworkX 3.3、matplotlib 3.9）')" \
  --set schema:runtimePlatform="$(lit 'Google Colab')" \
  --set prov:wasAttributedTo="<$AOI>")
if [[ ${SEED_UNTIL:-} == script ]]; then
  print "== 7. ファイルの添付（模擬 RDM、図より前の分だけ）"
  hr attach "$P" "$(idof "$DATA")" --media "$(upload "$ASSETS/inscriptions.csv")" > /dev/null
  hr attach "$P" "$(idof "$SCRIPT")" --media "$(upload "$ASSETS/build_network.py")" > /dev/null
  hr attach "$P" "$(idof "$E1")" --media "$(upload "$ASSETS/prompt.txt")" > /dev/null
  print "スクリプトまでで止めました（SEED_UNTIL=script）"
  exit 0
fi
FIG=$(mk entity schema:ImageObject --set rdfs:label="$(lit '碑文に見える人的関係のネットワーク図')" \
  --set schema:description="$(lit '点 = 人物（大きさ = 媒介中心性）、線 = 碑文に記された関係。青 = Aquae Fictae、橙 = Vicus Imaginarius、黒い縁 = 解放奴隷')" \
  --set prov:wasDerivedFrom="<$DATA>")
ANALYSIS=$(mk activity hisrepo:Extracting --set rdfs:label="$(lit '碑文データからネットワーク図を作る')" \
  --set prov:startedAtTime="$(lit '2026-06-15')" \
  --set prov:used="<$DATA>" --set prov:used="<$SCRIPT>" \
  --set prov:wasAssociatedWith="<$AOI>" --set prov:wasAssociatedWith="<$NX>" \
  --set hisrepo:appliedMethod="$(lit '社会ネットワーク分析（人物を点、碑文に記された関係を線とする無向グラフ）')" \
  --set hisrepo:appliedAlgorithm="$(lit '媒介中心性（正規化）。配置は spring layout（seed=42）。同じ 2 人の関係が複数あっても線は 1 本')" \
  --set prov:generated="<$FIG>")
hr resources update "$P" "$(idof "$FIG")" --set prov:wasGeneratedBy="<$ANALYSIS>" > /dev/null

print "== 6. 図の解釈 → 知見 → まとめ上げ → 叙述"
K1=$(mk entity hisrepo:HistoricalKnowledge --set rdfs:label="$(lit '二つの共同体を結ぶ経路は、解放奴隷 M. Fictius Hermes と M. Fictius Eros を通る')" \
  --set schema:description="$(lit '媒介中心性は M. Fictius Rufus（0.441）に次いで M. Fictius Hermes（0.323）が高い。A と B を結ぶ線 6 本のうち 5 本が Hermes か Eros に接する')" \
  --set prov:wasDerivedFrom="<$FIG>")
K2=$(mk entity hisrepo:HistoricalKnowledge --set rdfs:label="$(lit 'A の有力者の解放奴隷が、B の有力者の解放奴隷と婚姻・組合で結ばれていた')" \
  --set prov:wasDerivedFrom="<$FIG>" --set prov:wasDerivedFrom="<$INS1>" --set prov:wasDerivedFrom="<$INS2>")
INTERP=$(mk activity hisrepo:Interpreting --set rdfs:label="$(lit 'ネットワーク図の解釈')" \
  --set prov:startedAtTime="$(lit '2026-06-20')" \
  --set prov:used="<$FIG>" --set prov:used="<$INS1>" --set prov:used="<$INS2>" --set prov:wasAssociatedWith="<$AOI>" \
  --set hisrepo:appliedMethod="$(lit '中心性の高い人物について、元の碑文を読み直して関係の中身を確かめる')" \
  --set prov:generated="<$K1>" --set prov:generated="<$K2>")
hr resources update "$P" "$(idof "$K1")" --set prov:wasGeneratedBy="<$INTERP>" > /dev/null
hr resources update "$P" "$(idof "$K2")" --set prov:wasGeneratedBy="<$INTERP>" > /dev/null
DESC=$(mk entity hisrepo:HistoricalDescription --set rdfs:label="$(lit '解放奴隷を介した人的紐帯が、二つの共同体を結んでいた')" \
  --set schema:description="$(lit 'Aquae Fictae の有力者の解放奴隷が、Vicus Imaginarius の解放奴隷と婚姻し、同じ組合に加わることで、二つの共同体の間に継続的な関係が生まれていた（架空の事例）')" \
  --set prov:wasDerivedFrom="<$K1>" --set prov:wasDerivedFrom="<$K2>" --set hisrepo:satisfies="<$Q1>")
COLL=$(mk activity hisrepo:Colligating --set rdfs:label="$(lit '二つの共同体の関係の考察')" \
  --set prov:startedAtTime="$(lit '2026-06-25')" --set prov:used="<$K1>" --set prov:used="<$K2>" --set prov:wasAssociatedWith="<$AOI>" \
  --set prov:generated="<$DESC>")
hr resources update "$P" "$(idof "$DESC")" --set prov:wasGeneratedBy="<$COLL>" > /dev/null
print "  作業 5 件、知見 2 件、叙述 1 件"

print "== 7. ファイルの添付（模擬 RDM）"
hr attach "$P" "$(idof "$FIG")" --media "$(upload "$ASSETS/network.png")" > /dev/null
hr attach "$P" "$(idof "$DATA")" --media "$(upload "$ASSETS/inscriptions.csv")" > /dev/null
hr attach "$P" "$(idof "$SCRIPT")" --media "$(upload "$ASSETS/build_network.py")" > /dev/null
hr attach "$P" "$(idof "$E1")" --media "$(upload "$ASSETS/prompt.txt")" > /dev/null
print "  図に添付: $(hr attachments "$P" "$(idof "$FIG")" --json | jq -r '[.data[].name] | join("、")')"

print "== 8. 確かめる"
NET=$(hr api GET "/api/projects/$P/activities/network?uri=$(jq -rn --arg u "$FIG" '$u|@uri')&depth=1")
print "  図のつながり（1 段）: $(print -r -- "$NET" | jq -r '[.nodes[] | "\(.label)（\(.typeLabel)）"] | join(" / ")')"
OUT=${SEED_EXPORT:-${TMPDIR:-/tmp}/histact-$P.ttl}
hr rdf export "$P" --format turtle -o "$OUT" > /dev/null
print "  RDF 書き出し: $OUT ($(grep -c . "$OUT") 行)"
(cd "$REPO" && npx tsx scripts/demo/seed/usecase-c/trace.ts "$OUT")
print "CLI 呼び出し回数: $(grep -c '^\$ hisrepo' "$LOG")（記録: $LOG）"
