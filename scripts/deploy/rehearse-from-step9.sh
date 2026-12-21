#!/usr/bin/env bash
# Local rehearsal of testnet.sh FROM_STEP=9 (steps 9 and 10) against the LIVE testnet deployment, before the owner runs
# it for real. Nothing is sent to the real testnet and no keystore is opened:
#   - anvil forks 46630 at its latest block on 127.0.0.1:9793: the contracts of steps 1 to 5, the setup of step 6 and the
#     real F6 gift of step 6b, with their real balances
#   - the read-only checks testnet.sh makes for FROM_STEP=9 run first, on the unaltered state, with the same code
#     (flow-checks.sh): F6 gift on chain, the tester's approvals, check-deploy, the Sourcify results
#   - the policy signer's key is not here: on the fork only, the registry's policySigner slot is set to anvil's first
#     test key, and a scratch copy of contracts/ carries that address in its record (the real records are not touched);
#     forge cannot mix unlocked senders with a key that signs, so the flows use anvil's second test key as the tester
#     (step 6's setup is run for it first, with the real deployer unlocked: that also refreshes the feeds, as step 9 does
#     on the real testnet when they are older than 30 minutes)
#   - F1, F3, F2 and F7 each run as their own forge run with the flags of testnet.sh, then each is checked on chain with
#     the same done checks testnet.sh uses to skip a flow already on chain
#   - step 10 refunds the real F6 gift on the fork
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT=9793; RPC="http://127.0.0.1:$PORT"
. "$ROOT/scripts/lib/rpc.sh"
if [ -n "${TESTNET_READ_RPC:-}" ]; then UPSTREAM=$TESTNET_READ_RPC; else use_rpc_46630 "$ROOT"; UPSTREAM=$RPC; fi  # .env's private RPC first
BOOK="$HOME/.giftavo/keystore-addresses.txt"
EVID="$HOME/.giftavo/evidence/from-step9-rehearsal-46630-$(date -u +%Y%m%d-%H%M%S)"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/giftavo-step9.XXXXXX")
mkdir -p "$EVID"
get() { awk -v n="giftavo-$1" '$1==n {print $2}' "$BOOK" | tail -1; }
DEP=$(get deployer); REAL_TESTER=$(get tester); TESTER=$REAL_TESTER
FLAKY=(--fork-retries 10 --fork-retry-backoff 2000 --compute-units-per-second 100 --skip-simulation)
PK=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcbd16a0e7c3e5ed79  # anvil's public test key 0: the policy signer
PADDR=$(cast wallet address --private-key $PK)
TK=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d  # anvil's public test key 1: the tester
TADDR=$(cast wallet address --private-key $TK)

lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1 && { echo "port $PORT is busy: stopped"; exit 1; }
anvil --fork-url "$UPSTREAM" --host 127.0.0.1 --port $PORT --auto-impersonate --timeout 60000 --retries 10 \
  --silent > >(redact > "$EVID/anvil.log") 2>&1 < /dev/null &
APID=$!
cleanup() { kill $APID 2>/dev/null || true; mv "$WORK" "$EVID/work-copy" 2>/dev/null || true; echo "outputs in $EVID"; }
trap cleanup EXIT
for _ in $(seq 1 60); do cast chain-id -r "$RPC" >/dev/null 2>&1 && break; sleep 1; done
[ "$(cast chain-id -r "$RPC")" = 46630 ] || { echo "the fork did not start"; exit 1; }
export ETH_RPC_TIMEOUT=300

cp -Rc "$ROOT/contracts" "$WORK/contracts"
cd "$WORK/contracts"
rm -rf broadcast cache/*/46630 deployments/46630-flows.json
rec() { python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$@"; }
REC="deployments/46630.json"; FREC="deployments/46630-flows.json"; F6REC="deployments/46630-f6.json"
. "$ROOT/scripts/deploy/flow-checks.sh"
run() { # run <grep pattern> command...: stop on failure
  local pat=$1 out rc; shift
  out=$(mktemp); set +e; "$@" > "$out" 2>&1; rc=$?; set -e
  cat "$out" >> "$EVID/steps.log"; grep -E "$pat" "$out" || true
  if [ "$rc" -ne 0 ] || grep -qE "script failed|^Error" "$out"; then echo "STEP FAILED (exit $rc):"; tail -15 "$out"; exit 1; fi
}
ok() { echo "  ok: $*"; }
no() { echo "  FAILED: $*"; exit 1; }

echo "== FROM_STEP=9 read-only checks, on the live state as forked (giftavo-tester is the real one here)"
f6_on_chain && ok "F6 gift $(field "$F6REC" f6) on chain, sent by giftavo-tester" || no "F6 gift not on chain"
f6_refunded && no "the F6 gift is already refunded" || ok "F6 gift not refunded yet (state $(state_of "$(field "$F6REC" f6)"))"
f1_done && no "F1 shows done with no flows record" || ok "no F1 yet"
P2=$(rec "$REC" permit2); USDG=$(rec "$REC" usdg)
NVDA=$(python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))['tokens'][1])" "$REC")
for t in "$USDG" "$NVDA"; do
  al=$(cast call -r "$RPC" "$t" 'allowance(address,address)(uint256)' "$TESTER" "$P2" | awk '{print $1}')
  python3 -I -c "import sys; sys.exit(0 if int(sys.argv[1]) >= 10**12 else 1)" "$al" && ok "approval of $t to Permit2" || no "approval of $t"
done
run "check-deploy" env DEPLOYER="$DEP" forge script script/CheckDeploy.s.sol:CheckDeploy --rpc-url "$RPC" "${FLAKY[@]}"
grep -q "check-deploy: PASS" "$EVID/steps.log" || no "check-deploy did not pass"
bash "$ROOT/scripts/deploy/verify-sourcify.sh" --check > "$EVID/sourcify.log" 2>&1 && ok "Sourcify: $(tail -1 "$EVID/sourcify.log")" || { tail -3 "$EVID/sourcify.log"; no "Sourcify check"; }
now=$(cast block -r "$RPC" latest -f timestamp); oldest=$now
for fd in $(python3 -I -c "import json,sys; print(' '.join(json.load(open(sys.argv[1]))['feeds']))" "$REC"); do
  u=$(cast call -r "$RPC" "$fd" 'latestRoundData()(uint80,int256,uint256,uint256,uint80)' | sed -n 4p | awk '{print $1}')
  [ "$u" -lt "$oldest" ] && oldest=$u
done
echo "  mock feeds set $((now - oldest)) s ago on the live testnet: the real run sets them again first if over 1800 s"

python3 -I - "$PADDR" <<'EOF'
import json, sys
p = 'deployments/46630.json'; d = json.load(open(p)); d['policySigner'] = sys.argv[1]; json.dump(d, open(p, 'w'), indent=2)
EOF
REG=$(rec "$REC" registry)
cast rpc -r "$RPC" anvil_setStorageAt "$REG" "$(cast to-uint256 9)" "$(cast to-uint256 "$PADDR")" >/dev/null
[ "$(cast call -r "$RPC" "$REG" 'policySigner()(address)')" = "$PADDR" ] || no "could not set the fork's policy signer"
T0=$(cast balance -r "$RPC" "$REAL_TESTER")
echo; echo "== step 6 setup for the fork's test-key tester (deployer unlocked; refreshes the feeds too)"
run "phase 1" env PHASE=1 DEPLOYER="$DEP" TESTER="$TADDR" forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$RPC" \
  "${FLAKY[@]}" --broadcast --slow --unlocked --sender "$TADDR"
cast rpc -r "$RPC" anvil_setBalance "$TADDR" "$(cast to-hex "$T0")" >/dev/null   # the real tester's gas, no more
TESTER=$TADDR
FC=(forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$RPC" "${FLAKY[@]}" --sender "$TADDR" --broadcast --slow)
E=(env PHASE=2 DEPLOYER="$DEP" TESTER="$TADDR")
echo "== 9 F1, F3, F2, F7, each its own run"
run "^ +F1" "${E[@]}" FLOW=F1 "${FC[@]}" --private-keys $TK --private-keys $PK; f1_done && ok "F1 on chain" || no "F1"
f3_done && no "F3 done before F3 ran" || true
f1_done && ok "F1's done check passes now: testnet.sh skips F1 on a retry or a later FROM_STEP=9 run"
run "^ +F3" "${E[@]}" FLOW=F3 "${FC[@]}" --private-keys $TK; f3_done && ok "F3 claimed on chain" || no "F3"
run "^ +F2" "${E[@]}" FLOW=F2 "${FC[@]}" --private-keys $TK --private-keys $PK; f2_done && ok "F2 on chain" || no "F2"
run "^ +F7" "${E[@]}" FLOW=F7 "${FC[@]}" --private-keys $TK; f7_done && ok "F7 cancelled on chain" || no "F7"
echo "== 10 F6 refund (the real F6 gift, sent by the real giftavo-tester; anyone may call the refund)"
left=$(( $(rec "$F6REC" f6Expiry) - $(cast block -r "$RPC" latest -f timestamp) + 2 ))
if [ "$left" -gt 0 ]; then echo "  F6 gift expires in $left s: jumping the fork's clock"; cast rpc -r "$RPC" evm_increaseTime "$left" >/dev/null; cast rpc -r "$RPC" evm_mine >/dev/null; fi
run "^ +F6" env PHASE=3 DEPLOYER="$DEP" TESTER="$TADDR" "${FC[@]}" --private-keys $TK
TESTER=$REAL_TESTER; f6_refunded && ok "F6 refunded on chain" || no "F6 refund"
echo; echo "tester gas used on the fork for steps 9 and 10: $(cast from-wei $((T0 - $(cast balance -r "$RPC" "$TADDR")))) ETH (the real tester holds $(cast from-wei "$T0"))"
echo "STEPS 9 AND 10 PASSED ON A FORK OF THE LIVE TESTNET"
