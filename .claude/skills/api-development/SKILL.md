---
name: api-development
description: Implement one Night Watch module or fix one bug with a plan → test-first → implement → verify → commit loop. Use for every code change in src/.
---
# API development loop (brainstorm → plan → TDD → debug → review)

1. **Brainstorm (2 min)**: restate the behaviour from `api-spec-analysis`; note the C-constraints it touches (CLAUDE.md).
2. **Plan**: list the files to touch from `docs/implementation-plan.md`; keep each < ~200 lines.
3. **Red**: add vitest cases under `tests/unit/` (expected values from the docs, not from code). Run `npm test` — it must fail for the right reason.
4. **Green**: implement the smallest general change. Pipeline code stays synchronous (C1). Features are table rows. No Night 0 special cases, no extra fraud checks.
5. **Debug systematically** if red persists: reproduce with one minimal event sequence → log the intermediate value (facts, available balance, nextSeq) → compare with the doc line → fix the root cause, not the symptom.
6. **Verify**: `npm run typecheck && npm test && npm run harness` (local), then against the deployed URL when deployed.
7. **Review**: re-read the diff against `.claude/rules/*`; for risky changes ask the `security-reviewer` agent.
8. **Commit** with a real message (`feat(sequencer): give up gap slots after gap_timeout_ms`), update `docs/test-report.md`.
