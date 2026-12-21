#!/usr/bin/env bash
# Saves the alert bot's token at a hidden prompt into the repo's .env as TELEGRAM_BOT_TOKEN (owner setup 2026-12-20;
# playbook 06: the token is never printed, logged or written anywhere else). Sends nothing and calls nothing.
#   Mac, Terminal 2: bash scripts/telegram/save-token.sh
# On the server use the production box instead (docs/DEPLOY-PROD.md: giftavo-secret teambot-token), which keeps it
# in /etc/giftavo/secrets for systemd.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
bash scripts/lib/save-env-secret.sh TELEGRAM_BOT_TOKEN "alert bot token from BotFather" '^[0-9]{6,12}:[A-Za-z0-9_-]{30,}$'
echo "Alerts stay off until the two groups are set and alerts are switched on (bun scripts/telegram/setup.ts)."
