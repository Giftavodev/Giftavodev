#!/usr/bin/env bash
# Mainnet 4663. Creates the five multisigs the deploy needs (owner decision N-024): admin, treasury, operations, perks
# pool and settlement, each 2 of 3 of the three owners recorded by the key ceremony (admin-owner-1/2/3), from Safe's
# canonical 1.4.1 contracts (script/MakeSafes.s.sol runMainnet). Sent and paid by giftavo-mainnet-deployer (one hidden
# password prompt), which gets no power over any of them. Refuses without CONFIRM_MAINNET=4663. Deterministic: run
# again, it creates nothing new. Writes ~/.giftavo/safes-4663.txt and reads every multisig back from the chain.
#   Mac terminal: CONFIRM_MAINNET=4663 bash scripts/wallets/make-safes-mainnet.sh
set -euo pipefail
unset CAST_PASSWORD ETH_PASSWORD
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RPC="${MAINNET_SEND_RPC:-https://rpc.mainnet.chain.robinhood.com}"
BOOK="$HOME/.giftavo/keystore-addresses-mainnet.txt"
OUT="$HOME/.giftavo/safes-4663.txt"
[ "${CONFIRM_MAINNET:-}" = "4663" ] || { echo "STOPPED: CONFIRM_MAINNET=4663 is not set (the owner's yes for this step); nothing sent"; exit 1; }
[ "$(cast chain-id -r "$RPC")" = "4663" ] || { echo "STOPPED: the RPC is not mainnet 4663; nothing sent"; exit 1; }
get() { awk -v n="$1" '$1==n {print $2}' "$BOOK" 2>/dev/null | tail -1; }
O1=$(get admin-owner-1); O2=$(get admin-owner-2); O3=$(get admin-owner-3); DEP=$(get giftavo-mainnet-deployer)
for v in "$O1" "$O2" "$O3" "$DEP"; do [ -n "$v" ] || { echo "STOPPED: an owner or the deployer is missing in $BOOK (key ceremony boxes 2 and 5); nothing sent"; exit 1; }; done
ls "$HOME/.foundry/keystores/giftavo-mainnet-deployer" >/dev/null 2>&1 || { echo "STOPPED: no giftavo-mainnet-deployer keystore on this Mac; nothing sent"; exit 1; }
need=$(python3 -I -c "print(int(1.6e6 * 3 * $(cast gas-price -r "$RPC")))")
have=$(cast balance -r "$RPC" "$DEP")
[ "$have" -ge "$need" ] || { echo "STOPPED: giftavo-mainnet-deployer holds $(cast from-wei "$have") ETH; the five multisigs need about $(cast from-wei "$need"); nothing sent"; exit 1; }
echo "owners: $O1 $O2 $O3 (2 of 3); sent by giftavo-mainnet-deployer $DEP"
echo "== the five multisigs (password: giftavo-mainnet-deployer)"
cd "$ROOT/contracts"
out=$(forge script script/MakeSafes.s.sol:MakeSafes --sig "runMainnet(address[])" "[$O1,$O2,$O3]" --rpc-url "$RPC" \
  --account giftavo-mainnet-deployer --sender "$DEP" --broadcast --slow | tee /dev/stderr)
printf '%s\n' "$out" | sed -nE 's/^ *(admin|treasury|operations|perks-pool|settlement) multisig *(0x[0-9a-fA-F]{40}).*/\1-multisig \2/p' > "$OUT.new"
[ "$(wc -l < "$OUT.new" | tr -d ' ')" = "5" ] || { echo "STOPPED: could not read five multisig addresses from the output (kept in $OUT.new)"; exit 1; }
mv "$OUT.new" "$OUT"; chmod 600 "$OUT"
echo; echo "Read back from the chain:"
bad=0
lower() { tr '[:upper:]' '[:lower:]'; }
want=$(printf '%s\n' "$O1" "$O2" "$O3" | lower | sort | tr '\n' ' ')
while read -r name addr; do
  th=$(cast call -r "$RPC" "$addr" 'getThreshold()(uint256)')
  ow=$(cast call -r "$RPC" "$addr" 'getOwners()(address[])' | tr -d '[] ' | tr ',' '\n' | lower | sort | tr '\n' ' ')
  mark=ok; { [ "$th" = "2" ] && [ "$ow" = "$want" ]; } || { mark=WRONG; bad=1; }
  printf '  %-22s %s  %s of 3, owners %s\n' "$name" "$addr" "$th" "$( [ "$ow" = "$want" ] && echo "the three recorded" || echo "NOT the three recorded")"
  [ "$mark" = ok ] || echo "  ^ WRONG: stop and send this output"
done < "$OUT"
[ "$bad" = 0 ] && echo "all five: 2 of 3 of the three owners. Saved in $OUT" || exit 1
