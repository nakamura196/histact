#!/usr/bin/env zsh
# Register a fictional research project entirely through the HistAct CLI (API-first check).
#
# 前提:
#   - アプリが起動している（例: npm run demo:rdm と WORKER_PORT=3200 npm run demo:app）
#   - HISREPO_URL（既定 http://localhost:3200）
#   - HISREPO_API_KEY に書き込み可能な API キー（ローカルなら DEV_USER_ID=demouser npm run -s dev:key -- clidemo1）
# 使い方:
#   zsh scripts/demo/seed/seed-via-cli.zsh [projectId]
# 何をするか:
#   プロフィール 8 件 → 人物・機関 → 史料 → 問題設定 → 史料収集 → 翻刻 → 情報抽出 → 関係づけ → 叙述
#   の順に、すべて `hisrepo` CLI で登録する。最後に修正・競合・削除と復元・検索・統計・書き出しを試す。
#   架空のデータであり、実在の史料・人物ではない。
set -euo pipefail

P=${1:-clidemo1}
export HISREPO_URL=${HISREPO_URL:-http://localhost:3200}
: "${HISREPO_API_KEY:?HISREPO_API_KEY を設定してください}"
case "$HISREPO_URL" in
  http://localhost:*|http://127.0.0.1:*) ;;
  *) print -u2 "ローカル以外への登録は拒否します: $HISREPO_URL"; exit 2 ;;
esac

ROOT=${0:A:h}
REPO=${ROOT:h:h:h}
LOG=${SEED_LOG:-$(mktemp -t histact-seed)}
: > "$LOG"

hr() {
  print -r -- "\$ hisrepo ${(q-)@}" >> "$LOG"
  (cd "$REPO" && npx tsx cli/hisrepo.ts "$@")
}
# mk <kind> <type> [--set ...]  → prints the new resource IRI
mk() {
  local kind=$1 type=$2; shift 2
  hr resources create "$P" --kind "$kind" --type "$type" "$@" --json | jq -r '.resource.uri'
}
idof() { print -r -- "${1:t}"; }
lit() { print -r -- "\"$1\""; }

print "== 0. 認証の確認"
hr me

print "== 1. プロフィール（入力フォームの定義）"
for f in "$ROOT"/profile-*.json; do
  hr profiles create "$P" --from-json "$f" --json | jq -r '"  \(.profile.label // .label) (\(.profile.id // .id))"'
done

print "== 2. 人物・機関・ソフトウェア"
HANAKO=$(mk agent prov:Person --set rdfs:label="$(lit '史料 花子')" --set schema:alternateName="$(lit 'しりょう はなこ')" --set schema:affiliation="$(lit '架空大学 文学部')")
TARO=$(mk agent prov:Person --set rdfs:label="$(lit '文書 太郎')" --set schema:alternateName="$(lit 'もんじょ たろう')" --set schema:affiliation="$(lit '架空市立歴史資料館')")
JIRO=$(mk agent prov:Person --set rdfs:label="$(lit '統計 次郎')" --set schema:alternateName="$(lit 'とうけい じろう')" --set schema:affiliation="$(lit '架空大学 経済学部')")
ARCHIVE=$(mk agent prov:Organization --set rdfs:label="$(lit '架空市立歴史資料館')")
TEMPLE=$(mk agent prov:Organization --set rdfs:label="$(lit '架空寺（A村）')")
OCR=$(mk agent prov:SoftwareAgent --set rdfs:label="$(lit '古文書OCR ver.2（架空）')")
print "  6 件"

print "== 3. 先行研究と問い"
PRIOR=$(mk entity hisrepo:SecondarySource --set rdfs:label="$(lit '架空一郎『近世村落人口史』（1990）')")
Q1=$(mk entity hisrepo:Question --set rdfs:label="$(lit 'A村の人口は天保飢饉の前後でどう変化したか')")
Q2=$(mk entity hisrepo:Question --set rdfs:label="$(lit '人口減少の主因は死亡か、村外への流出か')")
PROB=$(mk activity hisrepo:Problematizing --set rdfs:label="$(lit '先行研究の検討と問いの設定')" \
  --set prov:startedAtTime="$(lit '2026-04-01T10:00:00+09:00')" --set prov:endedAtTime="$(lit '2026-04-20T18:00:00+09:00')" \
  --set prov:used="<$PRIOR>" --set prov:generated="<$Q1>" --set prov:generated="<$Q2>" --set prov:wasAssociatedWith="<$HANAKO>")

print "== 4. 一次史料"
typeset -A SRC
for key label yomi year call holder in \
  s1 'A村 宗門人別改帳' 'えーむら しゅうもんにんべつあらためちょう' '天保3年（1832）' 'A-1-3' "$ARCHIVE" \
  s2 'A村 宗門人別改帳' 'えーむら しゅうもんにんべつあらためちょう' '天保5年（1834）' 'A-1-5' "$ARCHIVE" \
  s3 'A村 宗門人別改帳' 'えーむら しゅうもんにんべつあらためちょう' '天保9年（1838）' 'A-1-9' "$ARCHIVE" \
  s4 'A村 年貢割付状' 'えーむら ねんぐわりつけじょう' '天保4年（1833）' 'A-2-4' "$ARCHIVE" \
  s5 '架空寺 過去帳' 'かくうじ かこちょう' '天保年間' 'T-1' "$TEMPLE" \
  s6 'A村 名主日記' 'えーむら なぬしにっき' '天保4〜8年' 'A-3-1' "$ARCHIVE"; do
  SRC[$key]=$(mk entity hisrepo:PrimarySource --set rdfs:label="$(lit "$label（$year）")" --set schema:alternateName="$(lit "$yomi")" \
    --set schema:dateCreated="$(lit "$year")" --set schema:identifier="$(lit "$call")" --set schema:holdingArchive="<$holder>")
done
print "  ${#SRC} 件"

print "== 5. 史料収集"
COL1=$(mk activity hisrepo:Collecting --set rdfs:label="$(lit '架空市立歴史資料館での人別改帳・年貢関係文書の調査')" \
  --set prov:startedAtTime="$(lit '2026-05-12T10:00:00+09:00')" --set prov:endedAtTime="$(lit '2026-05-14T16:30:00+09:00')" \
  --set prov:atLocation="<$ARCHIVE>" --set hisrepo:appliedMethod="$(lit '閲覧・デジタル撮影（全丁）')" \
  --set prov:used="<${SRC[s1]}>" --set prov:used="<${SRC[s2]}>" --set prov:used="<${SRC[s3]}>" --set prov:used="<${SRC[s4]}>" --set prov:used="<${SRC[s6]}>" \
  --set hisrepo:satisfies="<$Q1>" --set prov:wasAssociatedWith="<$HANAKO>" --set prov:wasAssociatedWith="<$TARO>")
COL2=$(mk activity hisrepo:Collecting --set rdfs:label="$(lit '架空寺での過去帳の調査')" \
  --set prov:startedAtTime="$(lit '2026-06-03T13:00:00+09:00')" --set prov:endedAtTime="$(lit '2026-06-03T17:00:00+09:00')" \
  --set prov:atLocation="<$TEMPLE>" --set hisrepo:appliedMethod="$(lit '住職立ち会いのもと閲覧・筆写')" \
  --set prov:used="<${SRC[s5]}>" --set hisrepo:satisfies="<$Q2>" --set prov:wasAssociatedWith="<$HANAKO>")

print "== 6. 翻刻（史料編集）"
typeset -A TR
for key in s1 s2 s3 s5; do
  EDIT=$(mk activity hisrepo:SourceEditing --set rdfs:label="$(lit "翻刻: $(hr resources get "$P" "$(idof "${SRC[$key]}")" --json | jq -r '.resource.label')")" \
    --set prov:startedAtTime="$(lit '2026-06-10T09:00:00+09:00')" \
    --set hisrepo:appliedMethod="$(lit 'OCR下読みの後、人手で校訂')" \
    --set prov:used="<${SRC[$key]}>" --set prov:wasAssociatedWith="<$TARO>" --set prov:wasAssociatedWith="<$OCR>")
  TR[$key]=$(mk entity hisrepo:Data --set rdfs:label="$(lit "翻刻テキスト（$key）")" \
    --set prov:wasDerivedFrom="<${SRC[$key]}>" --set prov:wasGeneratedBy="<$EDIT>")
  hr resources update "$P" "$(idof "$EDIT")" --set prov:generated="<${TR[$key]}>" > /dev/null
done
print "  翻刻 ${#TR} 件（作業ごとに生成データを後から追記 = 更新 API）"

print "== 7. 情報抽出"
EXT=$(mk activity hisrepo:Extracting --set rdfs:label="$(lit '人別改帳からの戸数・人口の集計')" \
  --set prov:startedAtTime="$(lit '2026-07-01T10:00:00+09:00')" --set prov:endedAtTime="$(lit '2026-07-05T17:00:00+09:00')" \
  --set hisrepo:appliedMethod="$(lit '表計算による集計（家ごとに人数を計上）')" \
  --set prov:used="<${TR[s1]}>" --set prov:used="<${TR[s2]}>" --set prov:used="<${TR[s3]}>" \
  --set prov:wasAssociatedWith="<$HANAKO>" --set prov:wasAssociatedWith="<$JIRO>")
K1=$(mk entity hisrepo:HistoricalKnowledge --set rdfs:label="$(lit '天保3年のA村は82戸・412人')" --set prov:wasDerivedFrom="<${TR[s1]}>" --set prov:wasGeneratedBy="<$EXT>")
K2=$(mk entity hisrepo:HistoricalKnowledge --set rdfs:label="$(lit '天保5年のA村は79戸・371人')" --set prov:wasDerivedFrom="<${TR[s2]}>" --set prov:wasGeneratedBy="<$EXT>")
K3=$(mk entity hisrepo:HistoricalKnowledge --set rdfs:label="$(lit '天保9年のA村は71戸・318人')" --set prov:wasDerivedFrom="<${TR[s3]}>" --set prov:wasGeneratedBy="<$EXT>")
EXT2=$(mk activity hisrepo:Extracting --set rdfs:label="$(lit '過去帳・名主日記からの死亡と欠落の記事の抽出')" \
  --set prov:startedAtTime="$(lit '2026-07-08T10:00:00+09:00')" \
  --set hisrepo:appliedMethod="$(lit '年ごとの死亡者数の計数、欠落（村外流出）記事の採録')" \
  --set prov:used="<${TR[s5]}>" --set prov:used="<${SRC[s6]}>" --set prov:wasAssociatedWith="<$HANAKO>")
K4=$(mk entity hisrepo:HistoricalKnowledge --set rdfs:label="$(lit '天保4〜5年の死亡者は平年の約3倍（年28人）')" --set prov:wasDerivedFrom="<${TR[s5]}>" --set prov:wasGeneratedBy="<$EXT2>")
K5=$(mk entity hisrepo:HistoricalKnowledge --set rdfs:label="$(lit '天保7〜8年に9家が欠落（村外へ流出）')" --set prov:wasDerivedFrom="<${SRC[s6]}>" --set prov:wasGeneratedBy="<$EXT2>")
K6=$(mk entity hisrepo:HistoricalKnowledge --set rdfs:label="$(lit '天保4年は大凶作で年貢が半免された')" --set prov:wasDerivedFrom="<${SRC[s4]}>" --set prov:wasGeneratedBy="<$EXT2>")
hr resources update "$P" "$(idof "$EXT")" --set prov:generated="<$K1>" --set prov:generated="<$K2>" --set prov:generated="<$K3>" > /dev/null
hr resources update "$P" "$(idof "$EXT2")" --set prov:generated="<$K4>" --set prov:generated="<$K5>" --set prov:generated="<$K6>" > /dev/null
print "  歴史知識 6 件"

print "== 8. 関係づけ（解釈）"
COLL=$(mk activity hisrepo:Colligating --set rdfs:label="$(lit '人口減少の要因の検討')" \
  --set prov:startedAtTime="$(lit '2026-07-15T10:00:00+09:00')" --set prov:endedAtTime="$(lit '2026-07-30T18:00:00+09:00')" \
  --set prov:used="<$K1>" --set prov:used="<$K2>" --set prov:used="<$K3>" --set prov:used="<$K4>" --set prov:used="<$K5>" --set prov:used="<$K6>" \
  --set prov:wasAssociatedWith="<$HANAKO>" --set prov:wasAssociatedWith="<$JIRO>")
R1=$(mk entity hisrepo:Colligation --set rdfs:label="$(lit '凶作 → 死亡の増加')" --set schema:additionalType=hisrepo:AsAResult \
  --set hisrepo:source="<$K6>" --set hisrepo:target="<$K4>" --set hisrepo:interpretation="$(lit '天保4年の凶作が翌年にかけての死亡増加を招いた')" --set prov:wasGeneratedBy="<$COLL>")
R2=$(mk entity hisrepo:Colligation --set rdfs:label="$(lit '死亡の増加 → 天保5年の人口減')" --set schema:additionalType=hisrepo:AsAResult \
  --set hisrepo:source="<$K4>" --set hisrepo:target="<$K2>" --set prov:wasGeneratedBy="<$COLL>")
R3=$(mk entity hisrepo:Colligation --set rdfs:label="$(lit '欠落 → 天保9年の戸数減')" --set schema:additionalType=hisrepo:AsAResult \
  --set hisrepo:source="<$K5>" --set hisrepo:target="<$K3>" --set hisrepo:interpretation="$(lit '天保5年以降の減少は死亡よりも村外流出による')" --set prov:wasGeneratedBy="<$COLL>")
D1=$(mk entity hisrepo:HistoricalDescription --set rdfs:label="$(lit 'A村の人口減少は二段階で進んだ')" \
  --set schema:description="$(lit '天保4〜5年は凶作に伴う死亡の増加、天保7年以降は欠落による流出が主因であった。')" \
  --set prov:wasDerivedFrom="<$R1>" --set prov:wasDerivedFrom="<$R2>" --set prov:wasDerivedFrom="<$R3>" --set prov:wasGeneratedBy="<$COLL>")
hr resources update "$P" "$(idof "$COLL")" --set prov:generated="<$R1>" --set prov:generated="<$R2>" --set prov:generated="<$R3>" --set prov:generated="<$D1>" > /dev/null

print "== 9. 叙述"
PAPER=$(mk entity hisrepo:Publication --set rdfs:label="$(lit '論文草稿「天保期A村の人口変動」')")
NARR=$(mk activity hisrepo:Narrating --set rdfs:label="$(lit '論文草稿の執筆')" \
  --set prov:startedAtTime="$(lit '2026-08-01T09:00:00+09:00')" --set hisrepo:hasNarratFormat="$(lit '学術論文')" \
  --set prov:used="<$D1>" --set prov:generated="<$PAPER>" --set prov:wasAssociatedWith="<$HANAKO>")
hr resources update "$P" "$(idof "$PAPER")" --set prov:wasGeneratedBy="<$NARR>" > /dev/null

print "== 10. 修正・競合・削除と復元"
K2ID=$(idof "$K2")
hr resources update "$P" "$K2ID" --set rdfs:label="$(lit '天保5年のA村は79戸・373人（再集計で2人訂正）')" > /dev/null
print "  修正: 版 $(hr resources get "$P" "$K2ID" --json | jq -r '.resource.version')"
set +e
hr resources update "$P" "$K2ID" --version 1 --set schema:description="$(lit '古い版を元にした保存')" > /dev/null 2>&1
code=$?
set -e
print "  古い版での保存 → 終了コード $code（5 = 競合を検出して上書きしない）"
hr resources delete "$P" "$(idof "$K6")" > /dev/null
hr api POST "/api/projects/$P/resources/$(idof "$K6")/restore" --data '{}' > /dev/null
print "  削除 → 復元: $(hr resources get "$P" "$(idof "$K6")" --json | jq -r '.resource.label')"

print "== 11. 検索・統計・書き出し"
hr search "$P" 欠落 | head -8
hr search "$P" シュウモン | head -5
hr stats "$P" | head -20
OUT=${SEED_EXPORT:-/tmp/histact-$P.ttl}
hr rdf export "$P" --format turtle -o "$OUT" > /dev/null
print "  RDF 書き出し: $OUT ($(grep -c . "$OUT") 行)"
print "CLI 呼び出し回数: $(grep -c '^\$ hisrepo' "$LOG")（記録: $LOG）"
