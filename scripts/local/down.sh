#!/usr/bin/env bash
# Stops the local fork that scripts/local/up.sh started (by its saved process id), and the local bundler. Nothing else.
L="$HOME/.giftavo/local"
for f in bundler anvil; do
  if [ -f "$L/$f.pid" ]; then
    pid=$(cat "$L/$f.pid")
    if ps -p "$pid" -o command= 2>/dev/null | grep -qE "anvil|alto|bundler"; then kill "$pid" && echo "stopped $f ($pid)"
      for _ in $(seq 1 50); do ps -p "$pid" >/dev/null 2>&1 || break; sleep 0.2; done
    fi
    mv "$L/$f.pid" "$HOME/.Trash/giftavo-$f-$(date +%s).pid" 2>/dev/null || true
  fi
done
