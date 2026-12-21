#!/usr/bin/env bash
# Self-hosted ERC-4337 bundler for the local chain (SPEC_NOTES N-008): Alto (open source, GPL-3.0, run as its own
# process), pinned to 0.0.21, installed outside the repo in ~/.giftavo/bundler with every package at least a week old
# and install scripts blocked. Listens on 127.0.0.1:9791 for EntryPoint v0.6. No provider account.
#   - its executor and utility keys are throwaway keys made here, kept in ~/.giftavo/local/bundler.json (mode 600,
#     never printed) and given local ETH by anvil; they are not giftavo keystores and are never used on a real chain
#   - stop it with scripts/local/down.sh (stops only what these scripts started)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
L="$HOME/.giftavo/local"
B="$HOME/.giftavo/bundler"
RPC="http://127.0.0.1:9790"
PORT=${BUNDLER_PORT:-9791}
[ "$(cast chain-id -r "$RPC" 2>/dev/null)" = 31337 ] || { echo "the local chain is not running: run scripts/local/up.sh first"; exit 1; }
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT is busy: stop it with scripts/local/down.sh"; exit 1; fi

if [ ! -x "$B/node_modules/.bin/alto" ]; then
  echo "== installing the bundler (Alto 0.0.21) in $B"
  mkdir -p "$B"
  printf '{ "name": "giftavo-local-bundler", "private": true }\n' > "$B/package.json"
  printf '[install]\n# every package at least a week old\nminimumReleaseAge = 604800\n' > "$B/bunfig.toml"
  (cd "$B" && bun add @pimlico/alto@0.0.21 --exact >/dev/null)
fi

EP=$(jq -r .entryPoint "$ROOT/contracts/deployments/31337-aa.json")
umask 077
# fresh throwaway keys each start; only the two addresses come back to this script
ADDRS=$(cd "$ROOT" && CFG="$L/bundler.json" EP="$EP" RPC="$RPC" PORT="$PORT" NO_SIM="${BUNDLER_NO_SIM:-}" bun -e '
import { writeFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
// one key as executor and utility (deploys the simulation helpers), exactly as on testnet (scripts/bundler/alto.ts)
const x = generatePrivateKey(), u = x;
writeFileSync(process.env.CFG, JSON.stringify({
  entrypoints: process.env.EP, "executor-private-keys": x, "utility-private-key": u, "rpc-url": process.env.RPC,
  port: Number(process.env.PORT), "safe-mode": false, "chain-type": "default", "deploy-simulations-contract": process.env.NO_SIM !== "1",
  "min-entity-stake": 1, "min-entity-unstake-delay": 1, "log-level": "info",
}), { mode: 0o600 });
console.log(privateKeyToAccount(x).address, privateKeyToAccount(u).address);')
for a in $ADDRS; do cast rpc anvil_setBalance "$a" 0x56bc75e2d63100000 -r "$RPC" >/dev/null; done
cast rpc evm_mine -r "$RPC" >/dev/null

# Alto's server listens on 0.0.0.0 with no option to change it; this shim, loaded before Alto, turns any listen on
# 0.0.0.0 into 127.0.0.1, so the bundler answers only on this machine. No telemetry endpoint is configured.
cat > "$B/loopback.mjs" <<'SHIM'
import net from "node:net";
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...a) {
  if (a[0] && typeof a[0] === "object" && (a[0].host === "0.0.0.0" || a[0].host === "::" || a[0].host === undefined)) a[0] = { ...a[0], host: "127.0.0.1" };
  else if (typeof a[0] === "number" && (a[1] === undefined || typeof a[1] === "function" || a[1] === "0.0.0.0" || a[1] === "::")) a.splice(1, typeof a[1] === "string" ? 1 : 0, "127.0.0.1");
  return listen.apply(this, a);
};
SHIM
cd "$B"
NODE_OPTIONS="--import=$B/loopback.mjs" nohup node ./node_modules/@pimlico/alto/esm/cli/alto.js --config "$L/bundler.json" \
  < /dev/null > "$L/bundler.log" 2>&1 &
echo $! > "$L/bundler.pid"
cd "$ROOT"
for _ in $(seq 1 60); do
  curl -s -m 2 -X POST "http://127.0.0.1:$PORT" -H 'content-type: application/json' \
    --data '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}' 2>/dev/null | grep -qi "${EP:2:8}" && break
  sleep 1
done
curl -s -m 2 -X POST "http://127.0.0.1:$PORT" -H 'content-type: application/json' \
  --data '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}' | grep -qi "${EP:2:8}" \
  || { echo "the bundler did not start (see $L/bundler.log)"; tail -20 "$L/bundler.log"; exit 1; }
if lsof -nP -iTCP:$PORT -sTCP:LISTEN | grep -v "127.0.0.1:$PORT" | grep -q LISTEN; then
  echo "the bundler listens beyond 127.0.0.1: stopping it"; kill "$(cat "$L/bundler.pid")"; exit 1
fi
echo "bundler ready on http://127.0.0.1:$PORT (EntryPoint $EP)"
