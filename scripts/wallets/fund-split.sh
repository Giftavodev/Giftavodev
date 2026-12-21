#!/usr/bin/env bash
# Testnet 46630 only. Sends gas from giftavo-deployer to every gas-using role, each to its amount in packages/config/testnet-gas.json.
# Asks for the deployer's keystore password at a hidden prompt. Usage: fund-split.sh [--dry]
# First it checks the budget with no password (scripts/wallets/budget-check.ts): if giftavo-deployer holds too little it
# stops and says the exact amount still missing; if every role already holds its amount it sends nothing.
# Rehearsal only: GIFTAVO_REHEARSAL_RPC=http://127.0.0.1:<port> (a local fork of 46630 started with --auto-impersonate)
# and GIFTAVO_REHEARSAL_BOOK; then no keystore is opened (--unlocked).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
. "$ROOT/scripts/lib/rpc.sh"; use_rpc_46630 "$ROOT"   # GIFTAVO_RPC_46630 from .env, else the public RPC
[ -z "$PRIV_RPC" ] || exec > >(redact) 2>&1             # its URL (a key) never shows in the output
BOOK="$HOME/.giftavo/keystore-addresses.txt"
SIGN=(--account giftavo-deployer)
if [ -n "${GIFTAVO_REHEARSAL_RPC:-}" ]; then
  case "$GIFTAVO_REHEARSAL_RPC" in http://127.0.0.1:*) ;; *) echo "GIFTAVO_REHEARSAL_RPC must be http://127.0.0.1:<port>"; exit 1;; esac
  RPC=$GIFTAVO_REHEARSAL_RPC; BOOK=${GIFTAVO_REHEARSAL_BOOK:?set GIFTAVO_REHEARSAL_BOOK}; SIGN=(--unlocked)
fi
BUDGET="$ROOT/packages/config/testnet-gas.json"
[ "$(cast chain-id -r "$RPC")" = "46630" ] || { echo "RPC is not testnet 46630: stopped"; exit 1; }
[ -f "$BOOK" ] || { echo "no $BOOK: create the keystores first"; exit 1; }
# FUND_SPLIT_NO_KEEP=1 (set by testnet.sh once the contracts are deployed): the deployer keeps nothing back any more
NOKEEP=(); [ "${FUND_SPLIT_NO_KEEP:-}" = 1 ] && NOKEEP=(--no-keep)
set +e; (cd "$ROOT" && bun scripts/wallets/budget-check.ts --rpc "$RPC" --book "$BOOK" ${NOKEEP[@]+"${NOKEEP[@]}"}); rc=$?; set -e
[ "$rc" -eq 0 ] || exit "$rc"
(cd "$ROOT" && bun scripts/wallets/budget-check.ts --rpc "$RPC" --book "$BOOK" --quiet ${NOKEEP[@]+"${NOKEEP[@]}"}) | grep -q "nothing to send" && exit 0
# every amount comes from packages/config/testnet-gas.json (the same file sets the keepers' alert targets)
GAS=($(jq -r '.roles | keys_unsorted[]' "$BUDGET"))
addrs=(); amounts=(); names=()
for r in "${GAS[@]}"; do
  a=$(awk -v n="giftavo-$r" '$1==n {print $2}' "$BOOK" | tail -1)
  [ -n "$a" ] || { echo "no address for giftavo-$r in $BOOK"; exit 1; }
  addrs+=("$a"); names+=("$r"); amounts+=("$(cast to-wei "$(jq -r --arg r "$r" '.roles[$r]' "$BUDGET")")")
done
DEP=$(awk '$1=="giftavo-deployer" {print $2}' "$BOOK" | tail -1)
[ -n "$DEP" ] || { echo "no deployer address in $BOOK"; exit 1; }
list="[$(IFS=,; echo "${addrs[*]}")]"
targets="[$(IFS=,; echo "${amounts[*]}")]"
# the deployer keeps its own gas plus the paymaster deposit it sends later
keep=$(( $(cast to-wei "$(jq -r .deployerKeeps "$BUDGET")") + $(cast to-wei "$(jq -r .paymasterDeposit "$BUDGET")") ))
[ "${FUND_SPLIT_NO_KEEP:-}" = 1 ] && keep=0
echo "deployer $DEP balance: $(cast balance -r "$RPC" -e "$DEP") ETH"
cd "$(dirname "$0")/../../contracts"
if [ "${1:-}" = "--dry" ]; then
  forge script script/FundSplit.s.sol:FundSplit --sig "run(address[],uint256[],uint256)" "$list" "$targets" "$keep" --rpc-url "$RPC" --sender "$DEP"
else
  forge script script/FundSplit.s.sol:FundSplit --sig "run(address[],uint256[],uint256)" "$list" "$targets" "$keep" --rpc-url "$RPC" "${SIGN[@]}" --sender "$DEP" --broadcast
fi
echo; echo "Balances now:"
for i in "${!names[@]}"; do printf '  %-30s %s ETH\n' "giftavo-${names[$i]}" "$(cast balance -r "$RPC" -e "${addrs[$i]}")"; done
