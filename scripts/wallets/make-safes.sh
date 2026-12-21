#!/usr/bin/env bash
# Testnet 46630 only. Creates the admin, treasury and $GFTV multisigs (2-of-3 of giftavo-admin-1/2/3) from Safe's
# canonical 1.4.1 contracts, paid by giftavo-deployer (hidden password prompt), then reads them back.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
. "$ROOT/scripts/lib/rpc.sh"; use_rpc_46630 "$ROOT"   # GIFTAVO_RPC_46630 from .env, else the public RPC
[ -z "$PRIV_RPC" ] || exec > >(redact) 2>&1             # its URL (a key) never shows in the output
BOOK="$HOME/.giftavo/keystore-addresses.txt"
[ "$(cast chain-id -r "$RPC")" = "46630" ] || { echo "RPC is not testnet 46630: stopped"; exit 1; }
get() { awk -v n="giftavo-$1" '$1==n {print $2}' "$BOOK" | tail -1; }
A1=$(get admin-1); A2=$(get admin-2); A3=$(get admin-3); DEP=$(get deployer)
for v in "$A1" "$A2" "$A3" "$DEP"; do [ -n "$v" ] || { echo "missing an address in $BOOK"; exit 1; }; done
cd "$(dirname "$0")/../../contracts"
out=$(forge script script/MakeSafes.s.sol:MakeSafes --sig "run(address[])" "[$A1,$A2,$A3]" --rpc-url "$RPC" \
  --account giftavo-deployer --sender "$DEP" --broadcast | tee /dev/stderr)
mkdir -p "$HOME/.giftavo"
printf '%s\n' "$out" | sed -nE 's/^ *(admin|treasury|gftv) multisig *(0x[0-9a-fA-F]{40}).*/\1-multisig \2/p' > "$HOME/.giftavo/safes-46630.txt"
echo; echo "Read back from the chain:"
while read -r name addr; do
  printf '  %-18s %s threshold %s owners %s\n' "$name" "$addr" "$(cast call -r "$RPC" "$addr" 'getThreshold()(uint256)')" \
    "$(cast call -r "$RPC" "$addr" 'getOwners()(address[])')"
done < "$HOME/.giftavo/safes-46630.txt"
