#!/usr/bin/env bash
# Testnet 46630 only. Backend 4: deploys the verifying paymaster (eth-infinitism v0.6.0, script/DeployPaymaster.s.sol)
# with the giftavo-deployer keystore, makes its 0.003 ETH deposit at the EntryPoint (packages/config/testnet-gas.json),
# writes contracts/deployments/46630-aa.json for the services, then verifies it on Sourcify and reads the result back.
# One password: giftavo-deployer. It can be run again: a paymaster already deployed is kept (only Sourcify is checked).
#   Mac terminal: bash scripts/testnet/paymaster.sh
set -euo pipefail
unset CAST_PASSWORD ETH_PASSWORD
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
. "$ROOT/scripts/lib/rpc.sh"; use_rpc_46630 "$ROOT"   # GIFTAVO_RPC_46630 from .env, else the public RPC
[ -z "$PRIV_RPC" ] || exec > >(redact) 2>&1             # its URL (a key) never shows in the output
BOOK="$HOME/.giftavo/keystore-addresses.txt"
[ "$(cast chain-id -r "$RPC")" = "46630" ] || { echo "RPC is not testnet 46630: stopped"; exit 1; }
get() { awk -v n="giftavo-$1" '$1==n {print $2}' "$BOOK" | tail -1; }
DEP=$(get deployer); SIGNER=$(get paymaster-signer)
[ -n "$DEP" ] && [ -n "$SIGNER" ] || { echo "giftavo-deployer or giftavo-paymaster-signer missing in $BOOK"; exit 1; }
cd "$ROOT/contracts"
AA=deployments/46630-aa.json
EVID="$HOME/.giftavo/evidence/46630-$(date -u +%Y%m%d)-$(git -C "$ROOT" rev-parse --short HEAD)"
plog() { redact | tee -a "$EVID/paymaster.log"; }
mkdir -p "$EVID"
pm() { python3 -I -c "import json,sys; print(json.load(open(sys.argv[1])).get('paymaster') or '')" "$AA" 2>/dev/null || true; }
EP=0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789
FOUNDRY_PROFILE=aa06 forge build >/dev/null
if [ -f "$AA" ] && [ -n "$(pm)" ] && [ "$(cast code -r "$RPC" "$(pm)")" != "0x" ]; then
  echo "paymaster already deployed: $(pm)" | plog
else
  need=$(python3 -I -c "print(int(0.0035e18))")
  have=$(cast balance -r "$RPC" "$DEP")
  [ "$have" -ge "$need" ] || { echo "giftavo-deployer holds $(cast from-wei "$have") ETH; the deposit and gas need about 0.0035: stopped, nothing sent"; exit 1; }
  echo "== paymaster: deploy and 0.003 ETH deposit (password: giftavo-deployer)"
  PAYMASTER_SIGNER=$SIGNER BUNDLER_URL=http://127.0.0.1:9791 forge script script/DeployPaymaster.s.sol:DeployPaymaster \
    --rpc-url "$RPC" --account giftavo-deployer --sender "$DEP" --broadcast --slow 2>&1 | plog \
    | grep -E "paymaster|Error|ONCHAIN" || true
  [ -n "$(pm)" ] && [ "$(cast code -r "$RPC" "$(pm)")" != "0x" ] || { echo "STOPPED: no paymaster on chain (log: $EVID/paymaster.log)"; exit 1; }
fi
P=$(pm)
echo "paymaster $P; verifying signer $(cast call -r "$RPC" "$P" 'verifyingSigner()(address)') (giftavo-paymaster-signer is $SIGNER)" | plog
echo "deposit at the EntryPoint: $(cast from-wei "$(cast call -r "$RPC" "$EP" 'balanceOf(address)(uint256)' "$P" | awk '{print $1}')") ETH" | plog
echo "== Sourcify"
FOUNDRY_PROFILE=aa06 forge verify-contract "$P" VerifyingPaymaster --verifier sourcify --chain 46630 --rpc-url "$RPC" --watch 2>&1 | tail -2 | plog || true
m=$(curl -s "https://sourcify.dev/server/v2/contract/46630/$P" | python3 -I -c "import json,sys
try: print(json.load(sys.stdin).get('match') or 'none')
except Exception: print('none')")
echo "Sourcify: $m" | plog
cp "$AA" "$EVID/"
[ "$m" = "match" ] || [ "$m" = "exact_match" ] || { echo "the paymaster is deployed but not verified yet: run this script again in a minute"; exit 1; }
echo "paymaster ready: $P"
