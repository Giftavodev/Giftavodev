#!/usr/bin/env bash
# Local rehearsal of testnet.sh steps 6 to 10 against the LIVE testnet deployment, before the owner runs
# FROM_STEP=6 for real. Nothing is sent to the real testnet and no keystore is opened:
#   - anvil forks 46630 at its latest block on 127.0.0.1:9793: the fork holds the contracts of steps 1 to 5 as deployed,
#     with their real balances, so the gas left is checked too
#   - step 6 runs as giftavo-deployer and giftavo-tester themselves (anvil unlocks them on the fork only), over the setup
#     already mined on the real testnet; forge cannot mix unlocked senders with a key that signs, so steps 6b to 10 use
#     anvil's second test key as the tester (it first gets step 6's setup too)
#   - the policy signer's key is not here: on the fork only, the registry's policySigner slot is set to anvil's first
#     test key, and a scratch copy of contracts/ carries that address in its record (the real record is not touched)
#   - forge runs with the same flags as testnet.sh (FLAKY), and the F6 record is checked on chain as step 6b does
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT=9793; R="http://127.0.0.1:$PORT"
. "$ROOT/scripts/lib/rpc.sh"
if [ -n "${TESTNET_READ_RPC:-}" ]; then UPSTREAM=$TESTNET_READ_RPC; else use_rpc_46630 "$ROOT"; UPSTREAM=$RPC; fi  # .env's private RPC first
BOOK="$HOME/.giftavo/keystore-addresses.txt"
EVID="$HOME/.giftavo/evidence/from-step6-rehearsal-46630-$(date -u +%Y%m%d-%H%M%S)"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/giftavo-step6.XXXXXX")
mkdir -p "$EVID"
get() { awk -v n="giftavo-$1" '$1==n {print $2}' "$BOOK" | tail -1; }
DEP=$(get deployer); TESTER=$(get tester)
FLAKY=(--fork-retries 10 --fork-retry-backoff 2000 --compute-units-per-second 100 --skip-simulation)
PK=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcbd16a0e7c3e5ed79  # anvil's public test key 0
PADDR=$(cast wallet address --private-key $PK)
TK=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d  # anvil's public test key 1: the tester in steps 6b to 10
TADDR=$(cast wallet address --private-key $TK)

lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1 && { echo "port $PORT is busy: stopped"; exit 1; }
anvil --fork-url "$UPSTREAM" --host 127.0.0.1 --port $PORT --auto-impersonate --timeout 60000 --retries 10 \
  --silent > >(redact > "$EVID/anvil.log") 2>&1 < /dev/null &
APID=$!
cleanup() { kill $APID 2>/dev/null || true; mv "$WORK" "$EVID/work-copy" 2>/dev/null || true; echo "outputs in $EVID"; }
trap cleanup EXIT
for _ in $(seq 1 60); do cast chain-id -r "$R" >/dev/null 2>&1 && break; sleep 1; done
[ "$(cast chain-id -r "$R")" = 46630 ] || { echo "the fork did not start"; exit 1; }
export ETH_RPC_TIMEOUT=300

# scratch copy of contracts/ (APFS clone), with the test policy signer in its record
cp -Rc "$ROOT/contracts" "$WORK/contracts"
cd "$WORK/contracts"
rm -rf broadcast cache/*/46630
run() { # run <grep pattern> command...: stop on failure
  local pat=$1 out rc; shift
  out=$(mktemp); set +e; "$@" > "$out" 2>&1; rc=$?; set -e
  cat "$out" >> "$EVID/steps.log"; grep -E "$pat" "$out" || true
  if [ "$rc" -ne 0 ] || grep -qE "script failed|^Error" "$out"; then echo "STEP FAILED (exit $rc):"; tail -15 "$out"; exit 1; fi
}
echo "== 7 check-deploy (first, on the live state as deployed: the fork's policy signer is changed next)"
run "check-deploy|FAIL" env DEPLOYER="$DEP" forge script script/CheckDeploy.s.sol:CheckDeploy --rpc-url "$R"
python3 -I - "$PADDR" <<'EOF'
import json, sys
p = 'deployments/46630.json'; d = json.load(open(p)); d['policySigner'] = sys.argv[1]; json.dump(d, open(p, 'w'), indent=2)
EOF
rec() { python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$@"; }
REG=$(rec deployments/46630.json registry); ESC=$(rec deployments/46630.json escrow)
cast rpc -r "$R" anvil_setStorageAt "$REG" "$(cast to-uint256 9)" "$(cast to-uint256 "$PADDR")" >/dev/null
[ "$(cast call -r "$R" "$REG" 'policySigner()(address)')" = "$PADDR" ] || { echo "could not set the fork's policy signer"; exit 1; }
B0=$(cast balance -r "$R" "$DEP"); T0=$(cast balance -r "$R" "$TESTER")
echo "live balances: giftavo-deployer $(cast from-wei "$B0") ETH, giftavo-tester $(cast from-wei "$T0") ETH"
echo "live state: nextGiftId $(cast call -r "$R" "$ESC" 'nextGiftId()(uint256)'); stale F6 record in the copy: $(cat deployments/46630-f6.json 2>/dev/null | tr -d ' \n' || echo none)"

f6_on_chain() {
  [ -f deployments/46630-f6.json ] || return 1
  local id; id=$(rec deployments/46630-f6.json f6)
  [ "$(cast call -r "$R" "$ESC" 'nextGiftId()(uint256)')" -gt "$id" ] || return 1
  [ "$(cast call -r "$R" "$ESC" 'giftSourceInfo(uint256)(uint8,address,address)' "$id" | sed -n 3p | tr 'A-F' 'a-f')" = "$(printf '%s' "$TESTER" | tr 'A-F' 'a-f')" ]
}
FC=(forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$R" "${FLAKY[@]}" --broadcast --slow)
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

echo; echo "== 6 setup (deployer and tester; run again over the setup already mined on the real testnet)"
run "phase 1" env PHASE=1 DEPLOYER="$DEP" TESTER="$TESTER" "${FC[@]}" --unlocked --sender "$TESTER"
echo "   the same setup for the fork's test-key tester (forge cannot sign with a key next to unlocked senders)"
run "phase 1" env PHASE=1 DEPLOYER="$DEP" TESTER="$TADDR" "${FC[@]}" --unlocked --sender "$TADDR"
cast rpc -r "$R" anvil_setBalance "$TADDR" "$(cast to-hex "$T0")" >/dev/null   # the real tester's gas, no more
TESTER=$TADDR
echo "== 6b the F6 gift"
if f6_on_chain; then echo "unexpected: the stale record names a real gift"; exit 1; fi
if [ -f deployments/46630-f6.json ]; then
  echo "  the stale record names no gift on chain: moved aside, as step 6b does"; mv deployments/46630-f6.json "$EVID/stale-46630-f6.json"
fi
echo "  control: the old 120 s margin with a send ${F6_SEND_DELAY} s after forge reads the clock must be refused (BadExpiry)"
N=$(lag_block "$R"); out=$(mktemp)
set +e; env PHASE=6 DEPLOYER="$DEP" TESTER="$TESTER" F6_MARGIN=120 "${FC[@]}" --fork-block-number "$N" --private-keys $TK --private-keys $PK > "$out" 2>&1; set -e
cat "$out" >> "$EVID/steps.log"
grep -q "0xf4ad9a1f" "$out" || { echo "CONTROL FAILED: the old margin was not refused"; tail -15 "$out"; exit 1; }
echo "  control: refused with BadExpiry (0xf4ad9a1f), as on the real chain"; rm -f deployments/46630-f6.json "$out"
echo "  the default margin, the same ${F6_SEND_DELAY} s gap"
N=$(lag_block "$R")
run "F6 gift" env PHASE=6 DEPLOYER="$DEP" TESTER="$TESTER" "${FC[@]}" --fork-block-number "$N" --private-keys $TK --private-keys $PK
f6_on_chain && echo "  F6 gift $(rec deployments/46630-f6.json f6) is on chain, sent by giftavo-tester" || { echo "F6 gift not on chain"; exit 1; }
echo "== 9 flows F1 F3 F2 F7"
run "^ +F[0-9]" env PHASE=2 DEPLOYER="$DEP" TESTER="$TESTER" "${FC[@]}" --private-keys $TK --private-keys $PK
echo "== 10 F6 refund"
left=$(( $(rec deployments/46630-f6.json f6Expiry) - $(cast block -r "$R" latest -f timestamp) + 2 ))
if [ "$left" -gt 0 ]; then echo "  F6 gift expires in $left s: jumping the fork's clock"; cast rpc -r "$R" evm_increaseTime "$left" >/dev/null; cast rpc -r "$R" evm_mine >/dev/null; fi
run "^ +F[0-9]" env PHASE=3 DEPLOYER="$DEP" TESTER="$TESTER" "${FC[@]}" --private-keys $TK
echo; echo "gas used on the fork: deployer $(cast from-wei $((B0 - $(cast balance -r "$R" "$DEP")))) ETH (left $(cast balance -r "$R" -e "$DEP")),"
echo "  tester $(cast from-wei $((T0 - $(cast balance -r "$R" "$TESTER")))) ETH (left $(cast balance -r "$R" -e "$TESTER"))"
echo "STEPS 6 TO 10 PASSED ON A FORK OF THE LIVE TESTNET"
