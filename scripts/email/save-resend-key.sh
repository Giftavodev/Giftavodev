#!/usr/bin/env bash
# Saves the Resend API key at a hidden prompt into the repo's .env as RESEND_API_KEY (owner setup 2026-12-20, N-021).
# Sends nothing and calls nothing. Testnet flows keep the mock email (N-015) until EMAIL_PROVIDER=resend is set.
#   Mac, Terminal 2: bash scripts/email/save-resend-key.sh
# On the server use the production box instead (docs/DEPLOY-PROD.md: giftavo-secret email-key).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
bash scripts/lib/save-env-secret.sh RESEND_API_KEY "Resend API key (starts with re_)" '^re_[A-Za-z0-9_]{16,}$'
