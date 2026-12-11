#!/usr/bin/env zsh
# Wrapper around `op run` that retries on 1Password Desktop's intermittent
# "could not find item ... deleted or archived" resolution failure.
#
# Usage:
#   ./scripts/op-run.zsh <command> [args...]
#
# Env:
#   OP_ENV_FILE  Path to the env file to inject (default: .env.development.local)
#
# Mechanism:
#   We do a fast probe with a no-op (`/usr/bin/true`) before exec'ing the real
#   command. If the probe succeeds, the underlying session is warm and the
#   subsequent exec is much less likely to flake. If the probe keeps failing,
#   the user probably needs to unlock 1Password Desktop or re-`op signin`.

set -uo pipefail

ENV_FILE="${OP_ENV_FILE:-.env.development.local}"
MAX_ATTEMPTS=30
SLEEP_BETWEEN=1

if [ ! -f "$ENV_FILE" ]; then
  print -u2 "op-run: env file not found: $ENV_FILE"
  exit 1
fi

if [ "$#" -eq 0 ]; then
  print -u2 "op-run: no command given"
  print -u2 "usage: $0 <command> [args...]"
  exit 1
fi

for i in {1..$MAX_ATTEMPTS}; do
  if op run --env-file="$ENV_FILE" -- /usr/bin/true 2>/dev/null; then
    # Probe succeeded — hand off to the real command. exec replaces this
    # process so signals (Ctrl-C) reach the child cleanly.
    exec op run --env-file="$ENV_FILE" -- "$@"
  fi
  sleep "$SLEEP_BETWEEN"
done

print -u2 "op-run: op run flaked $MAX_ATTEMPTS times in a row."
print -u2 "  Try: open 1Password Desktop, ensure it is unlocked, then re-run."
print -u2 "  Or:  op signin --account my.1password.com"
exit 1
