#!/usr/bin/env bash
# Budget rehearsal of the testnet deploy, local only: proves the deploy fits packages/config/testnet-gas.json.
#   - anvil forks testnet 46630 on 127.0.0.1:9793 (reads only; nothing is ever sent to the real testnet)
#   - the 17 roles are anvil's public test accounts (the well-known "test ... junk" mnemonic), written to a throwaway
#     address book; every role starts at 0 ETH and giftavo-deployer at exactly the budget total
#   - every transaction pays 0.03 gwei per gas, the budget's assumed price (three times the measured 0.01 gwei)
#   - the steps are testnet.sh's: budget check, gas split (the real fund-split.sh), multisigs, $GFTV, deploy,
#     configure, F6 gift, check-deploy, flows F1 F2 F3 F7, F6 refund; then the paymaster with its deposit
# At the end it prints every role's balance and what the deployer has left. Outputs go to ~/.giftavo/evidence/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT=${BUDGET_PORT:-9793}; R="http://127.0.0.1:$PORT"   # not 9792: the live testnet stack uses it
. "$ROOT/scripts/lib/rpc.sh"
if [ -n "${TESTNET_READ_RPC:-}" ]; then UPSTREAM=$TESTNET_READ_RPC; else use_rpc_46630 "$ROOT"; UPSTREAM=$RPC; fi  # .env's private RPC first
EVID="$HOME/.giftavo/evidence/budget-rehearsal-46630-$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$EVID"
BUDGET="$ROOT/packages/config/testnet-gas.json"
PRICE=30000000   # 0.03 gwei
G=(--legacy --with-gas-price $PRICE)
MN="test test test test test test test test test test test junk"

lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1 && { echo "port $PORT is busy: stopped"; exit 1; }
for f in "$ROOT"/contracts/deployments/46630*.json; do [ "${f##*/}" = 46630-addresses.json ] && continue; [ -e "$f" ] && { echo "$f exists: this rehearsal would overwrite it: stopped"; exit 1; }; done
anvil --fork-url "$UPSTREAM" --host 127.0.0.1 --port $PORT --auto-impersonate --block-base-fee-per-gas 10000000 \
  --timeout 60000 --retries 10 --silent > >(redact > "$EVID/anvil.log") 2>&1 < /dev/null &
APID=$!
cleanup() {
  kill $APID 2>/dev/null || true
  cd "$ROOT/contracts"
  for f in deployments/46630*.json; do [ "${f##*/}" = 46630-addresses.json ] && continue; [ -e "$f" ] && mv "$f" "$EVID/"; done  # the committed public record stays
  for d in broadcast/*/46630 cache/*/46630; do [ -d "$d" ] && mkdir -p "$EVID/$(dirname "$d")" && mv "$d" "$EVID/$(dirname "$d")/"; done
  echo "outputs in $EVID"
}
trap cleanup EXIT
for _ in $(seq 1 60); do cast chain-id -r "$R" >/dev/null 2>&1 && break; sleep 1; done
[ "$(cast chain-id -r "$R")" = 46630 ] || { echo "the fork did not start"; exit 1; }
export ETH_RPC_TIMEOUT=300

# throwaway book: role i = anvil test account i
ROLES=(deployer admin-1 admin-2 admin-3 guardian-1 guardian-2 policy-signer guard-signer order-signer fulfilment-operator
  paymaster-signer relayer keeper-a keeper-b tester gftv-deployer bundler)
BOOK="$EVID/keystore-addresses.txt"; : > "$BOOK"
KEYS=(); ADDRS=()
for i in "${!ROLES[@]}"; do
  KEYS[$i]=$(cast wallet private-key --mnemonic "$MN" --mnemonic-index "$i")
  ADDRS[$i]=$(cast wallet address --private-key "${KEYS[$i]}")
  echo "giftavo-${ROLES[$i]} ${ADDRS[$i]}" >> "$BOOK"
  cast rpc -r "$R" anvil_setBalance "${ADDRS[$i]}" 0x0 >/dev/null
done
ix() { local i; for i in "${!ROLES[@]}"; do [ "${ROLES[$i]}" = "$1" ] && { echo "$i"; return; }; done; echo "no role $1" >&2; exit 1; }
a() { echo "${ADDRS[$(ix "$1")]}"; }
k() { echo "${KEYS[$(ix "$1")]}"; }
TOTAL=$(cd "$ROOT" && bun -e 'const b=require(process.argv[1]); const {parseEther}=require("viem"); let t=parseEther(b.deployerKeeps)+parseEther(b.paymasterDeposit); for (const v of Object.values(b.roles)) t+=parseEther(v); console.log(t.toString())' "$BUDGET")
step() { echo; echo "== $1"; }
# run <grep pattern for the lines to show> command...: stops the rehearsal if the step fails
run() {
  local pat=$1 out rc; shift
  out=$(mktemp); set +e; "$@" > "$out" 2>&1; rc=$?; set -e
  cat "$out" >> "$EVID/steps.log"
  grep -E "$pat" "$out" || true
  if [ "$rc" -ne 0 ] || grep -qE "script failed|^Error" "$out"; then echo "STEP FAILED (exit $rc):"; tail -15 "$out"; exit 1; fi
}

step "budget check with 0.0015 ETH too little (must say exactly 0.0015 missing)"
cast rpc -r "$R" anvil_setBalance "$(a deployer)" "$(cast to-hex $((TOTAL - 1500000000000000)))" >/dev/null
(cd "$ROOT" && bun scripts/wallets/budget-check.ts --rpc "$R" --book "$BOOK" | tail -1) || true
step "deployer set to exactly the budget total: $(cast from-wei "$TOTAL") ETH"
cast rpc -r "$R" anvil_setBalance "$(a deployer)" "$(cast to-hex "$TOTAL")" >/dev/null

step "1 gas split (scripts/wallets/fund-split.sh)"
run "MISSING|enough|nothing to send|needs|total sent" env GIFTAVO_REHEARSAL_RPC="$R" GIFTAVO_REHEARSAL_BOOK="$BOOK" bash "$ROOT/scripts/wallets/fund-split.sh"
cd "$ROOT/contracts"
step "2 multisigs"
run "multisig" forge script script/MakeSafes.s.sol:MakeSafes --sig "run(address[])" "[$(a admin-1),$(a admin-2),$(a admin-3)]" --rpc-url "$R" --private-key "$(k deployer)" --broadcast "${G[@]}"
out=$(tail -400 "$EVID/steps.log")
export ADMIN_SAFE=$(echo "$out" | awk '/admin multisig/{print $3}' | tail -1) TREASURY_SAFE=$(echo "$out" | awk '/treasury multisig/{print $3}' | tail -1) GFTV_SAFE=$(echo "$out" | awk '/gftv multisig/{print $3}' | tail -1)
step "3 \$GFTV and PerksLock (gftv-deployer)"
run "GFTV|PerksLock" forge script script/DeployGftv.s.sol:DeployGftv --rpc-url "$R" --private-key "$(k gftv-deployer)" --broadcast --slow "${G[@]}"
export PERKS_LOCK=$(python3 -I -c "import json;print(json.load(open('deployments/46630-gftv.json'))['perksLock'])")
export GUARDIAN_1=$(a guardian-1) GUARDIAN_2=$(a guardian-2) POLICY_SIGNER=$(a policy-signer) GUARD_SIGNER=$(a guard-signer) ORDER_SIGNER=$(a order-signer)
export FULFILMENT_OPERATOR=$(a fulfilment-operator) GIT_COMMIT=budget-rehearsal TESTNET_PRESET="${TESTNET_PRESET:-auto}"
step "4 deploy"
run "registry" forge script script/DeployTestnet.s.sol:DeployTestnet --rpc-url "$R" --private-key "$(k deployer)" --broadcast --slow "${G[@]}"
step "5 configure"
run "configuration" forge script script/ExecuteConfig.s.sol:ExecuteConfig --rpc-url "$R" --private-key "$(k deployer)" --broadcast --slow "${G[@]}"
step "6 flow setup, then the F6 gift alone"
run "phase 1" env PHASE=1 DEPLOYER="$(a deployer)" TESTER="$(a tester)" forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$R" --private-keys "$(k deployer)" --private-keys "$(k tester)" --broadcast --slow "${G[@]}"
# The real run's gap between forge reading the chain's clock and the F6 gift landing: forge reads block.timestamp
# before the password prompts, then reads slowly over the RPC (testnet run of 2026-12-18: 576 s). A local fork with test
# keys has no such gap, so it is made here: forge runs on the block before a clock jump of F6_SEND_DELAY seconds
# (--fork-block-number) and its transaction lands after the jump.
F6_SEND_DELAY=${F6_SEND_DELAY:-600}
lag_block() { # lag_block <rpc>: prints a block number, then moves the fork's clock F6_SEND_DELAY seconds past it
  local n; n=$(cast block-number -r "$1")
  cast rpc -r "$1" evm_increaseTime "$F6_SEND_DELAY" >/dev/null; cast rpc -r "$1" evm_mine >/dev/null
  echo "$n"
}
run "^ +F[0-9]" env PHASE=6 DEPLOYER="$(a deployer)" TESTER="$(a tester)" forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$R" --fork-block-number "$(lag_block "$R")" --private-keys "$(k tester)" --private-keys "$(k policy-signer)" --broadcast --slow "${G[@]}"
step "7 check-deploy"
run "check-deploy|FAIL" env DEPLOYER="$(a deployer)" forge script script/CheckDeploy.s.sol:CheckDeploy --rpc-url "$R"
step "9 flows F1 F2 F3 F7"
run "^ +F[0-9]" env PHASE=2 DEPLOYER="$(a deployer)" TESTER="$(a tester)" forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$R" --private-keys "$(k tester)" --private-keys "$(k policy-signer)" --broadcast --slow "${G[@]}"
step "10 F6 refund"
left=$(( $(python3 -I -c "import json;print(json.load(open('deployments/46630-f6.json'))['f6Expiry'])") - $(cast block -r "$R" latest -f timestamp) + 2 ))
if [ "$left" -gt 0 ]; then cast rpc -r "$R" evm_increaseTime "$left" >/dev/null; cast rpc -r "$R" evm_mine >/dev/null; fi
run "^ +F[0-9]" env PHASE=3 DEPLOYER="$(a deployer)" TESTER="$(a tester)" forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$R" --private-keys "$(k tester)" --broadcast --slow "${G[@]}"
step "paymaster with its deposit ($(jq -r .paymasterDeposit "$BUDGET") ETH)"
run "aymaster" env PAYMASTER_SIGNER="$(a paymaster-signer)" PAYMASTER_DEPOSIT="$(cast to-wei "$(jq -r .paymasterDeposit "$BUDGET")")" forge script script/DeployPaymaster.s.sol:DeployPaymaster --rpc-url "$R" --private-key "$(k deployer)" --broadcast --slow "${G[@]}"

step "balances after the whole deploy (budget in brackets)"
for r in "${ROLES[@]}"; do
  b=$(jq -r --arg r "$r" '.roles[$r] // empty' "$BUDGET")
  printf '  %-30s %s ETH%s\n' "giftavo-$r" "$(cast balance -r "$R" -e "$(a "$r")")" "${b:+  [$b]}"
done
echo "  the deployer started with $(cast from-wei "$TOTAL") ETH (it keeps $(jq -r .deployerKeeps "$BUDGET") for the deploy and $(jq -r .paymasterDeposit "$BUDGET") for the deposit)"
step "budget check after the deploy (--no-keep)"
(cd "$ROOT" && bun scripts/wallets/budget-check.ts --rpc "$R" --book "$BOOK" --no-keep | tail -1) || true
echo; echo "BUDGET REHEARSAL PASSED"
