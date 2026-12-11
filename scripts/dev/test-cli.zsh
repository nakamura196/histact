#!/usr/bin/env zsh
# End-to-end test of the hisrepo CLI against a RUNNING server.
#
# Prerequisites (this script starts nothing itself):
#   - a dev server, e.g.  WORKER_PORT=3107 npm run worker:dev
#   - a write-capable key for the project, e.g.  npm run -s dev:key -- zzcli1
#
# Usage:
#   HISREPO_URL=http://localhost:3107 HISREPO_API_KEY=... zsh scripts/dev/test-cli.zsh [project]
#   (project defaults to zzcli1; only use throwaway local projects)
#
# Optional: members (talks to RDM directly). Set RDM_API_BASE to a MOCK RDM, e.g.
#   MOCK_RDM_PORT=4351 npx tsx scripts/demo/mock-rdm.ts &   then   RDM_API_BASE=http://127.0.0.1:4351/v2
#   Without RDM_API_BASE (or if it is not a 127.0.0.1 URL) the members steps are skipped.
#
# Flow: openapi.json → create → get → update → conflict(409) → unset → history
#       → delete → get(404) → export, then optional endpoints.
# Endpoints the server does not have yet (CLI exit code 8) are reported as SKIP.
set -euo pipefail

SCRIPT_DIR=${0:A:h}
ROOT=${SCRIPT_DIR:h:h}
PROJECT=${1:-zzcli1}
: ${HISREPO_URL:=http://localhost:8787}
export HISREPO_URL
if [[ -z ${HISREPO_API_KEY:-} ]]; then
  print -u2 "HISREPO_API_KEY が未設定です / HISREPO_API_KEY is not set"
  exit 2
fi
if [[ $PROJECT != zz* ]]; then
  print -u2 "テスト用プロジェクト（zz で始まる ID）だけを対象にします / refusing non-test project: $PROJECT"
  exit 2
fi

TSX=$ROOT/node_modules/.bin/tsx
CLI=($TSX $ROOT/cli/hisrepo.ts)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

PASS=0; FAIL=0
typeset -a SKIPPED FAILED

# run <name> <cli args...> — sets OUT, ERR, CODE; never aborts.
run() {
  local name=$1; shift
  set +e
  "${CLI[@]}" "$@" > "$TMP/out" 2> "$TMP/err"
  CODE=$?
  set -e
  OUT=$(<"$TMP/out"); ERR=$(<"$TMP/err")
  print -- "--- [$name] exit=$CODE: hisrepo $*"
}
ok()   { PASS=$((PASS+1)); print -- "  PASS $1"; }
bad()  { FAIL=$((FAIL+1)); FAILED+=("$1"); print -- "  FAIL $1"; print -- "    stdout: ${OUT[1,400]}"; print -- "    stderr: ${ERR[1,400]}"; }
skip() { SKIPPED+=("$1"); print -- "  SKIP $1 (server has no such endpoint yet)"; }
expect_code() { [[ $CODE == $2 ]] && ok "$1" || bad "$1 (expected exit $2, got $CODE)"; }
contains() { [[ $OUT == *"$2"* ]] && ok "$1" || bad "$1 (stdout lacks: $2)"; }
jget() { print -r -- "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=process.argv[1].split(".").reduce((o,k)=>o?.[k],JSON.parse(s));console.log(typeof v==="object"?JSON.stringify(v):v)})' "$1" 2>/dev/null || true; }

print "HISREPO_URL=$HISREPO_URL project=$PROJECT"

# 0. OpenAPI document
set +e
curl -fsS "$HISREPO_URL/api/openapi.json" -o "$TMP/openapi.json"; CODE=$?
set -e
OUT=$(node -e 'const d=require(process.argv[1]);console.log(d.openapi, Object.keys(d.paths).length)' "$TMP/openapi.json" 2>&1 || true)
print -- "--- [openapi] $OUT"
[[ $CODE == 0 && $OUT == 3.1.* ]] && ok "openapi.json is OpenAPI 3.1" || bad "openapi.json"

# 1. create
LABEL="CLIテスト 資料調査 $(date +%s)"
run create resources create "$PROJECT" --kind activity --type hisrepo:Collecting --set "rdfs:label=$LABEL" --set "prov:used=https://example.org/zzcli/source/1" --set "prov:used=https://example.org/zzcli/source/2" --set "prov:startedAtTime=2026-09-01T10:00:00+09:00" --set "prov:endedAtTime=2026-09-01T17:00:00+09:00" --json
expect_code "create exits 0" 0
ID=$(jget resource.id); V1=$(jget resource.version)
[[ -n $ID && $ID != undefined ]] && ok "create returns id ($ID, v$V1)" || { bad "create returns id"; exit 1; }

# 2. get (human + json)
run get resources get "$PROJECT" "$ID"
expect_code "get exits 0" 0
contains "get shows label" "$LABEL"
contains "get compacts IRIs" "prov:used"
run get-json resources get "$PROJECT" "$ID" --json
[[ $(jget resource.props) == *source/1*source/2* || $(jget resource.props) == *source/2*source/1* ]] && ok "both prov:used values stored" || bad "both prov:used values stored"

# 3. update (auto-fetch version)
run update resources update "$PROJECT" "$ID" --set 'rdfs:comment=宗門人別改帳 3 冊を閲覧' --json
expect_code "update exits 0" 0
V2=$(jget resource.version)
[[ $V2 -gt $V1 ]] && ok "version increased ($V1 → $V2)" || bad "version increased"
[[ $(jget resource.props) == *source/1* ]] && ok "unsubmitted predicates kept" || bad "unsubmitted predicates kept"

# 4. conflict: stale version
run conflict resources update "$PROJECT" "$ID" --version "$V1" --set 'rdfs:comment=stale'
expect_code "stale version exits 5 (409)" 5
[[ $ERR == *409* && $ERR == *"$V2"* ]] && ok "409 message shows current version" || bad "409 message"

# 5. unset
run unset resources update "$PROJECT" "$ID" --unset rdfs:comment --json
expect_code "unset exits 0" 0
[[ $(jget resource.props) != *comment* ]] && ok "--unset removed predicate" || bad "--unset removed predicate"

# 6. list with type filter
run list resources list "$PROJECT" --kind activity --type hisrepo:Collecting
expect_code "list exits 0" 0
contains "list includes created id" "$ID"

# 7. bulk create from JSON (prefixed keys)
cat > "$TMP/bulk.json" <<JSON
[
  {"kind": "entity", "types": ["prov:Entity"], "values": {"rdfs:label": ["CLIテスト 史料A"]}},
  {"kind": "entity", "types": ["prov:Entity"], "values": {"rdfs:label": ["CLIテスト 史料B"]}}
]
JSON
run bulk resources create "$PROJECT" --from-json "$TMP/bulk.json" --json
expect_code "bulk create exits 0" 0
[[ $(jget count) == 2 ]] && ok "bulk created 2" || bad "bulk created 2"
BULK_IDS=($(print -r -- "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).data.map(r=>r.id).join(" ")))'))

# 8. history
run history resources history "$PROJECT" "$ID" --json
expect_code "history exits 0" 0
N=$(print -r -- "$OUT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).data.length))')
[[ $N -ge 2 ]] && ok "history has $N revisions" || bad "history has >=2 revisions (got $N)"

# 9. validation / usage errors
run bad-pred resources update "$PROJECT" "$ID" --set 'nope:x=1'
expect_code "unknown prefix exits 2" 2
run no-key-arg --api-key hisrepo_x me
expect_code "--api-key argument refused" 2

# 10. delete (+ stale-version delete conflict first)
run delete-conflict resources delete "$PROJECT" "$ID" --version "$V1"
expect_code "delete with stale version exits 5" 5
run delete resources delete "$PROJECT" "$ID"
expect_code "delete exits 0" 0
run get-deleted resources get "$PROJECT" "$ID"
expect_code "get after delete exits 4" 4
for b in $BULK_IDS; do run cleanup resources delete "$PROJECT" "$b"; done

# 11. export / import (owned by the RDF module)
# optional <name> <legacy-stderr-pattern> <cli args...>
#   exit 8                → SKIP (route not on this server)
#   stderr matches legacy → SKIP (old Dydra/session-only route still in place)
optional() {
  local name=$1 legacy=$2; shift 2
  run "$name" "$@"
  if [[ $CODE == 8 ]]; then skip "$name"; return 1
  elif [[ $CODE != 0 && -n $legacy && $ERR == *${~legacy}* ]]; then
    SKIPPED+=("$name(legacy)"); print -- "  SKIP $name (legacy pre-Postgres route answered: ${ERR[1,120]})"; return 1
  fi
  expect_code "$name exits 0" 0
  [[ $CODE == 0 ]]
}
LEGACY='(エクスポートに失敗|SPARQL query failed|Dydra|認証が必要です)'
if optional "rdf export" "$LEGACY" rdf export "$PROJECT" --format turtle -o "$TMP/export.ttl"; then
  [[ -s $TMP/export.ttl ]] && ok "export wrote turtle ($(wc -c < "$TMP/export.ttl" | tr -d ' ') bytes)" || bad "export wrote file"
  optional "rdf import --dry-run" "$LEGACY" rdf import "$PROJECT" "$TMP/export.ttl" --dry-run --json || true
  # An export always matches the project it came from (and verify exits 1 when it does not: not tested here).
  optional "rdf verify" "" rdf verify "$PROJECT" "$TMP/export.ttl" --json || true
fi

# 12. optional endpoints owned by other modules
optional me "" me || true
optional "projects list" "$LEGACY" projects list || true
optional "profiles list" "" profiles list "$PROJECT" || true
optional "profiles for-class" "" profiles for-class "$PROJECT" hisrepo:Collecting || true
optional classes "" classes "$PROJECT" --kind activity || true
optional search "" search "$PROJECT" "CLIテスト" || true
optional stats "" stats "$PROJECT" || true

# 13. members (GakuNin RDM contributors, straight to the mock RDM)
if [[ ${RDM_API_BASE:-} == http://127.0.0.1:* ]]; then
  RDM_TOKEN=mock-rdm-token
  # run_rdm: like run, but with an RDM token as the key
  run_rdm() { local n=$1; shift; HISREPO_API_KEY=$RDM_TOKEN run "$n" "$@"; }
  MP=$(curl -fsS -X POST "$RDM_API_BASE/nodes/" -H "Authorization: Bearer $RDM_TOKEN" -H 'Content-Type: application/vnd.api+json' -d '{"data":{"type":"nodes","attributes":{"title":"members test","category":"project"}}}' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).data.id))')
  [[ $MP == zz* ]] && ok "mock RDM project created ($MP)" || bad "mock RDM project created"
  run members-hisrepo-key members list "$MP"
  expect_code "members with a HistAct key exits 3" 3
  [[ $ERR == *RDM* ]] && ok "members key message names RDM" || bad "members key message"
  run_rdm members-list members list "$MP" --json
  expect_code "members list exits 0" 0
  [[ $(jget members) == *admin* ]] && ok "members list shows the creator" || bad "members list shows the creator"
  run_rdm members-find members find 田中
  expect_code "members find exits 0" 0
  [[ $OUT == *zzu01* && $OUT == *zzu02* ]] && ok "find shows both same-name accounts" || bad "find shows both accounts"
  contains "find shows institution" "架空大学"
  run_rdm members-add-dry members add "$MP" zzu02 --dry-run
  expect_code "members add --dry-run exits 0" 0
  run_rdm members-list members list "$MP"
  [[ $OUT != *zzu02* ]] && ok "dry run added nobody" || bad "dry run added nobody"
  run_rdm members-add members add "$MP" zzu02 --permission read --json
  expect_code "members add exits 0" 0
  [[ $(jget added) == true ]] && ok "members add reports added" || bad "members add reports added"
  run_rdm members-list members list "$MP"
  [[ $OUT == *zzu02*read* ]] && ok "added member listed with read" || bad "added member listed"
  run_rdm members-add-again members add "$MP" zzu02 --json
  expect_code "adding an existing member exits 0" 0
  [[ $(jget alreadyMember) == true ]] && ok "already a member: nothing done" || bad "already a member"
  run_rdm members-add-bad members add "$MP" zzu02 --permission owner
  expect_code "bad --permission exits 2" 2
  run_rdm members-add-unknown members add "$MP" nosuchuser
  expect_code "unknown RDM user exits 4" 4
else
  print "SKIP members (RDM_API_BASE is not a local mock)"
fi

print
print "== RESULT: $PASS passed, $FAIL failed, ${#SKIPPED} skipped =="
(( ${#SKIPPED} )) && print "skipped (not implemented on server): ${(j:, :)SKIPPED}"
(( FAIL )) && { print "failed: ${(j:; :)FAILED}"; exit 1; }
exit 0
