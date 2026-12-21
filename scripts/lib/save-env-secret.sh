#!/usr/bin/env bash
# Saves one secret into the repo's .env at a hidden prompt (owner setup 2026-12-20). The value is never printed, logged,
# put on a command line or written anywhere else; .env stays mode 600 and is never committed (.gitignore).
#   bash scripts/lib/save-env-secret.sh NAME "what to type" 'shape regex'
# A line NAME=... already in .env is replaced; every other line is kept as it was.
set -euo pipefail
NAME="$1"; WHAT="$2"; SHAPE="$3"
[[ "$NAME" =~ ^[A-Z][A-Z0-9_]*$ ]] || { echo "STOP: bad setting name. Nothing was saved."; exit 1; }
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV="$ROOT/.env"
printf '%s (hidden; nothing shows while you type, then press Enter): ' "$WHAT"
IFS= read -rs V; echo
V="${V#"${V%%[![:space:]]*}"}"; V="${V%"${V##*[![:space:]]}"}"
[[ "$V" =~ $SHAPE ]] || { unset V; echo "STOP: that does not look like the $WHAT. Nothing was saved."; exit 1; }
umask 077
TMP="$(mktemp "$ROOT/.env.tmp.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
if [ -f "$ENV" ]; then grep -v "^${NAME}=" "$ENV" > "$TMP" || true; fi
printf '%s=%s\n' "$NAME" "$V" >> "$TMP"; unset V
chmod 600 "$TMP"
mv "$TMP" "$ENV"
trap - EXIT
echo "Saved $NAME in $ENV (mode 600, not shown, never committed)."
