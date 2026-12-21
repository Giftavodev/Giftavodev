#!/usr/bin/env bash
# Local rehearsal of scripts/testnet/pending-buy.sh against the LIVE testnet deployment, before the owner runs it at a
# real market open. Nothing is sent to the real testnet and no keystore is opened:
#   - anvil forks 46630 on 127.0.0.1:9793; the fork's clock is set to 150 s before the next open of the deployed
#     calendar (Sunday 23:00 UTC), as pending-buy.sh waits for
#   - as in rehearse-from-step6.sh: the fork's policySigner slot is set to anvil's first test key (a scratch copy of
#     contracts/ carries it), and anvil's second test key is the tester
#   - PHASE=1 posts fresh mock rounds; PHASE=8 makes the buy-at-open gift: it must be PENDING_BUY, the regime not LIVE,
#     and executeBuy refused (NotLive); after the open the regime is LIVE and executeBuy, sent as giftavo-keeper-a (the
#     keeper's own call, unlocked on the fork only), makes it OPEN; a second gift past its buy window is refused
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT=9793; R="http://127.0.0.1:$PORT"
. "$ROOT/scripts/lib/rpc.sh"
if [ -n "${TESTNET_READ_RPC:-}" ]; then UPSTREAM=$TESTNET_READ_RPC; else use_rpc_46630 "$ROOT"; UPSTREAM=$RPC; fi
BOOK="$HOME/.giftavo/keystore-addresses.txt"
EVID="$HOME/.giftavo/evidence/pending-buy-rehearsal-46630-$(date -u +%Y%m%d-%H%M%S)"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/giftavo-pb.XXXXXX")
mkdir -p "$EVID"
get() { awk -v n="giftavo-$1" '$1==n {print $2}' "$BOOK" | tail -1; }
DEP=$(get deployer); TESTER=$(get tester); KA=$(get keeper-a)
FLAKY=(--fork-retries 10 --fork-retry-backoff 2000 --compute-units-per-second 100 --skip-simulation)
PK=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcbd16a0e7c3e5ed79  # anvil's public test key 0: the policy signer
PADDR=$(cast wallet address --private-key $PK)
TK=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d  # anvil's public test key 1: the tester
TADDR=$(cast wallet address --private-key $TK)
OPEN=${PB_OPEN:-1797807600}   # Sunday 20 December 2026 23:00:00 UTC, the next open of the deployed 24/5 calendar

lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1 && { echo "port $PORT is busy: stopped"; exit 1; }
anvil --fork-url "$UPSTREAM" --host 127.0.0.1 --port $PORT --auto-impersonate --timeout 60000 --retries 10 \
  --silent > >(redact > "$EVID/anvil.log") 2>&1 < /dev/null &
APID=$!
cleanup() { kill $APID 2>/dev/null || true; mv "$WORK" "$EVID/work-copy" 2>/dev/null || true; echo "outputs in $EVID"; }
trap cleanup EXIT
for _ in $(seq 1 60); do cast chain-id -r "$R" >/dev/null 2>&1 && break; sleep 1; done
[ "$(cast chain-id -r "$R")" = 46630 ] || { echo "the fork did not start"; exit 1; }
export ETH_RPC_TIMEOUT=300
no() { echo "FAILED: $*"; exit 1; }

cp -Rc "$ROOT/contracts" "$WORK/contracts"
cd "$WORK/contracts"
rm -rf broadcast cache/*/46630 deployments/46630-pb.json
rec() { python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$@"; }
python3 -I - "$PADDR" <<'EOF'
import json, sys
p = 'deployments/46630.json'; d = json.load(open(p)); d['policySigner'] = sys.argv[1]; json.dump(d, open(p, 'w'), indent=2)
EOF
REG=$(rec deployments/46630.json registry); ESC=$(rec deployments/46630.json escrow); ROUTER=$(rec deployments/46630.json router)
NVDA=$(python3 -I -c "import json; print(json.load(open('deployments/46630.json'))['tokens'][1])")
cast rpc -r "$R" anvil_setStorageAt "$REG" "$(cast to-uint256 9)" "$(cast to-uint256 "$PADDR")" >/dev/null
[ "$(cast call -r "$R" "$REG" 'policySigner()(address)')" = "$PADDR" ] || no "could not set the fork's policy signer"
run() { # run <grep pattern> command...
  local pat=$1 out rc; shift
  out=$(mktemp); set +e; "$@" > "$out" 2>&1; rc=$?; set -e
  redact < "$out" >> "$EVID/steps.log"; grep -E "$pat" "$out" | redact || true
  if [ "$rc" -ne 0 ] || grep -qE "script failed|^Error" "$out"; then echo "STEP FAILED (exit $rc):"; tail -15 "$out" | redact; exit 1; fi
}
at() { cast rpc -r "$R" evm_setNextBlockTimestamp "$1" >/dev/null; cast rpc -r "$R" evm_mine >/dev/null; }
FC=(forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$R" "${FLAKY[@]}" --broadcast --slow)
STATE=(NONE PENDING_BUY OPEN CLAIMED CANCELLED REFUNDED)

echo "== the fork's clock: 10 minutes before the open ($(date -u -r "$OPEN" '+%a %H:%M UTC'))"
at $((OPEN - 600))
cast call -r "$R" "$REG" 'isOpen(address,uint256)(bool)' "$NVDA" "$(cast block -r "$R" latest -f timestamp)" | grep -q false || no "the market is open 10 minutes before the open"
echo "== --feeds: PHASE=1 (deployer and the test-key tester; fresh mock rounds)"
run "phase 1" env PHASE=1 DEPLOYER="$DEP" TESTER="$TADDR" "${FC[@]}" --unlocked --sender "$TADDR"
echo "== the gift, 150 s before the open: PHASE=8"
at $((OPEN - 150))
run "pending buy|market open" env PHASE=8 DEPLOYER="$DEP" TESTER="$TADDR" "${FC[@]}" --private-keys $TK --private-keys $PK
ID=$(rec deployments/46630-pb.json pb)
st=$(cast call -r "$R" "$ESC" 'giftState(uint256)(uint8)' "$ID"); echo "  gift $ID: ${STATE[$st]}"
[ "$st" = 1 ] || no "gift $ID is not PENDING_BUY"
echo "  regime before the open (0 LIVE, 1 HELD, 2 STALE): $(cast call -r "$R" "$ROUTER" 'regime(address)(uint8)' "$NVDA")"
if cast send -r "$R" --unlocked --from "$KA" "$ESC" 'executeBuy(uint256)' "$ID" >/dev/null 2>&1; then no "executeBuy ran before the open"; fi
echo "  executeBuy before the open: refused, as it must be"
echo "== 30 s after the open"
at $((OPEN + 30))
rg=$(cast call -r "$R" "$ROUTER" 'regime(address)(uint8)' "$NVDA"); echo "  regime: $rg (0 is LIVE)"; [ "$rg" = 0 ] || no "not LIVE after the open"
cast send -r "$R" --unlocked --from "$KA" "$ESC" 'executeBuy(uint256)' "$ID" > "$EVID/executeBuy.txt" 2>&1 || { redact < "$EVID/executeBuy.txt" | tail -5; no "executeBuy failed"; }
st=$(cast call -r "$R" "$ESC" 'giftState(uint256)(uint8)' "$ID"); echo "  gift $ID after executeBuy by giftavo-keeper-a: ${STATE[$st]}"
[ "$st" = 2 ] || no "gift $ID is not OPEN"
echo "  legs: $(cast call -r "$R" "$ESC" 'giftLegs(uint256)((address,uint256)[])' "$ID")"
echo "== a gift past its buy window is not bought"
run "pending buy" env PHASE=8 DEPLOYER="$DEP" TESTER="$TADDR" "${FC[@]}" --private-keys $TK --private-keys $PK
ID2=$(rec deployments/46630-pb.json pb); LIM=$(cast call -r "$R" "$ESC" 'executeBuyLimit()(uint256)' | awk '{print $1}')
at $(( $(cast block -r "$R" latest -f timestamp) + LIM + 1 ))
if cast send -r "$R" --unlocked --from "$KA" "$ESC" 'executeBuy(uint256)' "$ID2" >/dev/null 2>&1; then no "executeBuy ran after the window"; fi
echo "  gift $ID2: executeBuy $((LIM + 1)) s after creation refused (window $LIM s); it stays ${STATE[$(cast call -r "$R" "$ESC" 'giftState(uint256)(uint8)' "$ID2")]} until its expiry refund"
echo "PENDING-BUY REHEARSAL PASSED ON A FORK OF THE LIVE TESTNET"
