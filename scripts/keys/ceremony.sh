#!/usr/bin/env bash
# Mainnet key ceremony (Backend 13, E1; owner decision N-017: one server). Creates NEW keys for mainnet, never a testnet
# key, as giftavo-mainnet-<role> keystores, each at a hidden password prompt (asked twice). Sends nothing, reads no
# chain, prints no key: only public addresses, saved in the address book keystore-addresses-mainnet.txt.
# Never overwrites a keystore, never deletes one, touches no other keystore (other projects' keystores sit beside them).
#
# Where each key lives (docs/RUNBOOKS.md "Key ceremony", docs/DEPLOY-PROD.md):
#   Mac (Terminal 2)        deployer, gftv-deployer (a fresh one), guardian-2 (the people's emergency pause key)
#     bash scripts/keys/ceremony.sh --mac
#   the server (Terminal 3), as the giftavo user, keys in /home/giftavo/.giftavo/keystores:
#                           guardian-1 (indexer), policy-signer, guard-signer, order-signer, fulfilment-operator,
#                           paymaster-signer, relayer, keeper-a, keeper-b, bundler
#     giftavo-as bash -c 'cd ~/current && KEYSTORE_DIR=/home/giftavo/.giftavo/keystores bash scripts/keys/ceremony.sh --server'
#     (giftavo-as, not sudo: the server's sudo runs a command in a terminal of its own, where hidden prompts fail)
#   The admin multisig owners: hardware wallets the owner holds; no key is made here, only their public addresses:
#     bash scripts/keys/ceremony.sh --owners            (Mac)
#   Afterwards, on the Mac: bring the server's public lines over (box in the runbook), then
#     bash scripts/keys/ceremony.sh --check             (no duplicate, no testnet key reused, every role recorded)
#
# Before you start: a password manager open, one new password per key (at least 12 characters), the screen not shared
# or recorded. After: copy the new keystore files to the offline backup (runbook).
set -euo pipefail
unset CAST_PASSWORD ETH_PASSWORD
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
GH="${GIFTAVO_HOME:-$HOME/.giftavo}"
DIR="${KEYSTORE_DIR:-$HOME/.foundry/keystores}"
# a folder made here is private; an existing one (shared with other projects' keystores) is left exactly as it is
[ -d "$DIR" ] || { mkdir -p "$DIR"; chmod 700 "$DIR"; }
[ -d "$GH" ] || { mkdir -p "$GH"; chmod 700 "$GH"; }
# bun: on the PATH on the Mac; on the server the giftavo user's own copy
BUN=$(command -v bun || echo "$HOME/.bun/bin/bun")
BOOK="$GH/keystore-addresses-mainnet.txt"
TESTBOOK="$GH/keystore-addresses.txt"
MAC_ROLES=(deployer gftv-deployer guardian-2)
SERVER_ROLES=(guardian-1 policy-signer guard-signer order-signer fulfilment-operator paymaster-signer relayer keeper-a keeper-b bundler)
OWNERS=(admin-owner-1 admin-owner-2 admin-owner-3)

record() { # name address
  touch "$BOOK"; chmod 600 "$BOOK"
  if grep -qi "$2" "$TESTBOOK" 2>/dev/null; then
    echo "STOPPED: $2 is also a testnet key in $TESTBOOK; mainnet keys must be new"; exit 1
  fi
  if grep -qi "$2" "$BOOK"; then echo "STOPPED: $2 is already in $BOOK under another name"; exit 1; fi
  printf '%s %s\n' "$1" "$2" >> "$BOOK"
}

make_one() { # role
  local name="giftavo-mainnet-$1" pw pw2 addr
  if [ -e "$DIR/$name" ]; then echo "$name already exists: skipped (never overwritten)"; return; fi
  echo
  while :; do
    printf 'New password for %s (hidden; nothing shows while you type; at least 12 characters): ' "$name"; IFS= read -rs pw; echo
    printf 'The same password again: '; IFS= read -rs pw2; echo
    if [ "$pw" != "$pw2" ]; then echo "the two did not match: again"; continue; fi
    if [ "${#pw}" -lt 12 ]; then echo "too short: again"; continue; fi
    break
  done
  unset pw2
  addr=$(printf '%s' "$pw" | (cd "$ROOT" && "$BUN" scripts/keys/new-keystore.ts "$DIR" "$name")) || { unset pw; echo "STOPPED: $name was not made"; exit 1; }
  unset pw
  [[ "$addr" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "STOPPED: could not read the address of $name"; exit 1; }
  record "$name" "$addr"
  echo "$name: $addr"
}

case "${1:-}" in
  --mac)
    [ "$(uname)" = Darwin ] || { echo "--mac runs on the Mac (Terminal 2)"; exit 1; }
    for r in "${MAC_ROLES[@]}"; do make_one "$r"; done ;;
  --server)
    [ "$(id -un)" = giftavo ] || { echo "--server runs as the giftavo user on the server (see the top of this file)"; exit 1; }
    for r in "${SERVER_ROLES[@]}"; do make_one "$r"; done ;;
  --owners)
    for i in 1 2 3; do
      read -r -p "Public address of admin multisig owner $i (a hardware wallet you hold; an address, never a key): " a
      [[ "$a" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "not an address: stopped"; exit 1; }
      record "admin-owner-$i" "$a"
    done ;;
  --check)
    [ -f "$BOOK" ] || { echo "no mainnet keys recorded yet ($BOOK)"; exit 0; }
    dup=$(awk '{print tolower($2)}' "$BOOK" | sort | uniq -d)
    [ -z "$dup" ] || { echo "the same address is listed twice: $dup"; exit 1; }
    missing=0
    for r in "${MAC_ROLES[@]}" "${SERVER_ROLES[@]}"; do
      awk -v n="giftavo-mainnet-$r" '$1==n {f=1} END {exit !f}' "$BOOK" || { echo "not recorded yet: giftavo-mainnet-$r"; missing=1; }
    done
    for o in "${OWNERS[@]}"; do awk -v n="$o" '$1==n {f=1} END {exit !f}' "$BOOK" || { echo "not recorded yet: $o"; missing=1; }; done
    while read -r name addr; do
      [ -n "$name" ] || continue
      if grep -qi "$addr" "$TESTBOOK" 2>/dev/null; then echo "$name: also a testnet key"; exit 1; fi
    done < "$BOOK"
    echo "no duplicates, no testnet key reused"
    [ "$missing" = 0 ] && echo "every role and owner recorded" ;;
  *)
    echo "usage: ceremony.sh --mac | --server | --owners | --check   (see the top of this file)"; exit 1 ;;
esac

[ -f "$BOOK" ] || exit 0
echo
echo "Mainnet public addresses ($BOOK):"
sort -u "$BOOK"
echo
echo "For the mainnet deploy (public addresses, not secrets):"
get() { awk -v n="$1" '$1==n {print $2}' "$BOOK" | tail -1; }
for pair in GUARDIAN_1:giftavo-mainnet-guardian-1 GUARDIAN_2:giftavo-mainnet-guardian-2 \
  POLICY_SIGNER:giftavo-mainnet-policy-signer GUARD_SIGNER:giftavo-mainnet-guard-signer \
  ORDER_SIGNER:giftavo-mainnet-order-signer FULFILMENT_OPERATOR:giftavo-mainnet-fulfilment-operator \
  ADMIN_OWNER_1:admin-owner-1 ADMIN_OWNER_2:admin-owner-2 ADMIN_OWNER_3:admin-owner-3; do
  v=$(get "${pair#*:}"); [ -n "$v" ] && echo "  ${pair%%:*}=$v"
done
true
