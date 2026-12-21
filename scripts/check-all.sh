#!/usr/bin/env bash
# The full check set, run on the Mac before every push (owner decision 2026-12-21: the GitHub Actions free minutes
# are kept for the daily jobs, so this run is the proof for each push). Prints one line per check and stops with an
# error if any check fails. Usage (Mac terminal, in ~/giftavo):  bash scripts/check-all.sh
set -u
cd "$(dirname "$0")/.."
ROOT="$PWD"
TOOLS="$HOME/.giftavo/tools"
NODE24="$TOOLS/node-v24.12.0-darwin-x64/bin"   # the frontend's own Node and Yarn (BACKEND-HANDOFF), checksum checked
GITLEAKS="$TOOLS/gitleaks-8.30.1/gitleaks"     # the same version as the Security workflow, checksum checked
LOGS="$(mktemp -d)"
failed=0
summary=()

run() { # name, summary pattern, command...
  local name="$1" pat="$2"
  shift 2
  local log="$LOGS/$(echo "$name" | tr ' /' '__').log"
  if (cd "$ROOT" && "$@") >"$log" 2>&1; then
    summary+=("PASS  $name  $(grep -E "$pat" "$log" | tail -1 | sed -E 's/\x1b\[[0-9;]*m//g' | cut -c1-110)")
  else
    failed=1
    summary+=("FAIL  $name  (log: $log)")
    tail -25 "$log"
  fi
}

run "forge test" "Ran [0-9]+ test suites" bash -c "cd contracts && forge test"
run "typecheck" "." bash -c "bunx tsc --noEmit -p tsconfig.json && bunx tsc --noEmit -p launch-kit/tsconfig.json && echo typecheck clean, root and launch kit"
run "bun test" "pass" bash -c 'bun test >"$0" 2>&1; c=$?; grep -E "^ *[0-9]+ (pass|skip|fail)$" "$0" | tr -s " \n" " "; echo; exit $c' "$LOGS/bun-test-full.log"
run "release job tests" "pass" bash -c 'cd release/ship && bunx tsc --noEmit && bun test 2>&1 | grep -E "^ *[0-9]+ (pass|fail)$" | tr -s " \n" " "; exit ${PIPESTATUS[0]}'
run "M0 facts" "." bun scripts/m0/check.ts
run "frontend yarn validate" "Tests|problems|warning" bash -c "cd apps/web && PATH=\"$NODE24:\$PATH\" yarn validate"
run "export check" "check|pass|ok" bash -c "cd apps/web && HANDOFF_FILES=\"\$(git ls-files | sed 's#^#apps/web/#')\" PATH=\"$NODE24:\$PATH\" node ../../tools/handoff-check.mjs"
run "copy linter" "." bun tools/banned-words.ts
run "secrets" "." bun scripts/check-secrets.ts
run "gitleaks (history)" "commits scanned|no leaks|leaks found" "$GITLEAKS" git --config .gitleaks.toml --redact --no-banner .
run "commit authors" "." bun scripts/check-commits.ts

printf '%s\n' "${summary[@]}"
if [ "$failed" = 1 ]; then
  echo "NOT READY TO PUSH: a check failed (logs in $LOGS)"
  exit 1
fi
echo "ALL CHECKS PASSED ($(git rev-parse --short HEAD), $(date -u +%Y-%m-%dT%H:%MZ))"
