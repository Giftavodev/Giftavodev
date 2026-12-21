#!/usr/bin/env bash
# Testnet 46630 only. The whole Lane A testnet deploy in one run, it can be run again (each step skips what is done):
#   1 gas to every role (fund-split)   2 admin, treasury and $GFTV multisigs   3 $GFTV and PerksLock (own deployer)
#   4 contracts and mocks, first configuration scheduled on the timelock   5 run it at once (testnet delay 0 s), hand off
#   6 fresh mock feeds, test money and approvals, then the F6 gift alone with a short expiry   7 check-deploy
#   8 Sourcify verification
#   9 flow-check F1 F2 F3 F7   10 F6 refund (the gift expired during steps 7 to 9)   11 evidence
# The run never sits waiting on a clock: the testnet timelock delay is 0 s and the F6 gift expires while other steps run.
# Delay preset (SPEC_NOTES N-009): TESTNET_PRESET=auto (default; seconds, for this scripted run) or manual (a few minutes
# per delay, for testing by hand; with it the F6 refund is not waited for: the command to run it later is printed).
# RPC: GIFTAVO_RPC_46630 from .env when it is set (saved by scripts/keys/set-rpc.ts), else the public RPC; it is
# never printed. Passwords are asked by forge at hidden prompts, in this order:
#   deployer (gas), deployer (multisigs), gftv-deployer, deployer (deploy), deployer (configure),
#   deployer + tester (flow setup), tester + policy-signer (F6 gift), tester + policy-signer (F1), tester (F3),
#   tester + policy-signer (F2), tester (F7), tester (F6 refund)
# FROM_STEP=6, 9 or 10 starts at that step when the steps before it are done. Steps before it are only checked, read
# only: no password, nothing sent. From 9 or 10 that includes the F6 gift on chain, the tester's approvals, check-deploy
# (step 7) and the Sourcify results (step 8). From 9, if the mock feeds have gone stale since step 6 (F1's buy needs
# fresh ones), step 6's setup runs again first and asks deployer + tester.
# Each flow of step 9 is its own forge run, so a dropped read repeats only that flow; a flow already on chain is skipped.
# Public RPC errors (a dropped storage read, a stream error, a timeout) in steps 6, 9 and 10: forge retries its own
# reads (--fork-retries), reads more slowly, and skips the second simulation pass; if a step still fails and its output
# shows an RPC error (forge then often reports only "EvmError: Revert"), the step runs again, at most 3 times, asking
# the same passwords again; before each try it checks on chain whether the step already landed. Any other failure stops
# the run. The evidence folder is made at the start of every run; a FROM_STEP run copies the logs of the earlier runs
# of this deployment into it (earlier-runs/).
# A step that is already done asks nothing. Nothing here touches mainnet: the RPC is checked to be 46630.
# Address check, with the passwords typed anyway: every forge step sends and signs only as the addresses in
# ~/.giftavo/keystore-addresses.txt. If a password opens a keystore holding another address, forge refuses the step
# before sending anything, and this script stops with the keystore's name. The first time a keystore is proven (a mined
# transaction from it, or a signature made with it) the script prints "address check: ... matches".
set -euo pipefail
unset CAST_PASSWORD ETH_PASSWORD
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# RPC: GIFTAVO_RPC_46630 from .env when it is set and answers, else the public RPC (scripts/lib/rpc.sh); with a
# private RPC everything printed and logged goes through redact, so its URL (a key) is never shown
. "$ROOT/scripts/lib/rpc.sh"; use_rpc_46630 "$ROOT"
[ -z "$PRIV_RPC" ] || exec > >(redact) 2>&1
BOOK="$HOME/.giftavo/keystore-addresses.txt"
SAFES="$HOME/.giftavo/safes-46630.txt"
[ "$(cast chain-id -r "$RPC")" = "46630" ] || { echo "RPC is not testnet 46630: stopped"; exit 1; }
[ -f "$BOOK" ] || { echo "no $BOOK: create the keystores first"; exit 1; }
get() { awk -v n="giftavo-$1" '$1==n {print $2}' "$BOOK" | tail -1; }
while read -r n a; do
  [ -z "$n" ] && continue
  [ "$(cast to-check-sum-address "$a" 2>/dev/null)" = "$a" ] || { echo "$BOOK: $n $a is not a valid checksummed address: stopped"; exit 1; }
done < "$BOOK"
dups=$(awk '{print tolower($2)}' "$BOOK" | sort | uniq -d)
[ -z "$dups" ] || { echo "$BOOK lists the same address for two keystores ($dups): stopped"; exit 1; }
name_of() { awk -v a="$(printf '%s' "$1" | tr 'A-F' 'a-f')" 'tolower($2)==a {print $1}' "$BOOK" | tail -1; }
CHECKED=" "
proven() { # proven <address>: the first time, say the keystore matched the address file
  local n; n=$(name_of "$1")
  [ -n "$n" ] || return 0
  case "$CHECKED" in *" $n "*) return 0;; esac
  CHECKED="$CHECKED$n "
  echo "address check: $n opened at its password prompt is $(get "${n#giftavo-}"), as in keystore-addresses.txt" | tee -a "$EVID/address-checks.log"
}
mismatch() { # mismatch <output file> "<roles opened>": explain a refused signer, then stop
  local out=$1 opened=$2 line want got w g n r
  echo
  echo "================ STOPPED: KEYSTORE ADDRESS DOES NOT MATCH ================"
  line=$(grep -oE "No associated wallet for addresses: \[[^]]*\]\. Unlocked wallets: \[[^]]*\]" "$out" | tail -1 || true)
  if [ -n "$line" ]; then
    want=$(printf '%s' "$line" | sed -E 's/.*addresses: \[([^]]*)\].*/\1/' | tr ',' ' ')
    got=$(printf '%s' "$line" | sed -E 's/.*Unlocked wallets: \[([^]]*)\].*/\1/' | tr ',' ' ')
  else
    want=$(grep -oE "signer with address 0x[0-9a-fA-F]{40} is not available" "$out" | tail -1 | grep -oE "0x[0-9a-fA-F]{40}")
    got=""
  fi
  for w in $want; do
    n=""
    for r in $opened; do [ "$(printf '%s' "$(get "$r")" | tr 'A-F' 'a-f')" = "$(printf '%s' "$w" | tr 'A-F' 'a-f')" ] && n="giftavo-$r"; done
    [ -n "$n" ] || n=$(name_of "$w")
    echo "keystore-addresses.txt says $n is $(get "${n#giftavo-}"), but the keystore $n opened in this step holds a"
    echo "different address."
  done
  for g in $got; do n=$(name_of "$g"); echo "  the keystores opened in this step hold ${g}: ${n:-not in keystore-addresses.txt}"; done
  echo "Nothing was sent in this step: forge checks every signer before sending."
  echo "Check that each password went to the right prompt, and that keystore-addresses.txt is right; then run testnet.sh"
  echo "again (finished steps are skipped)."
  exit 1
}
keyed() { # keyed <log> <script file> "<keystores opened>" "<roles that only sign>" command...
  local name=$1 script=$2 opened=$3 signers=$4 out mark rc a r
  shift 4
  out=$(mktemp); mark=$(mktemp)
  set +e; "$@" 2>&1 | redact | tee "$out" | tee -a "$EVID/$name.log"; rc=${PIPESTATUS[0]}; set -e
  if [ "$rc" -ne 0 ]; then
    # forge opens no keystore at all, and says nothing, when a password prompt ends without input; a signature in the
    # script then fails with "no wallets available". Nothing is sent: forge stops before sending.
    # BadExpiry() from GiftEscrow: the F6 gift's expiry was under the escrow's minimum when it landed. forge reads the
    # block time before the password prompts, so a long pause at a prompt uses up the margin. Nothing was sent.
    if grep -q "0xf4ad9a1f" "$out"; then
      echo; echo "STOPPED: the escrow refused the gift's expiry (BadExpiry): more time passed between forge reading the"
      echo "chain's clock and the send than the margin allows (the password prompts count). Nothing was sent. Run the"
      echo "same command again and type the passwords without a long pause."
      exit "$rc"
    fi
    if grep -q "no wallets available" "$out"; then
      echo; echo "STOPPED: a password prompt in this step ended without a password, so forge opened no keystore."
      echo "Nothing was sent. Run the same command again and type each password at its prompt, then press Enter."
      exit "$rc"
    fi
    grep -qE "No associated wallet for addresses|signer with address .* is not available" "$out" && mismatch "$out" "$opened"
    if grep -q "Failed to decrypt keystore" "$out"; then
      echo; echo "STOPPED: a password did not open its keystore ($(grep -oE 'keystores/giftavo-[a-z0-9-]+' "$out" | tail -1 | sed 's|keystores/||')). Nothing was sent. Run testnet.sh again."
    fi
    exit "$rc"
  fi
  local rl="broadcast/$script/46630/run-latest.json"
  if [ -f "$rl" ] && [ "$rl" -nt "$mark" ]; then
    for a in $(python3 -I -c "import json,sys; print(' '.join(sorted({r['from'].lower() for r in json.load(open(sys.argv[1])).get('receipts', []) if r.get('from')})))" "$rl"); do proven "$a"; done
  fi
  for r in $signers; do proven "$(get "$r")"; done
  rm -f "$out" "$mark"
}
DEP=$(get deployer); GDEP=$(get gftv-deployer); TESTER=$(get tester)
for r in deployer gftv-deployer tester guardian-1 guardian-2 policy-signer order-signer fulfilment-operator; do
  [ -n "$(get "$r")" ] || { echo "no address for giftavo-$r in $BOOK"; exit 1; }
done
COMMIT=$(git -C "$ROOT" rev-parse --short HEAD)
EVID="$HOME/.giftavo/evidence/46630-$(date -u +%Y%m%d)-$COMMIT"
mkdir -p "$EVID"
echo "evidence folder: $EVID"
echo "This run opens 4 keystores at password prompts and checks each against keystore-addresses.txt: giftavo-deployer,"
echo "giftavo-gftv-deployer, giftavo-tester, giftavo-policy-signer. The other 12 are used only as addresses here."
log() { redact | tee -a "$EVID/$1.log"; }
FROM_STEP=${FROM_STEP:-1}
case "$FROM_STEP" in 1|6|9|10) ;; *) echo "FROM_STEP is 1, 6, 9 or 10"; exit 1;; esac
# forge against the public RPC: retry dropped reads, read more slowly, no second simulation pass
FLAKY=(--fork-retries 10 --fork-retry-backoff 2000 --compute-units-per-second 100 --skip-simulation)
RPC_ERR='sharedbackend|Failed to send/recv|error sending request|stream error|http2|timed out|[Tt]imeout|connection (reset|closed|refused)|Connection reset|502 Bad Gateway|503 Service|521|429 Too Many|rate limit|EOF while parsing|error decoding response'
# rpc_retry <step to start again from> <log> <script file> "<keystores opened>" "<roles that only sign>" command...:
# keyed, run again on RPC errors. DONE=<check> (read only): when it passes, the step is already on chain; it is asked
# before every try, so a transaction that landed before an RPC error is never sent twice.
rpc_retry() {
  local from=$1 name=$2 n rc before seg
  shift
  touch "$EVID/$name.log"
  for n in 1 2 3; do
    if [ -n "${DONE:-}" ] && "$DONE"; then echo "already on chain: nothing to send" | log "$name"; return 0; fi
    before=$(wc -c < "$EVID/$name.log" | tr -d ' ')
    set +e; (keyed "$@"); rc=$?; set -e
    [ "$rc" -eq 0 ] && return 0
    # this try's output in a file, then grep it (a grep -q at the end of a pipe made pipefail hide a match)
    seg=$(mktemp); tail -c +"$((before + 1))" "$EVID/$name.log" > "$seg"
    if grep -qE "$RPC_ERR" "$seg"; then
      rm -f "$seg"
      [ "$n" -lt 3 ] || break
      echo; echo "== the public RPC failed during this step (attempt $n of 3; forge's last line may say Revert): running"
      echo "   it again in 20 s. forge asks the same passwords again. Transactions already mined stay."
      sleep 20
    else
      rm -f "$seg"; exit "$rc"
    fi
  done
  if [ -n "${DONE:-}" ] && "$DONE"; then echo "already on chain: nothing to send" | log "$name"; return 0; fi
  echo "STOPPED: the public RPC kept failing in this step. Wait a few minutes, then run: FROM_STEP=$from bash scripts/deploy/testnet.sh"
  exit 1
}
has_code() { [ "$(cast code -r "$RPC" "$1" 2>/dev/null)" != "0x" ]; }
rec() { python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$@"; }
cd "$ROOT/contracts"
REC="deployments/46630.json"; GREC="deployments/46630-gftv.json"; FREC="deployments/46630-flows.json"
F6REC="deployments/46630-f6.json"
. "$ROOT/scripts/deploy/flow-checks.sh"  # gift_is, state_of, field, f6_on_chain, f6_refunded, f1_done .. f7_done
check_deploy() { # read only; stops unless check-deploy passes
  local out; out=$(mktemp)
  DEPLOYER=$DEP forge script script/CheckDeploy.s.sol:CheckDeploy --rpc-url "$RPC" "${FLAKY[@]}" > "$out" 2>&1 || true
  grep -E "^ +(ok|check-deploy)|FAIL|Error" "$out" | log 7-check-deploy
  grep -q "check-deploy: PASS" "$out" || { echo "STOPPED: check-deploy did not pass (log: $EVID/7-check-deploy.log)"; exit 1; }
  rm -f "$out"
}

# a FROM_STEP run: the logs of the earlier runs of this deployment (from its deploy run on) go into this evidence folder
if [ "$FROM_STEP" -gt 1 ] && [ -f "$REC" ]; then
  first=$(ls -d "$HOME/.giftavo/evidence/46630-"*"-$(rec "$REC" commit)" 2>/dev/null | head -1 || true)
  for d in "$HOME"/.giftavo/evidence/46630-2*; do
    [ -n "$first" ] && [ -d "$d" ] && [ "$d" != "$EVID" ] || continue
    [[ "$(basename "$d")" < "$(basename "$first")" ]] && continue
    mkdir -p "$EVID/earlier-runs/$(basename "$d")"
    rsync -a --exclude earlier-runs "$d/" "$EVID/earlier-runs/$(basename "$d")/"
  done
  [ -d "$EVID/earlier-runs" ] && echo "logs of earlier runs copied to $EVID/earlier-runs: $(ls "$EVID/earlier-runs" | tr '\n' ' ')"
fi

echo "== budget (packages/config/testnet-gas.json; no password, sends nothing)"
if [ -f "$REC" ] && has_code "$(rec "$REC" registry)"; then export FUND_SPLIT_NO_KEEP=1; NK=(--no-keep); else NK=(); fi
set +e; (cd "$ROOT" && bun scripts/wallets/budget-check.ts --rpc "$RPC" --book "$BOOK" ${NK[@]+"${NK[@]}"}) | log 0-budget; rc=${PIPESTATUS[0]}; set -e
[ "$rc" -eq 0 ] || { echo "STOPPED before anything started: nothing was sent and no password was asked."; exit "$rc"; }

if [ "$FROM_STEP" -ge 6 ]; then
  echo "== FROM_STEP=$FROM_STEP: steps 1 to 5 are not run; checking them on chain (read only)"
  for k in registry escrow timelock; do has_code "$(rec "$REC" $k)" || { echo "$k from $REC has no code on 46630: run without FROM_STEP"; exit 1; }; done
  has_code "$(rec "$GREC" gftv)" || { echo "\$GFTV from $GREC has no code on 46630: run without FROM_STEP"; exit 1; }
  echo "  registry $(rec "$REC" registry), escrow $(rec "$REC" escrow), \$GFTV $(rec "$GREC" gftv): deployed"
  FOUNDRY_PROFILE=v3 forge build >/dev/null && forge build >/dev/null && echo "built at commit $COMMIT" | log 0-build
  if [ "$FROM_STEP" -ge 9 ]; then
    echo "== FROM_STEP=$FROM_STEP: steps 6 to 8 are not run; checking them (read only)"
    f6_on_chain || { echo "STOPPED: no F6 gift on chain from step 6b. Run: FROM_STEP=6 bash scripts/deploy/testnet.sh"; exit 1; }
    echo "  F6 gift $(field "$F6REC" f6) is on chain, sent by giftavo-tester (expiry $(field "$F6REC" f6Expiry))" | log 6-flow-f6-gift
    P2=$(rec "$REC" permit2); USDG=$(rec "$REC" usdg)
    NVDA=$(python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))['tokens'][1])" "$REC")
    for t in "$USDG" "$NVDA"; do
      al=$(cast call -r "$RPC" "$t" 'allowance(address,address)(uint256)' "$TESTER" "$P2" | awk '{print $1}')
      python3 -I -c "import sys; sys.exit(0 if int(sys.argv[1]) >= 10**12 else 1)" "$al" \
        || { echo "STOPPED: giftavo-tester has not approved $t to Permit2 (step 6). Run: FROM_STEP=6 bash scripts/deploy/testnet.sh"; exit 1; }
    done
    echo "  giftavo-tester's approvals to Permit2 are in place" | log 6-flow-setup
    echo "== 7. check-deploy (read only)"
    check_deploy
    echo "== 8. Sourcify results (read only, nothing submitted)"
    set +e; bash "$ROOT/scripts/deploy/verify-sourcify.sh" --check 2>&1 | log 8-sourcify; rc=${PIPESTATUS[0]}; set -e
    [ "$rc" -eq 0 ] || { echo "STOPPED: not every contract is verified on Sourcify. Run: FROM_STEP=6 bash scripts/deploy/testnet.sh"; exit 1; }
  fi
else
echo "== 0. build"
FOUNDRY_PROFILE=v3 forge build >/dev/null && forge build >/dev/null && echo "built at commit $COMMIT" | log 0-build

echo "== 1. gas to every role"
keyed 1-fund-split FundSplit.s.sol "deployer" "" bash "$ROOT/scripts/wallets/fund-split.sh"

echo "== 2. multisigs"
keyed 2-safes MakeSafes.s.sol "deployer" "" bash "$ROOT/scripts/wallets/make-safes.sh"
msig() { awk -v n="$1-multisig" '$1==n {print $2}' "$SAFES" | tail -1; }
export ADMIN_SAFE=$(msig admin) TREASURY_SAFE=$(msig treasury) GFTV_SAFE=$(msig gftv)
for s in "$ADMIN_SAFE" "$TREASURY_SAFE" "$GFTV_SAFE"; do has_code "$s" || { echo "multisig $s missing"; exit 1; }; done

echo "== 3. \$GFTV and PerksLock (giftavo-gftv-deployer)"
if [ -f "$GREC" ] && has_code "$(rec "$GREC" gftv)"; then echo "already deployed: $(rec "$GREC" gftv)" | log 3-gftv
else
  keyed 3-gftv DeployGftv.s.sol "gftv-deployer" "" forge script script/DeployGftv.s.sol:DeployGftv --rpc-url "$RPC" \
    --account giftavo-gftv-deployer --sender "$GDEP" --broadcast --slow
fi
export PERKS_LOCK=$(rec "$GREC" perksLock)

echo "== 4. contracts and mocks (giftavo-deployer)"
export GUARDIAN_1=$(get guardian-1) GUARDIAN_2=$(get guardian-2) POLICY_SIGNER=$(get policy-signer)
export GUARD_SIGNER=$(get guard-signer) ORDER_SIGNER=$(get order-signer) FULFILMENT_OPERATOR=$(get fulfilment-operator) GIT_COMMIT=$COMMIT
export TESTNET_PRESET="${TESTNET_PRESET:-auto}"
case "$TESTNET_PRESET" in auto|manual) ;; *) echo "TESTNET_PRESET is auto or manual"; exit 1;; esac
echo "delay preset: $TESTNET_PRESET"
if [ -f "$REC" ] && has_code "$(rec "$REC" registry)"; then echo "already deployed: registry $(rec "$REC" registry)" | log 4-deploy
else
  keyed 4-deploy DeployTestnet.s.sol "deployer" "" forge script script/DeployTestnet.s.sol:DeployTestnet --rpc-url "$RPC" \
    --account giftavo-deployer --sender "$DEP" --broadcast --slow
fi

# the L2 block of the deploy, for the services' log scans (block.number in a script is the L1 estimate here)
bun "$ROOT/scripts/deploy/stamp-index-block.ts" 46630 2>&1 | log 4-deploy

echo "== 5. first configuration through the timelock (0 s on testnet), then hand-off"
keyed 5-configure ExecuteConfig.s.sol "deployer" "" forge script script/ExecuteConfig.s.sol:ExecuteConfig --rpc-url "$RPC" \
  --account giftavo-deployer --sender "$DEP" --broadcast --slow

fi

FLOWSETUP=(env PHASE=1 DEPLOYER="$DEP" TESTER="$TESTER" forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$RPC"
  "${FLAKY[@]}" --account giftavo-deployer --account giftavo-tester --sender "$TESTER" --broadcast --slow)
if [ "$FROM_STEP" -le 6 ]; then
echo "== 6. flow-check part 1: fresh mock feeds, test money, approvals"
rpc_retry 6 6-flow-setup FlowCheck.s.sol "deployer tester" "" "${FLOWSETUP[@]}"

echo "== 6b. the F6 gift, alone (expires a few minutes after it is made)"
if f6_on_chain; then echo "already made: F6 gift $(rec "$F6REC" f6), expiry $(rec "$F6REC" f6Expiry)" | log 6-flow-f6-gift
else
  # forge writes the record during its simulation, so a record left by a failed run names no real gift
  [ -f "$F6REC" ] && mv "$F6REC" "$EVID/46630-f6.not-on-chain-$(date -u +%H%M%S).json"
  DONE=f6_on_chain rpc_retry 6 6-flow-f6-gift FlowCheck.s.sol "tester policy-signer" "policy-signer" env PHASE=6 DEPLOYER="$DEP" TESTER="$TESTER" \
    forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$RPC" "${FLAKY[@]}" \
    --account giftavo-tester --account giftavo-policy-signer --sender "$TESTER" --broadcast --slow
  f6_on_chain || { [ -f "$F6REC" ] && mv "$F6REC" "$EVID/46630-f6.not-on-chain-$(date -u +%H%M%S).json"
    echo "STOPPED: the F6 gift is not on chain after step 6b. Run: FROM_STEP=6 bash scripts/deploy/testnet.sh"; exit 1; }
  echo "F6 gift $(rec "$F6REC" f6) is on chain" | log 6-flow-f6-gift
fi

echo "== 7. check-deploy"
check_deploy

echo "== 8. Sourcify"
bash "$ROOT/scripts/deploy/verify-sourcify.sh" 2>&1 | log 8-sourcify
fi

if [ "$FROM_STEP" -le 9 ]; then
echo "== 9. flow-check part 2: F1, F3, F2, F7, each its own run"
if ! f1_done; then
  # F1's buy needs the mock feeds fresh (live window 4500 s): if step 6 set them over 30 minutes ago, set them again
  now=$(cast block -r "$RPC" latest -f timestamp); oldest=$now
  for fd in $(python3 -I -c "import json,sys; print(' '.join(json.load(open(sys.argv[1]))['feeds']))" "$REC"); do
    u=$(cast call -r "$RPC" "$fd" 'latestRoundData()(uint80,int256,uint256,uint256,uint80)' | sed -n 4p | awk '{print $1}')
    [ "$u" -lt "$oldest" ] && oldest=$u
  done
  if [ $((now - oldest)) -gt 1800 ]; then
    echo "  the mock feeds were set $((now - oldest)) s ago: step 6's setup runs again first (giftavo-deployer, giftavo-tester)"
    rpc_retry 9 9-feeds FlowCheck.s.sol "deployer tester" "" "${FLOWSETUP[@]}"
  fi
fi
FC=(forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$RPC" "${FLAKY[@]}" --sender "$TESTER" --broadcast --slow)
TP=(--account giftavo-tester --account giftavo-policy-signer)
E=(env PHASE=2 DEPLOYER="$DEP" TESTER="$TESTER")
echo "-- F1 send with USDG (giftavo-tester, giftavo-policy-signer)"
DONE=f1_done rpc_retry 9 9-flow-f1 FlowCheck.s.sol "tester policy-signer" "policy-signer" "${E[@]}" FLOW=F1 "${FC[@]}" "${TP[@]}"
f1_done || { echo "STOPPED: the F1 gift is not on chain. Run: FROM_STEP=9 bash scripts/deploy/testnet.sh"; exit 1; }
echo "-- F3 claim (giftavo-tester)"
DONE=f3_done rpc_retry 9 9-flow-f3 FlowCheck.s.sol "tester" "" "${E[@]}" FLOW=F3 "${FC[@]}" --account giftavo-tester
f3_done || { echo "STOPPED: the F1 gift is not claimed. Run: FROM_STEP=9 bash scripts/deploy/testnet.sh"; exit 1; }
echo "-- F2 send stock already held (giftavo-tester, giftavo-policy-signer)"
DONE=f2_done rpc_retry 9 9-flow-f2 FlowCheck.s.sol "tester policy-signer" "policy-signer" "${E[@]}" FLOW=F2 "${FC[@]}" "${TP[@]}"
f2_done || { echo "STOPPED: the F2 gift is not on chain. Run: FROM_STEP=9 bash scripts/deploy/testnet.sh"; exit 1; }
echo "-- F7 cancel (giftavo-tester)"
DONE=f7_done rpc_retry 9 9-flow-f7 FlowCheck.s.sol "tester" "" "${E[@]}" FLOW=F7 "${FC[@]}" --account giftavo-tester
f7_done || { echo "STOPPED: the F2 gift is not cancelled. Run: FROM_STEP=9 bash scripts/deploy/testnet.sh"; exit 1; }
fi

echo "== 10. flow-check part 3: F6 refund"
F6CMD=(env PHASE=3 DEPLOYER="$DEP" TESTER="$TESTER" forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$RPC"
  "${FLAKY[@]}" --account giftavo-tester --sender "$TESTER" --broadcast --slow)
left=$(( $(rec "$F6REC" f6Expiry) - $(cast block -r "$RPC" latest -f timestamp) + 2 ))
if [ "$left" -gt 0 ] && [ "$(rec "$REC" preset)" = "manual" ]; then
  echo "manual preset: the F6 gift expires in $left s; not waiting. Later, run from $ROOT/contracts:" | log 10-flow-f6-refund
  printf ' %q' "${F6CMD[@]}" | log 10-flow-f6-refund; echo | log 10-flow-f6-refund
else
  # Steps 7 to 9 take minutes, usually past the automated gift's ~8 minute expiry. Only if the chain clock is still short
  # does this wait the seconds left (at most the 70 s minimum plus the 415 s margin) rather than fail.
  if [ "$left" -gt 0 ]; then echo "F6 gift expires in $left s"; sleep "$left"; fi
  DONE=f6_refunded rpc_retry 10 10-flow-f6-refund FlowCheck.s.sol "tester" "" "${F6CMD[@]}"
  f6_refunded || { echo "STOPPED: the F6 gift is not refunded. Run: FROM_STEP=10 bash scripts/deploy/testnet.sh"; exit 1; }
fi

echo "== 11. evidence"
for f in "$REC" "$GREC" "$FREC" "$F6REC"; do [ -f "$f" ] && cp "$f" "$EVID/"; done
for d in broadcast/*/46630; do mkdir -p "$EVID/$d" && cp "$d"/run-*.json "$EVID/$d/"; done
cat "$EVID"/6-flow-f6-gift.log "$EVID"/9-flow-f[0-9].log "$EVID"/10-flow-f6-refund.log 2>/dev/null | grep -E "^ +F[0-9]" > "$EVID/flows.txt" || true
cat "$EVID/flows.txt"
# from the log: each forge step runs in a subshell (rpc_retry), so the in-memory list does not reach this point
proved=$(awk '/^address check: /{print $3}' "$EVID/address-checks.log" 2>/dev/null | sort -u | tr '\n' ' ')
echo "Keystores proven against keystore-addresses.txt this run: ${proved:-none (no step opened a keystore)}"
echo "Evidence saved in $EVID"
ls "$EVID"
