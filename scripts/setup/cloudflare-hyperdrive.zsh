#!/usr/bin/env zsh
# Create (or find) the Hyperdrive config "histact-db" in front of the production Supabase,
# turn its read cache off, and print its id for wrangler.jsonc. Safe to run twice: an existing config is reused.
#
# Needs: op (1Password CLI), and the items
#   "Cloudflare Hyperdrive histact"  (API token, Account | Hyperdrive | Edit, this account only)
#   "hisrepo_next staging"           (DIRECT_URL = Supabase session pooler, port 5432; this is the production DB)
# Usage: CLOUDFLARE_ACCOUNT_ID=<account id> zsh scripts/setup/cloudflare-hyperdrive.zsh
set -euo pipefail

NAME=histact-db
: ${CLOUDFLARE_ACCOUNT_ID:?set CLOUDFLARE_ACCOUNT_ID to your Cloudflare account id}
export CLOUDFLARE_ACCOUNT_ID
export CLOUDFLARE_API_TOKEN=$(op item get "Cloudflare Hyperdrive histact" --vault Personal --fields credential --reveal)

api() { curl -sS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H 'Content-Type: application/json' "$@"; }
BASE="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/hyperdrive/configs"

id=$(api "$BASE" | jq -r --arg n "$NAME" '.result[]? | select(.name == $n) | .id' | head -1)
if [[ -z "$id" ]]; then
  # Hyperdrive pools connections itself, so use the session pooler (5432), not the transaction pooler (6543).
  url=$(op item get "hisrepo_next staging" --vault Personal --fields DIRECT_URL --reveal)
  body=$(URL="$url" NAME="$NAME" node -e '
    const u = new URL(process.env.URL);
    process.stdout.write(JSON.stringify({ name: process.env.NAME, origin: {
      scheme: "postgres", host: u.hostname, port: Number(u.port || 5432),
      database: u.pathname.slice(1) || "postgres",
      user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) } }));')
  unset url
  res=$(print -r -- "$body" | api -X POST "$BASE" --data-binary @-)
  unset body
  if [[ $(print -r -- "$res" | jq -r .success) != true ]]; then
    print -r -- "$res" | jq '{success, errors}'
    exit 1
  fi
  id=$(print -r -- "$res" | jq -r .result.id)
  echo "created $NAME"
else
  echo "found $NAME"
fi
# Turn off Hyperdrive's read cache (on by default, 60 s): it served reads from
# before a write, so a record saved a moment ago could show its old value.
res=$(api -X PATCH "$BASE/$id" --data '{"caching":{"disabled":true}}')
print -r -- "$res" | jq -c '{success, caching: .result.caching, errors}'
unset CLOUDFLARE_API_TOKEN
echo "id: $id"
echo 'wrangler.jsonc: "hyperdrive": [{ "binding": "HYPERDRIVE", "id": "'$id'" }]'
