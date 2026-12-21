#!/usr/bin/env bash
# UNUSED: the live pending-buy run was dropped by the owner (2026-12-18); kept for reference only.
# Testnet 46630 only. The pending-buy keeper, live, across a real market reopening: a small "buy at the open" gift
# made while the market is closed waits as PENDING_BUY, and a keeper runs executeBuy once the regime is LIVE.
# Nothing is changed in any contract or setting; the deployed calendar decides when the market opens (24/5 feeds:
# closed from Friday 21:00 UTC to Sunday 23:00 UTC, and on the listed holidays).
# The escrow allows executeBuy only within executeBuyLimit of the gift's creation (300 s with the manual preset), so the
# gift is made in the last minutes before an open:
#   1. bash scripts/testnet/pending-buy.sh --feeds   (deployer, tester) any time in the 60 minutes before the open:
#      fresh mock feed rounds (the mocks stand in for Chainlink's own rounds; LIVE needs one at most 4500 s old)
#   2. bash scripts/testnet/pending-buy.sh           (tester, policy-signer) started 3 to 20 minutes before the open:
#      it waits until 150 s before the open, then forge asks the two passwords and sends the gift
#   3. bash scripts/testnet/pending-buy.sh --check   (no password) any time after the open: read only
# The stack (keepers) must be running. RPC: GIFTAVO_RPC_46630 from .env, else the public RPC (scripts/lib/rpc.sh).
set -euo pipefail
unset CAST_PASSWORD ETH_PASSWORD
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
. "$ROOT/scripts/lib/rpc.sh"; use_rpc_46630 "$ROOT"
[ -z "$PRIV_RPC" ] || exec > >(redact) 2>&1
[ "$(cast chain-id -r "$RPC")" = "46630" ] || { echo "RPC is not testnet 46630: stopped"; exit 1; }
BOOK="$HOME/.giftavo/keystore-addresses.txt"
get() { awk -v n="giftavo-$1" '$1==n {print $2}' "$BOOK" | tail -1; }
name_of() { awk -v a="$(printf '%s' "$1" | tr 'A-F' 'a-f')" 'tolower($2)==a {print $1}' "$BOOK" | tail -1; }
rec() { python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$@"; }
cd "$ROOT/contracts"
REC=deployments/46630.json; PREC=deployments/46630-pb.json
ESC=$(rec $REC escrow); REG=$(rec $REC registry); ROUTER=$(rec $REC router)
NVDA=$(python3 -I -c "import json; print(json.load(open('$REC'))['tokens'][1])")
DEP=$(get deployer); TESTER=$(get tester)
EVID="$HOME/.giftavo/evidence/46630-$(date -u +%Y%m%d)-pending-buy"; mkdir -p "$EVID"
log() { redact | tee -a "$EVID/pending-buy.log"; }
FLAKY=(--fork-retries 10 --fork-retry-backoff 2000 --compute-units-per-second 100 --skip-simulation)
now() { cast block -r "$RPC" latest -f timestamp; }
is_open() { [ "$(cast call -r "$RPC" "$REG" 'isOpen(address,uint256)(bool)' "$NVDA" "$1")" = "true" ]; }
utc() { date -u -r "$1" '+%a %d %b %H:%M:%S UTC'; }
wat() { TZ=Africa/Lagos date -r "$1" '+%a %H:%M:%S WAT'; }
STATE=(NONE PENDING_BUY OPEN CLAIMED CANCELLED REFUNDED)

# next_open <from>: the first open second after <from> (checked hour by hour, then minute by minute), within 4 days
next_open() {
  local t=$(( $1 - $1 % 3600 + 3600 )) h m
  for h in $(seq 0 96); do
    if is_open $((t + h * 3600)); then
      local top=$((t + h * 3600))
      # back from the open hour a minute at a time (a holiday closure can end inside an hour)
      for m in $(seq 1 60); do is_open $((top - m * 60)) || { echo $((top - (m - 1) * 60)); return; }; done
      echo "$top"; return
    fi
  done
  echo 0
}

case "${1:-}" in
--feeds)
  echo "== fresh mock feed rounds, test money and approvals (giftavo-deployer, giftavo-tester)" | log
  env PHASE=1 DEPLOYER="$DEP" TESTER="$TESTER" forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$RPC" "${FLAKY[@]}" \
    --account giftavo-deployer --account giftavo-tester --sender "$TESTER" --broadcast --slow 2>&1 | log
  echo "feeds set at $(utc "$(now)"): LIVE after the open while they are under 4500 s old" | log
  ;;
--check)
  [ -f "$PREC" ] || { echo "no $PREC: the gift was not made"; exit 1; }
  id=$(rec $PREC pb)
  st=$(cast call -r "$RPC" "$ESC" 'giftState(uint256)(uint8)' "$id")
  limit=$(cast call -r "$RPC" "$ESC" 'executeBuyLimit()(uint256)' | awk '{print $1}')
  echo "== pending-buy check, gift $id: state ${STATE[$st]}" | log
  if [ "$st" = 2 ] || [ "$st" = 3 ]; then
    # BuyExecuted for this gift, searched from the gift's block in steps of 5000 blocks (provider log limits)
    from=""; b0=$(rec $PREC pbBlock)
    for k in $(seq 0 9); do
      from=$(cast logs -r "$RPC" --address "$ESC" --from-block $((b0 + k * 5000)) --to-block $((b0 + k * 5000 + 4999)) \
        'BuyExecuted(uint256)' "$(cast to-uint256 "$id")" --json 2>/dev/null \
        | python3 -I -c "import json,sys; l=json.load(sys.stdin); print(l[-1]['transactionHash'] if l else '')" || true)
      [ -n "$from" ] && break
    done
    if [ -n "$from" ]; then
      who=$(cast tx -r "$RPC" "$from" from)
      echo "PASS: executeBuy ran in tx $from, sent by $(name_of "$who") ($who)" | log
      echo "legs now: $(cast call -r "$RPC" "$ESC" 'giftLegs(uint256)((address,uint256)[])' "$id")" | log
    else
      echo "the gift is ${STATE[$st]} but no BuyExecuted event was found" | log; exit 1
    fi
  elif [ "$st" = 1 ]; then
    echo "still PENDING_BUY. market open now: $(is_open "$(now)" && echo yes || echo no); regime (0 LIVE, 1 HELD, 2 STALE): $(cast call -r "$RPC" "$ROUTER" 'regime(address)(uint8)' "$NVDA")" | log
    echo "if the buy window ($limit s after creation) has passed, the USDG stays held until the gift's expiry refund" | log
    exit 1
  else
    echo "the gift ended as ${STATE[$st]}, without a buy" | log; exit 1
  fi
  ;;
"")
  limit=$(cast call -r "$RPC" "$ESC" 'executeBuyLimit()(uint256)' | awk '{print $1}')
  t=$(now)
  if is_open "$t"; then
    echo "The market is open now. Run this 3 to 20 minutes before it opens again. Next open after now: see the calendar"
    echo "(24/5: Sunday 23:00 UTC, Monday 00:00 WAT)."; exit 1
  fi
  open=$(next_open "$t")
  [ "$open" -gt 0 ] || { echo "no open within 4 days: stopped"; exit 1; }
  send=$((open - 150))
  echo "== next open: $(utc "$open") ($(wat "$open")); buy window ${limit} s from the gift's creation" | log
  if [ $((open - t)) -gt 1200 ]; then
    echo "too early: start this between $(utc $((open - 1200))) and $(utc $((open - 180))) ($(wat $((open - 1200))) to $(wat $((open - 180))))"
    exit 1
  fi
  [ $((open - t)) -ge 120 ] || { echo "too late for this open (under 2 minutes left): wait for the next one"; exit 1; }
  [ "$limit" -gt 200 ] || { echo "executeBuyLimit is $limit s: too short for a gift made before the open"; exit 1; }
  while [ "$(now)" -lt "$send" ]; do
    printf '\r  waiting: forge starts at %s, in %4d s ' "$(utc "$send")" $((send - $(now))); sleep 10
  done; echo
  [ -f "$PREC" ] && mv "$PREC" "$EVID/46630-pb.earlier-$(date -u +%H%M%S).json"
  echo "== the buy-at-open gift (giftavo-tester, giftavo-policy-signer): type both passwords now" | log
  env PHASE=8 DEPLOYER="$DEP" TESTER="$TESTER" forge script script/FlowCheck.s.sol:FlowCheck --rpc-url "$RPC" "${FLAKY[@]}" \
    --account giftavo-tester --account giftavo-policy-signer --sender "$TESTER" --broadcast --slow 2>&1 | log
  id=$(rec $PREC pb)
  st=$(cast call -r "$RPC" "$ESC" 'giftState(uint256)(uint8)' "$id")
  [ "$st" = 1 ] || { echo "STOPPED: gift $id is ${STATE[$st]}, not PENDING_BUY" | log; exit 1; }
  blk=$(cast tx -r "$RPC" "$(python3 -I -c "import json; d=json.load(open('broadcast/FlowCheck.s.sol/46630/run-latest.json')); print(d['receipts'][-1]['transactionHash'])")" blockNumber)
  made=$(cast block -r "$RPC" "$blk" -f timestamp)
  python3 -I - "$PREC" "$blk" <<'PY'
import json, sys
p = sys.argv[1]; d = json.load(open(p)); d["pbBlock"] = int(sys.argv[2]); json.dump(d, open(p, "w"), indent=2)
PY
  echo "gift $id is PENDING_BUY, made at $(utc "$made"), market open then: $(is_open "$made" && echo yes || echo no)" | log
  echo "a keeper should buy it after $(utc "$open") and before $(utc $((made + limit))) ($(wat $((made + limit))))" | log
  cp "$PREC" "$EVID/"
  echo "Then run: bash scripts/testnet/pending-buy.sh --check" | log
  ;;
*) echo "usage: pending-buy.sh [--feeds | --check]"; exit 1;;
esac
