# Read-only checks on chain for testnet.sh steps 6 to 10, sourced by testnet.sh and rehearse-from-step9.sh.
# Needs RPC, REC (the deploy record), F6REC, FREC, TESTER, and rec() from the caller. Sends nothing.
lc() { printf '%s' "$1" | tr 'A-F' 'a-f'; }
# gift_is <id> <claim key or empty>: the gift exists on chain, sent by giftavo-tester (and with that claim key)
gift_is() {
  local id=$1 key=$2 esc raw
  [ -n "$id" ] && [ "$id" != 0 ] || return 1
  esc=$(rec "$REC" escrow)
  [ "$(cast call -r "$RPC" "$esc" 'nextGiftId()(uint256)')" -gt "$id" ] || return 1
  raw=$(cast call -r "$RPC" "$esc" 'gift(uint256)' "$id")
  [ "0x${raw:26:40}" = "$(lc "$TESTER")" ] || return 1
  [ -z "$key" ] || [ "0x${raw:218:40}" = "$(lc "$key")" ]
}
state_of() { cast call -r "$RPC" "$(rec "$REC" escrow)" 'giftState(uint256)(uint8)' "$1"; }  # 2 OPEN 3 CLAIMED 4 CANCELLED 5 REFUNDED
field() { [ -f "$1" ] && python3 -I -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2], ''))" "$1" "$2" || true; }
f6_on_chain() { gift_is "$(field "$F6REC" f6)" "$(field "$F6REC" f6Link)"; }  # forge writes the record even if nothing lands
f6_refunded() { f6_on_chain && [ "$(state_of "$(field "$F6REC" f6)")" = 5 ]; }
f1_done() { gift_is "$(field "$FREC" f1)" "$(field "$FREC" f1Link)"; }
f3_done() { f1_done && [ "$(state_of "$(field "$FREC" f1)")" = 3 ]; }
f2_done() { gift_is "$(field "$FREC" f2f7)" "$(field "$FREC" f2Link)"; }
f7_done() { f2_done && [ "$(state_of "$(field "$FREC" f2f7)")" = 4 ]; }
