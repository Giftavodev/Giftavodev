#!/usr/bin/env bash
# Creates the Giftavo keystores at hidden password prompts, one per role, in ~/.foundry/keystores.
# Never overwrites: a name that already exists is skipped. Never prints a key. Touches no other keystore.
# Add-one option: `make-keystores.sh --add <role>` creates only that one keystore, for a role outside the main 16:
#   bundler   the self-hosted bundler's executor key on testnet (scripts/bundler/testnet.ts)
set -euo pipefail
unset CAST_PASSWORD ETH_PASSWORD
DIR="$HOME/.foundry/keystores"
mkdir -p "$DIR" "$HOME/.giftavo"
BOOK="$HOME/.giftavo/keystore-addresses.txt"   # public addresses only
touch "$BOOK"
ROLES=(deployer admin-1 admin-2 admin-3 guardian-1 guardian-2 policy-signer guard-signer order-signer
  fulfilment-operator paymaster-signer relayer keeper-a keeper-b tester gftv-deployer)
ADD_ONE=(bundler)
if [ "${1:-}" = "--add" ]; then
  want="${2:-}"
  ok=0
  for r in "${ADD_ONE[@]}"; do [ "$r" = "$want" ] && ok=1; done
  [ "$ok" = 1 ] || { echo "--add takes one of: ${ADD_ONE[*]}"; exit 1; }
  ROLES=("$want")
elif [ -n "${1:-}" ]; then
  echo "usage: make-keystores.sh            (the 16 roles)"
  echo "       make-keystores.sh --add bundler"
  exit 1
fi
n=0
for r in "${ROLES[@]}"; do
  n=$((n + 1))
  name="giftavo-$r"
  if [ -e "$DIR/$name" ]; then
    echo "[$n/${#ROLES[@]}] $name already exists: skipped"
    continue
  fi
  echo
  echo "[$n/${#ROLES[@]}] Password for $name (hidden; nothing shows while you type):"
  out=$(cast wallet new "$DIR" "$name" | tee /dev/stderr)
  # captured output is the bare address (the "Address:" line goes to the terminal), so take the last address printed
  addr=$(printf '%s\n' "$out" | grep -oE '0x[0-9a-fA-F]{40}' | tail -1 || true)
  if [ -n "$addr" ]; then printf '%s %s\n' "$name" "$addr" >> "$BOOK"
  else echo "could not read the address of $name: run scripts/wallets/rebuild-addresses.sh afterwards"; fi
done
echo
echo "Done. Public addresses (saved in $BOOK):"
sort -u "$BOOK"
