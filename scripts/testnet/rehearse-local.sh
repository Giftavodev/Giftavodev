#!/usr/bin/env bash
# Rehearsal of the services run on the local chain, nothing sent anywhere else and no keystore opened: the same
# programs the owner starts on testnet, in the same shape, with anvil's test keys:
#   scripts/local/up.sh (a fork of 46630 with a fresh deploy), scripts/local/bundler.sh, scripts/testnet/stack.ts,
#   keeper-b as its own process with its own key (permits over HTTP with the token, as on the server), then
#   scripts/testnet/flows.ts. Its own database schema and Redis prefix, removed at the end; then scripts/local/down.sh.
#   Mac terminal: bash scripts/testnet/rehearse-local.sh            (RPC_DELAY_MS=1200 for a chain as slow as the testnet's,
#                                                                    plus RPC_LIMIT_RPS=20 for its 429 rate limit;
#                 extra arguments go to flows.ts, e.g. --only=F9; FLOWS_RUNS=2 runs them twice on one stack)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
TAG="test_rehearse_$(date -u +%H%M%S)"
export GIFTAVO_NETWORK=local GIFTAVO_DB_SCHEMA="$TAG" GIFTAVO_KEY_PREFIX="giftavo:$TAG:"
L="$HOME/.giftavo/local"
# its own ports (9797 to 9801), so it runs beside a live testnet stack on 9787/9791/9792/9796 without touching it
export API_PORT=9798 BUNDLER_PORT=9799 SUPPLIER_PORT=9800 CONTROL_PORT=9801
for p in 9790 9797 9798 9799 9800 9801; do lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null 2>&1 && { echo "port $p is busy: stopped"; exit 1; }; done
PIDS=()
cleanup() {
  for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done
  bun -e "import {SQL} from 'bun'; const db=new SQL({url: process.env.DATABASE_URL || 'postgres://localhost:5432/giftavo'}); await db.unsafe('drop schema if exists $TAG cascade'); await db.close()" 2>/dev/null || true
  redis-cli -n 7 --scan --pattern "giftavo:$TAG:*" | xargs -r redis-cli -n 7 del >/dev/null 2>&1 || true
  bash scripts/local/down.sh >/dev/null 2>&1 || true
}
trap cleanup EXIT
# no idle sleep while it runs (a sleeping Mac stops every service and the flows then time out); ends with this script
command -v caffeinate >/dev/null && { caffeinate -is -w $$ & }
bash scripts/local/up.sh
bash scripts/local/bundler.sh
# RPC_DELAY_MS=1200: the services (not the deploy, the bundler or the flow runner's own reads) go through a relay that
# holds each request that long, as slow as the public testnet RPC
if [ -n "${RPC_DELAY_MS:-}" ]; then
  bun scripts/testnet/slow-rpc.ts > "$L/rehearse-slow-rpc.log" 2>&1 &
  PIDS+=($!)
  sleep 1
  export SERVICES_RPC=http://127.0.0.1:9797
  # RPC_LIMIT_RPS=20: the relay also answers 429 above that rate, like the public RPC; the stack and keeper-b then keep
  # to their budget as on the testnet (15 a second each for a public RPC, halved after a 429: src/lib/rpc.ts); the
  # local URL would otherwise be exempt, so the public default is set here (SERVICES_RPS to try another)
  [ -n "${RPC_LIMIT_RPS:-}" ] && export GIFTAVO_RPC_RPS="${SERVICES_RPS:-15}"
fi
GIFTAVO_RPC="${SERVICES_RPC:-http://127.0.0.1:9790}" bun scripts/testnet/stack.ts > "$L/rehearse-stack.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 90); do curl -sf http://127.0.0.1:$API_PORT/health >/dev/null 2>&1 && [ -f "$L/control-token" ] && break; sleep 1; done
curl -sf http://127.0.0.1:$API_PORT/health >/dev/null || { echo "the stack did not start:"; tail -20 "$L/rehearse-stack.log"; exit 1; }
GIFTAVO_RPC="${SERVICES_RPC:-http://127.0.0.1:9790}" KEEPER_API_URL=http://127.0.0.1:$API_PORT KEEPER_API_TOKEN_FILE="$L/keeper-api-token" GIFTAVO_LOG_FILE="$L/rehearse-keeper-b.log" \
  bun src/main.ts keeper-b > "$L/rehearse-keeper-b.out" 2>&1 &
PIDS+=($!)
sleep 5
# FLOWS_RUNS=2: the flow runner twice against the same stack, as when the owner reruns within the hour
rc=0
for _ in $(seq 1 "${FLOWS_RUNS:-1}"); do bun scripts/testnet/flows.ts "$@" || rc=$?; done
exit $rc
