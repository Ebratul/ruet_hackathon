# Night Watch — Implementation Plan

> Build order, file by file, with clock time boxes (BST). Hard stop: **submissions lock 22:00**; we submit by **21:40**.
> Every phase ends with: run Night 0 harness → report `passed/total` → commit → one-line "next".

## Stack
TypeScript (strict) · Node.js 24 · Express 5 · `tsx` (dev) · `tsc` (build) · Vitest (tests). No database.
Single process, in-memory `Map<session_id, Session>`.

## Source layout

```
src/
  server.ts                         listen on PORT (single process)
  app.ts                            express app: raw text body, routes, JSON 404/405, error handler
  config/constants.ts               event types, enums, money classes, decision severity, OUT4
  middlewares/raw-json-body.ts      read body as text → JSON.parse → object check → MALFORMED_JSON
  middlewares/error-handler.ts      never HTML, never 500 for a handled path
  utils/time.ts                     parse "YYYY-MM-DDTHH:MM:SS+06:00" → epoch seconds, Dhaka hour, day ordinal
  utils/canonical-json.ts           stable stringify (sorted keys) for duplicate/payload comparison
  utils/codepoint-compare.ts        id tie-break in codepoint order
  modules/validation/validate-event.ts   → null | {status, error}
  modules/session/session.ts             Session type + factory (accounts, history, responses, holds, freezes, capacity)
  modules/session/session-store.ts       Map + eviction ≥ 30 min after SESSION_END
  modules/sequencer/sequencer.ts         buffer, gap timer, give-up, STALE_SEQ, duplicates, PAYLOAD_MISMATCH
  modules/ledger/ledger.ts               available balance, reserve/release/capture, credit, freeze, hold capacity
  modules/pipeline/process-event.ts      SYNCHRONOUS steps 1–7 + verdicts + rules updates + history append
  modules/pipeline/explanation.ts        human-readable explanation string
  modules/facts/builtin-facts.ts         8 built-in facts
  modules/features/feature-table.ts      49 declarative rows == docs/KEYWORDS.md §3
  modules/features/feature-engine.ts     one generic evaluator over history
  modules/rules/lexicon.ts               phrase tables (operators, outcomes, groupings, enums)
  modules/rules/subject-resolver.ts      subject phrase → keyword via signatures (unknown ⇒ undefined fact)
  modules/rules/compile.ts               English → compiled rule tree (throws CompileError on structure failure)
  modules/rules/evaluate.ts              operators, missing/type rule, ordering, stop, default, severity
  modules/rules/ruleset-cache.ts         hash(ruleset JSON) → compiled
  modules/decide/decide-controller.ts    HTTP glue: validate → session → sequencer → process → respond
tests/
  fixtures/night0.json                  copy of Night_Watch_Night_0.json (oracle)
  harness/night0.ts                     replay against BASE_URL honouring waves; per-field diff; p50/max latency
  unit/*.test.ts                        per-module tests (vitest)
  adversarial/*.test.ts                 Phase 6 scenarios
```

## Phases (clock)

| Phase | Window | Deliverable | Exit check |
|---|---|---|---|
| 0 Analysis | 18:25–18:50 | `docs/*`, `CLAUDE.md`, `.claude/*` | **User reviews `api-contract.md` + `KEYWORDS.md`** |
| 1 Skeleton + harness + deploy | 18:50–19:25 | `package.json`, `tsconfig.json`, `app.ts`, `server.ts`, middlewares, `tests/harness/night0.ts`, deploy | Harness runs against the **public URL**; `/health` OK |
| 2 Validation, session, sequencer, ledger | 19:25–20:00 | validation, session, sequencer, ledger, pipeline steps 1/2/3/7, **plus** hold capacity, verdicts, freeze (pulled forward from Phase 5: compiler-independent, 43-mark block) | Night 0 statuses + `balance_after` pass; unit tests for sequencer |
| 3 Facts & features | 20:00–20:40 | `builtin-facts.ts`, `feature-table.ts`, `feature-engine.ts` | Row-by-row re-read against KEYWORDS.md; window-boundary tests |
| 4 Compiler & evaluator | 20:40–21:15 | `lexicon.ts`, `subject-resolver.ts`, `compile.ts`, `evaluate.ts`, cache | R-1/R-2 compile to the exact RL §1.7 trees; Night 0 7/7 |
| 5 Remaining mechanics | 21:15–21:22 | whatever of steps 5/6 + verdicts is still missing | tests |
| 6 Adversarial pass | 21:22–21:35 | `tests/adversarial/*` (concurrency 30, isolation, idempotency after update, drops/STALE, every 400, operator edge cases, capacity boundary) | all green against deployed URL |
| 7 Submit | 21:35–21:45 | README (libraries + AI tools), repo public, base URL + commit hash, video script | **Freeze** — no pushes/redeploys until 12 Dec 22:00 |

## Key algorithms

### Sequencer (per session)
```
state: nextSeq, buffer: Map<seq, Pending[]>, stored: Map<seq, StoredResponse>, givenUp: Set<seq>, gapTimer
on valid event e (after 400 validation):
  if stored.has(e.seq):   same canonical payload ? replay stored : 409 PAYLOAD_MISMATCH
  if givenUp.has(e.seq) or e.seq < nextSeq: 409 STALE_SEQ
  if buffer.has(e.seq):   same payload ? join waiters : 409 PAYLOAD_MISMATCH
  buffer e (with its HTTP resolver); drain()
drain(): while buffer.has(nextSeq): processEvent (SYNC) → store → resolve waiters → nextSeq++
         if buffer non-empty and no timer: start timer(gap_timeout_ms)
on timer: give up every seq in [nextSeq, min(buffer keys)) → nextSeq = min key → drain()
```
`processEvent` is synchronous end to end — no `await` between reading a balance and writing it.

### Ledger
`available[acct]`, `holds[seq] = {acct, amount, open, internalTo?}`, `frozen: Set`, `holdsUsed["YYYY-MM-DDTHH"]`.

### Features
One generic evaluator: filter history by type set → key match → filter → window (`ts ≥ t − W·60`) → aggregate; append current event when `includeCurrent` and it qualifies.

## If we fall behind (spend minutes top-down)
1. Every event gets a valid 200 body; no timeouts; no crashes.
2. Ordering, duplicates, ledger (43 marks, no compiler needed).
3. Facts & features (18).
4. Rule compiler (14).
5. Validation codes (7).
