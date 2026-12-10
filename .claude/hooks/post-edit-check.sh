#!/usr/bin/env bash
# PostToolUse (Edit|Write|MultiEdit): enforce Night Watch constraints on the edited TypeScript file,
# then typecheck. Exit 2 => stderr is fed back to Claude so it fixes the problem.
set -u
ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
FILE=$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write((j.tool_input&&j.tool_input.file_path)||"")}catch{}})')
case "$FILE" in
  "$ROOT"/src/*.ts|"$ROOT"/src/**/*.ts) ;;
  *) exit 0 ;;
esac
[ -f "$FILE" ] || exit 0
problems=""
# C4: no wall-clock / local-time Date objects in graded code (time.ts may use Date.UTC only).
if grep -nE 'new Date\(|Date\.now\(' "$FILE" >/dev/null; then
  problems+="C4 violation (new Date / Date.now) in $FILE:\n$(grep -nE 'new Date\(|Date\.now\(' "$FILE")\n"
fi
# C6: no loose equality.
if grep -nE '[^=!]==[^=]|!=[^=]' "$FILE" | grep -vE '^\s*[0-9]+:\s*(//|\*)' >/dev/null; then
  problems+="C6 violation (== or !=) in $FILE:\n$(grep -nE '[^=!]==[^=]|!=[^=]' "$FILE")\n"
fi
# C9 / C2: no BigInt, no cluster.
if grep -nE '\bBigInt\b|\bcluster\b' "$FILE" >/dev/null; then
  problems+="C9/C2 violation (BigInt/cluster) in $FILE\n"
fi
# C1: the synchronous core must not await.
case "$FILE" in
  "$ROOT"/src/modules/pipeline/*|"$ROOT"/src/modules/ledger/*|"$ROOT"/src/modules/features/*|"$ROOT"/src/modules/facts/*|"$ROOT"/src/modules/rules/*)
    if grep -nE '\bawait\b|\basync\b' "$FILE" >/dev/null; then
      problems+="C1 violation: async/await in synchronous core $FILE:\n$(grep -nE '\bawait\b|\basync\b' "$FILE")\n"
    fi ;;
esac
if [ -n "$problems" ]; then printf "%b" "$problems" >&2; exit 2; fi
# Typecheck once the project is scaffolded.
if [ -f "$ROOT/package.json" ] && [ -d "$ROOT/node_modules" ]; then
  out=$(cd "$ROOT" && npx --no-install tsc --noEmit -p . 2>&1) || { echo "$out" | head -30 >&2; exit 2; }
fi
exit 0
