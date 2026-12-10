#!/usr/bin/env bash
# PreToolUse (Bash): block force-pushes always, and any push/deploy after the 22:00 submission lock
# (evaluation window freeze until 2026-12-12 22:00 BST). Exit 2 blocks the command.
set -u
CMD=$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).tool_input.command||"")}catch{}})')
if echo "$CMD" | grep -qE 'git\s+push.*(--force|-f\b)'; then
  echo "Blocked: force-push is not allowed in this repo." >&2; exit 2
fi
NOW=$(date +%s)
LOCK=$(date -d '2026-12-10T22:00:00+06:00' +%s)
UNLOCK=$(date -d '2026-12-12T22:00:00+06:00' +%s)
if [ "$NOW" -ge "$LOCK" ] && [ "$NOW" -lt "$UNLOCK" ]; then
  if echo "$CMD" | grep -qE 'git\s+push|vercel|railway\s+up|fly\s+deploy|render\s+deploy|deploy'; then
    echo "Blocked: submissions are locked and the evaluation window is frozen until 2026-12-12 22:00 BST. No pushes or redeploys." >&2; exit 2
  fi
fi
exit 0
