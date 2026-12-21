#!/usr/bin/env bash
# E1 mainnet-fork rehearsal, read-only and local. Starts anvil as a fork of mainnet 4663 on 127.0.0.1:9794 (reads only:
# anvil fetches state from the public RPC and never sends anything to it), runs the core deploy, the paymaster and its deposit,
# then F1 to F12 against it with the exact spec delays (contracts/test/fork/Rehearsal4663.t.sol), then stops the anvil it started. No key, no broadcast.
# Usage: bash scripts/rehearsal/run.sh            (log in ~/.giftavo/rehearsal/)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
UPSTREAM="${MAINNET_READ_RPC:-https://rpc.mainnet.chain.robinhood.com}"
PORT=${REHEARSAL_PORT:-9794}   # not 9792: the live testnet stack uses it
DIR="$HOME/.giftavo/rehearsal"
mkdir -p "$DIR"
[ "$(cast chain-id -r "$UPSTREAM")" = "4663" ] || { echo "upstream is not mainnet 4663: stopped"; exit 1; }
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT is busy: stopped"; exit 1; fi
anvil --fork-url "$UPSTREAM" --host 127.0.0.1 --port $PORT --chain-id 4663 --accounts 0 --no-mining --timeout 60000 --retries 10 \
  > "$DIR/anvil.log" 2>&1 < /dev/null &
PID=$!
trap 'kill $PID 2>/dev/null; wait $PID 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do cast chain-id -r "http://127.0.0.1:$PORT" >/dev/null 2>&1 && break; sleep 1; done
echo "fork of 4663 at block $(cast block-number -r "http://127.0.0.1:$PORT"), listening on 127.0.0.1:$PORT only"
cd "$ROOT/contracts"
FOUNDRY_PROFILE=aa06 forge build >/dev/null   # the paymaster (out-aa06) for the paymaster step
ETH_RPC_TIMEOUT=300 REHEARSAL_RPC="http://127.0.0.1:$PORT" forge test --match-path test/fork/Rehearsal4663.t.sol -vv 2>&1 | tee "$DIR/rehearsal.log"
# Service settings the contracts cannot hold, read as mainnet would read them from this shell (N-035): the velocity
# day must be the spec's 24 hours (10 gifts per day, $2,000 per 7 days); a short test-chain day stops the rehearsal.
cd "$ROOT"
bun -e 'import { velocityDaySetting } from "./packages/config/limits.ts"; const d = velocityDaySetting("mainnet"); console.log(`velocity: ${d} s days (spec)`);' 2>&1 | tee -a "$DIR/rehearsal.log"
bun test test/services/phase.test.ts -t "velocity day" 2>&1 | tail -3 | tee -a "$DIR/rehearsal.log"
