#!/usr/bin/env zsh
# Local dev of the Cloudflare version (Hono worker + Vite SPA) against the
# local docker Postgres and the mock GakuNin RDM. No 1Password, no remote.
#
# Prerequisites (separate terminals or background):
#   npm run db:up
#   MOCK_RDM_PORT=4010 npm run demo:rdm        # DEMO_PROJECT_ID=<id> to serve another project
#
# Usage:
#   zsh scripts/dev/worker-dev.zsh             # worker on :8787 (API only)
#   npm run web:dev                            # SPA on :5173, proxies /api to :8787
#   open http://localhost:5173/api/auth/dev-login   # sign in as the demo user
#
# Env overrides: WORKER_PORT, MOCK_RDM_PORT, DATABASE_URL, APP_URL (where the SPA is opened;
# `npm run demo:app` builds the SPA and serves it from the worker's own port).
set -euo pipefail
cd "${0:A:h}/../.."

port=${WORKER_PORT:-8787}
rdm=${MOCK_RDM_PORT:-4010}
db=${DATABASE_URL:-postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo}
# wrangler.jsonc binds HYPERDRIVE; locally it must point at the same Postgres,
# or `wrangler dev` refuses to start.
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="$db"

exec npx wrangler dev --port "$port" --local \
  --var "DATABASE_URL:$db" \
  --var "SESSION_SECRET:local-offline-only" \
  --var "APP_URL:${APP_URL:-http://localhost:5173}" \
  --var "RDM_API_BASE:http://127.0.0.1:$rdm/v2" \
  --var "RDM_WEB_BASE:http://127.0.0.1:$rdm" \
  --var "DEV_LOGIN:1" "$@"
