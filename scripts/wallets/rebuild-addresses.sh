#!/usr/bin/env bash
# Rebuilds ~/.giftavo/keystore-addresses.txt (public addresses only) from the existing giftavo-* keystores.
# Foundry keystore files hold no address, so each one is opened once with its password at a hidden prompt; only the
# public address is printed. Read-only for the keystores: nothing is created, moved, changed or deleted there.
# Usage: rebuild-addresses.sh [expected-deployer-address]
set -euo pipefail
unset CAST_PASSWORD ETH_PASSWORD
DIR="$HOME/.foundry/keystores"
BOOK="$HOME/.giftavo/keystore-addresses.txt"
ROLES=(deployer admin-1 admin-2 admin-3 guardian-1 guardian-2 policy-signer guard-signer order-signer
  fulfilment-operator paymaster-signer relayer keeper-a keeper-b tester gftv-deployer bundler)
mkdir -p "$HOME/.giftavo"
tmp=$(mktemp "$HOME/.giftavo/keystore-addresses.XXXXXX")
n=0
for r in "${ROLES[@]}"; do
  n=$((n + 1))
  name="giftavo-$r"
  [ -f "$DIR/$name" ] || { echo "[$n/${#ROLES[@]}] $name: no keystore, skipped"; continue; }
  echo
  echo "[$n/${#ROLES[@]}] Password for $name (hidden; nothing shows while you type):"
  addr=$(cast wallet address --account "$name" | grep -oE '0x[0-9a-fA-F]{40}' | tail -1)
  printf '%s %s\n' "$name" "$addr" >> "$tmp"
done
# keep any earlier file in the Trash, never delete it
[ -s "$BOOK" ] && mv "$BOOK" "$HOME/.Trash/keystore-addresses-$(date +%Y%m%d%H%M%S).txt"
mv "$tmp" "$BOOK"
echo
echo "Public addresses (saved in $BOOK):"
cat "$BOOK"
if [ -n "${1:-}" ]; then
  dep=$(awk '$1=="giftavo-deployer" {print $2}' "$BOOK")
  if [ "$(printf '%s' "$dep" | tr 'A-F' 'a-f')" = "$(printf '%s' "$1" | tr 'A-F' 'a-f')" ]; then
    echo "giftavo-deployer matches $1"
  else
    echo "giftavo-deployer is $dep, NOT $1"
  fi
fi
