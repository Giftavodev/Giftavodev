#!/usr/bin/env bash
# Testnet 46630: verifies every contract in contracts/deployments/46630.json and 46630-gftv.json on Sourcify (public,
# no account or key), then reads each result back from Sourcify's API. It can be run again.
# --check: only read the results back (sends nothing to Sourcify), and exit 1 unless every contract is verified.
set -uo pipefail
CHAIN=46630
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
. "$ROOT/scripts/lib/rpc.sh"; use_rpc_46630 "$ROOT"   # GIFTAVO_RPC_46630 from .env, else the public RPC
[ -z "$PRIV_RPC" ] || exec > >(redact) 2>&1             # its URL (a key) never shows in the output
cd "$ROOT/contracts"
REC="deployments/$CHAIN.json"; GREC="deployments/$CHAIN-gftv.json"
[ -f "$REC" ] || { echo "no $REC"; exit 1; }
one() { python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$@"; }
many() { python3 -I -c "import json,sys; print('\n'.join(json.load(open(sys.argv[1]))[sys.argv[2]]))" "$@"; }

list=()
add() { list+=("$1 $2"); }
add "$(one "$REC" timelock)" lib/openzeppelin-contracts/contracts/governance/TimelockController.sol:TimelockController
add "$(one "$REC" registry)" src/CanonicalStockRegistry.sol:CanonicalStockRegistry
add "$(one "$REC" router)" src/SwapRouter.sol:SwapRouter
add "$(one "$REC" fees)" src/FeeSchedule.sol:FeeSchedule
add "$(one "$REC" splitter)" src/FeeSplitter.sol:FeeSplitter
add "$(one "$REC" burner)" src/token/Burner.sol:Burner
add "$(one "$REC" escrow)" src/GiftEscrow.sol:GiftEscrow
add "$(one "$REC" redeemer)" src/CardRedeemer.sol:CardRedeemer
add "$(one "$REC" group)" src/GroupGift.sol:GroupGift
add "$(one "$REC" recurring)" src/RecurringGift.sol:RecurringGift
add "$(one "$REC" usdg)" test/mocks/MockUSDG.sol:MockUSDG
# a mock sequencer feed only on deployments that set one (deployment 3 sets none, as mainnet: N-018)
SEQ=$(one "$REC" sequencerFeed); [ "$SEQ" = 0x0000000000000000000000000000000000000000 ] || add "$SEQ" test/mocks/MockFeed.sol:MockFeed
while read -r a; do add "$a" test/mocks/MockStockToken.sol:MockStockToken; done < <(many "$REC" tokens)
while read -r a; do add "$a" test/mocks/MockFeed.sol:MockFeed; done < <(many "$REC" feeds)
AREC="deployments/$CHAIN-aa.json"
if [ -f "$AREC" ] && [ -n "$(python3 -I -c "import json,sys; print(json.load(open(sys.argv[1])).get('paymaster') or '')" "$AREC")" ]; then
  add "$(one "$AREC" paymaster)" aa06:VerifyingPaymaster   # built with FOUNDRY_PROFILE=aa06 (scripts/testnet/paymaster.sh)
fi
if [ -f "$GREC" ]; then
  add "$(one "$GREC" gftv)" src/token/GFTV.sol:GFTV
  add "$(one "$GREC" perksLock)" src/token/PerksLock.sol:PerksLock
fi

CHECK=0; [ "${1:-}" = "--check" ] && CHECK=1
[ "$CHECK" -eq 1 ] || for item in "${list[@]}"; do
  set -- $item
  echo "-- $2 at $1"
  case "$2" in
    aa06:*) FOUNDRY_PROFILE=aa06 forge verify-contract "$1" "${2#aa06:}" --verifier sourcify --chain "$CHAIN" --rpc-url "$RPC" --watch 2>&1 | tail -2;;
    *) forge verify-contract "$1" "$2" --verifier sourcify --chain "$CHAIN" --rpc-url "$RPC" --watch 2>&1 | tail -2;;
  esac
done

echo; echo "Sourcify results:"
ok=0; n=0
for item in "${list[@]}"; do
  set -- $item
  n=$((n + 1))
  m=$(curl -s "https://sourcify.dev/server/v2/contract/$CHAIN/$1" | python3 -I -c "import json,sys
try: print(json.load(sys.stdin).get('match') or 'none')
except Exception: print('none')")
  [ "$m" = "match" ] || [ "$m" = "exact_match" ] && ok=$((ok + 1))
  printf '  %-12s %s %s\n' "$m" "$1" "${2##*:}"
done
echo "verified $ok of $n"
[ "$CHECK" -eq 0 ] || [ "$ok" -eq "$n" ]
