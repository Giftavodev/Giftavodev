#!/usr/bin/env bash
# Local fork of testnet 46630 for the services (no keystores, nothing sent to the real testnet).
#   - anvil forks the public testnet RPC on 127.0.0.1:9790 with chain id 31337, so no signature made here is valid on
#     46630; blocks every second, so the chain clock moves like a real chain
#   - its own test accounts from a random mnemonic, saved (mode 600) in ~/.giftavo/local/anvil.json, never printed
#   - deploys with the same scripts as testnet.sh (DeployTestnet, ExecuteConfig) plus the paymaster and, local only,
#     a $GFTV pool for the Burner; records go to contracts/deployments/31337*.json (git-ignored)
#   - then it detaches: every upstream contract the services use is read once (so its code is cached), the state is
#     saved, and anvil restarts from that saved state with no upstream at all. A fork that stays attached stops
#     working about an hour after start, when the public RPC prunes the fork block's state; a detached one does not
#     (slots never fetched read as zero, which is their value for anything new: nonces, deposits, balances)
# Run again for a fresh copy of the testnet.
# Stop it with scripts/local/down.sh (stops only the anvil this script started).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
L="$HOME/.giftavo/local"
PORT=9790
RPC="http://127.0.0.1:$PORT"
. "$ROOT/scripts/lib/rpc.sh"
# RPC_TESTNET_46630 if given, else GIFTAVO_RPC_46630 from .env, else the public RPC (scripts/lib/rpc.sh)
if [ -n "${RPC_TESTNET_46630:-}" ]; then UPSTREAM=$RPC_TESTNET_46630; else use_rpc_46630 "$ROOT"; UPSTREAM=$RPC; RPC="http://127.0.0.1:$PORT"; fi
mkdir -p "$L" && chmod 700 "$L"

bash "$ROOT/scripts/local/down.sh" >/dev/null 2>&1 || true
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then echo "port $PORT is busy with something this script did not start: stopped"; exit 1; fi

umask 077
# forge and cast wait up to 5 minutes for the local fork, which itself waits on the slow public RPC (anvil retries it);
# their default 45 s gave up first on CI runners
export ETH_RPC_TIMEOUT=300
anvil --fork-url "$UPSTREAM" --chain-id 31337 --port $PORT --host 127.0.0.1 --accounts 30 --mnemonic-random \
  --dump-state "$L/state.json" \
  --config-out "$L/anvil.json" --block-time 1 --mixed-mining --silent --retries 8 --timeout 60000 \
  > >(redact > "$L/anvil.log") 2>&1 &
echo $! > "$L/anvil.pid"
for _ in $(seq 1 60); do cast chain-id -r "$RPC" >/dev/null 2>&1 && break; sleep 1; done
[ "$(cast chain-id -r "$RPC")" = 31337 ] || { echo "the local fork did not start (see $L/anvil.log)"; exit 1; }
chmod 600 "$L/anvil.json"

acct() { python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))['available_accounts'][int(sys.argv[2])])" "$L/anvil.json" "$1"; }
# the order of src/lib/keys.ts ROLES
DEP=$(acct 0); A1=$(acct 1); A2=$(acct 2); A3=$(acct 3); G1=$(acct 4); G2=$(acct 5); POL=$(acct 6)
GRD=$(acct 7); ORD=$(acct 8); FUL=$(acct 9); PMS=$(acct 10)

cd "$ROOT/contracts"
[ -d out-v3 ] || FOUNDRY_PROFILE=v3 forge build >/dev/null
[ -d out-v4 ] || FOUNDRY_PROFILE=v4 forge build >/dev/null
[ -d out-permit2 ] || FOUNDRY_PROFILE=permit2 forge build >/dev/null
[ -d out-aa06 ] || FOUNDRY_PROFILE=aa06 forge build >/dev/null
forge build >/dev/null 2>&1
for f in deployments/31337*.json; do [ -e "$f" ] && mv "$f" "$HOME/.Trash/giftavo-$(basename "$f" .json)-$(date +%s)-$RANDOM.json"; done; true

# local stand-ins for the three multisigs: the admin accounts (the testnet uses multisig contracts)
export ADMIN_SAFE=$A1 TREASURY_SAFE=$A2 GFTV_SAFE=$A3 GUARDIAN_1=$G1 GUARDIAN_2=$G2 POLICY_SIGNER=$POL
export GUARD_SIGNER=$GRD ORDER_SIGNER=$ORD FULFILMENT_OPERATOR=$FUL GIT_COMMIT=$(git -C "$ROOT" rev-parse --short HEAD) TESTNET_PRESET="${TESTNET_PRESET:-auto}"
q() { "$@" > "$L/last-step.log" 2>&1 || { tail -20 "$L/last-step.log"; echo "STOPPED at: $*"; exit 1; }; }
echo "== deploy (DeployTestnet, preset $TESTNET_PRESET)"
q forge script script/DeployTestnet.s.sol:DeployTestnet --rpc-url "$RPC" --broadcast --unlocked --sender "$DEP" --slow
q bun "$ROOT/scripts/deploy/stamp-index-block.ts" 31337
echo "== first configuration (ExecuteConfig)"
q forge script script/ExecuteConfig.s.sol:ExecuteConfig --rpc-url "$RPC" --broadcast --unlocked --sender "$DEP" --slow
echo "== paymaster (DeployPaymaster) and the local burn pool"
PAYMASTER_SIGNER=$PMS PAYMASTER_DEPOSIT=10000000000000000000 BUNDLER_URL="http://127.0.0.1:9791" \
  q forge script script/DeployPaymaster.s.sol:DeployPaymaster --rpc-url "$RPC" --broadcast --unlocked --sender "$DEP" --slow
DEPLOYER=$DEP ADMIN=$A1 q forge script script/LocalBurnPool.s.sol:LocalBurnPool --rpc-url "$RPC" --broadcast --unlocked --sender "$DEP" --slow
# forge's local scratch files go to the Trash (never rm)
for d in broadcast/*/31337 cache/*/31337; do [ -e "$d" ] && mv "$d" "$HOME/.Trash/giftavo-local-$(basename "$(dirname "$d")")-$(date +%s)-$RANDOM"; done; true
echo "== detach from the public RPC"
# every upstream contract the services touch: its code goes into the saved state (with the CREATE2 deployer the
# bundler uses, and EntryPoint v0.6's SenderCreator, which deploys accounts)
IMPL=$(cast call "$(jq -r .accountFactory deployments/31337-aa.json)" "implementation()(address)" -r "$RPC")
for a in $(jq -r '.. | strings | select(test("^0x[0-9a-fA-F]{40}$"))' deployments/31337.json deployments/31337-aa.json | sort -u) "$IMPL" \
  0x4e59b44847b379578588920cA78FbF26c0B4956C 0x7fc98430eaedbb6070b35b39d798725049088348; do
  code=$(cast code "$a" -r "$RPC")
  # anvil saves only accounts changed here: writing the same code back makes an upstream contract one of them
  [ "$code" != "0x" ] && cast rpc anvil_setCode "$a" "$code" -r "$RPC" >/dev/null
done
APID=$(cat "$L/anvil.pid"); kill "$APID"
for _ in $(seq 1 100); do ps -p "$APID" >/dev/null 2>&1 || break; sleep 0.2; done
[ -s "$L/state.json" ] || { echo "anvil did not save its state"; exit 1; }
chmod 600 "$L/state.json"
anvil --load-state "$L/state.json" --chain-id 31337 --port $PORT --host 127.0.0.1 --accounts 0 \
  --block-time 1 --mixed-mining --silent > "$L/anvil.log" 2>&1 &
echo $! > "$L/anvil.pid"
for _ in $(seq 1 60); do cast chain-id -r "$RPC" >/dev/null 2>&1 && break; sleep 1; done
[ "$(cast code "$(jq -r .registry deployments/31337.json)" -r "$RPC")" != "0x" ] || { echo "the detached chain lost the deployment"; exit 1; }
for a in "$IMPL" "$(jq -r .entryPoint deployments/31337-aa.json)" "$(jq -r .accountFactory deployments/31337-aa.json)" "$(jq -r .permit2 deployments/31337.json)"; do
  [ "$(cast code "$a" -r "$RPC")" != "0x" ] || { echo "the detached chain lost the code at $a"; exit 1; }
done
echo "local chain ready on $RPC (chain 31337, detached at block $(cast block-number -r "$RPC")): records in contracts/deployments/31337.json and 31337-aa.json"
