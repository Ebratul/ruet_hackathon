#!/usr/bin/env bash
# Stop: before Claude finishes a turn, run the test suite if src/ or tests/ changed since the last commit.
# Exit 2 => Claude is told the tests fail and keeps working. stop_hook_active prevents loops.
set -u
ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
ACTIVE=$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).stop_hook_active===true))}catch{process.stdout.write("false")}})')
[ "$ACTIVE" = "true" ] && exit 0
cd "$ROOT" || exit 0
[ -f package.json ] && [ -d node_modules ] || exit 0
if git diff --quiet HEAD -- src tests 2>/dev/null && [ -z "$(git ls-files --others --exclude-standard src tests 2>/dev/null)" ]; then
  exit 0
fi
out=$(npm test --silent 2>&1) || { echo "Tests are failing — fix before finishing (or report them):" >&2; echo "$out" | tail -40 >&2; exit 2; }
exit 0
