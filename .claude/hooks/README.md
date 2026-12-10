# Hooks

Three guard scripts live here. They parse the hook JSON from stdin with `node` and do nothing until the
project is scaffolded (`package.json` + `node_modules`). Exit code `2` blocks the action, or sends stderr back
to Claude.

| Event | Matcher | Script | What it does |
|---|---|---|---|
| `PreToolUse` | `Bash` | `pre-bash-guard.sh` | Blocks `git push --force` at any time. Between **2026-12-10 22:00** and **2026-12-12 22:00 BST** it blocks every push and deploy (submission lock and evaluation freeze). |
| `PostToolUse` | `Edit\|Write\|MultiEdit` | `post-edit-check.sh` | For `src/**/*.ts`, greps for constraint violations: `new Date(` or `Date.now(` (C4), `==` or `!=` (C6), `BigInt` or `cluster` (C9/C2), and `async`/`await` inside the synchronous core `pipeline/ ledger/ features/ facts/ rules/` (C1). Then it runs `tsc --noEmit`. |
| `Stop` | – | `stop-verify.sh` | If `src/` or `tests/` changed since `HEAD`, runs `npm test`. Failing tests keep Claude working. Skipped when `stop_hook_active` is set, so it cannot loop. |

## Activation (a team member does this, not Claude)

Hooks and permissions run with the user's authority, so Claude does not write `.claude/settings.json` itself.
To turn the hooks on, create `.claude/settings.json` with:

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash",
        "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/pre-bash-guard.sh" }] }
    ],
    "PostToolUse": [
      { "matcher": "Edit|Write|MultiEdit",
        "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/post-edit-check.sh", "timeout": 60 }] }
    ],
    "Stop": [
      { "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/stop-verify.sh", "timeout": 180 }] }
    ]
  }
}
```

Then check `/hooks` in Claude Code to confirm they are loaded. Hooks are read at session start, so restart the
session after creating the file.

Notes
- `src/utils/time.ts` is the only file allowed to use `Date.UTC(...)`. It is a static function, so the grep does not catch it.
- Never bypass the freeze guard during the evaluation window.
