---
paths:
  - "src/**/*.ts"
---
# Architecture rules

Layout and build order: `docs/implementation-plan.md`. Constraints referenced: C1–C3, C12, C18.

- **Request flow:** `app.ts` → `middlewares/raw-json-body` → `modules/decide/decide-controller` →
  `validation` → `session-store` → `sequencer` → `pipeline/process-event` (sync) → response.
- **One direction of dependency:** `decide` → `sequencer` → `pipeline` → (`ledger`, `facts`, `features`, `rules`) → `utils`/`config`.
  Lower modules never import higher ones. `rules` never imports `ledger`.
- **The only async code** lives in `sequencer` (waiting for a gap) and the HTTP layer. Everything under
  `pipeline`, `ledger`, `facts`, `features`, `rules` is synchronous and pure where possible (C1).
- **Mutate state in one place:** `process-event` computes the full response first, then applies the money
  effect, appends history and stores the response (pipeline step 7). A thrown error before step 7 leaves state untouched.
- **History is recorded for every processed event** (money or not, any decision) from seq 1, independent of the live ruleset.
- **Session = the unit of isolation.** No module-level mutable state except the session store and the ruleset cache (cache is keyed by content, so sharing it is safe).
- One file = one responsibility, < ~200 lines. Feature definitions are **data** (`feature-table.ts`), not functions.
