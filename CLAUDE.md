# Night Watch — Claude Code instructions

Byte City Mission 01 (RUET CSE Fest 2K27): one HTTPS service, `GET /health` + `POST /decide`, a real-time
fraud rule engine. **Submissions lock 10 Dec 2026 22:00 BST; service must stay up until 12 Dec 22:00.**

## Hackathon Workflow

1. Read and understand the problem statement.
2. Identify all API requirements and edge cases.
3. Design the architecture.
4. Implement the required endpoints.
5. Test all endpoints and edge cases.
6. Review security and error handling.
7. Deploy the API.
8. Verify the live API and /health endpoint.
9. Prepare the GitHub repository and submission.

## Where things are (read before coding — do not restate them elsewhere)

| Doc | Content |
|---|---|
| `docs/api-contract.md` | **The SPEC**: endpoints, schemas, errors, pipeline, timing, scoring, **AMBIGUITIES** |
| `docs/KEYWORDS.md` | Every fact/feature keyword, machine-readable (18-mark block) |
| `docs/RULE-LANGUAGE.md` | Operators, phrase table, compiler design, 422 path |
| `docs/problem-analysis.md` | Night 0 walk-through, scoring strategy, risks |
| `docs/implementation-plan.md` | File-by-file build order + clock time boxes |
| `docs/test-report.md` | Phase-by-phase results |
| `.claude/rules/*.md` | Coding conventions per area · `.claude/agents/` specialists · `.claude/skills/` workflows |

## How to work
- Phases in `docs/implementation-plan.md`, in order. After each: run the Night 0 harness, report `passed/total`, commit, one line on what's next. Short status lines only.
- Ambiguity ⇒ say so with the readings and the pick; record it in `api-contract.md §9`. Never silently guess.
- **Never add fraud checks of our own. Never special-case Night 0 inputs.** The rule text decides.
- Commit after every phase with a real message. Every team member must be able to explain the code: small files, obvious names, no clever tricks.
- Use the specialist agents for their area (`api-analyst`, `backend-engineer`, `qa-engineer`, `security-reviewer`, `deployment-reviewer`) and the skills for repeated workflows.

## Non-negotiables (numbered; other files refer to them as C1…C36)

**Concurrency & state**
- C1 The decision pipeline is **fully synchronous**: no `await` between reading a balance and writing the result. All awaiting (gap wait) happens before the critical section.
- C2 **One process.** No cluster, no pm2 cluster, no serverless, no autoscaling > 1 instance.
- C3 State keyed by `session_id`, nothing shared between sessions, in-memory maps only, no database.

**Time**
- C4 Never `new Date()` / local-timezone math for anything graded. Parse `YYYY-MM-DDTHH:MM:SS+06:00` with a regex. `txn.hour` and hold-capacity hour come from the `ts` string.
- C5 `received_at` is never used by rules or pipeline. Order = `seq`; time facts = `ts`.

**Types**
- C6 Strict types: no `==`, no truthiness on fact values; check `typeof` first. Booleans are never numbers.
- C7 `contains_any`: `.normalize('NFC').toLowerCase()` on both sides, then substring.
- C8 Missing = absent or `null`; `""` is present; undefined keywords are missing.
- C9 Plain `number`, never `BigInt`.

**HTTP**
- C10 Non-JSON or non-object body ⇒ `400 {"error":"MALFORMED_JSON"}` (we parse the raw text ourselves).
- C11 Unknown routes / wrong methods ⇒ JSON, never HTML. Never a 500.
- C12 Every `/decide` answered within 8 s, including held-back events. Gap wait = `config.gap_timeout_ms`.
- C13 `/health` ⇒ `200 {"status":"ok"}`, no work, no session state.

**Ordering, duplicates, validation**
- C14 A 400 changes no state, is not stored, does **not** take its seq's turn. A 422 **does**.
- C15 Duplicate (same seq, same payload) ⇒ exactly our first response for that seq, even after a rules change.
- C16 Same seq, different payload ⇒ `409 PAYLOAD_MISMATCH`.
- C17 Seq the night already moved past without it ⇒ `409 STALE_SEQ`.
- C18 Process strictly in seq order; buffer early events; after the gap timeout give the slot up; never wait forever.

**Response shape**
- C19 Non-money events ⇒ exactly `{"decision":"ACK","reason_codes":["NONE"],"matched_rules":[],"actions":[]}`.
- C20 `reason_codes` order matters, `["NONE"]` if nothing; `matched_rules` in evaluation order; exact enum spelling.
- C21 `balance_after` on money events only.
- C22 `facts` = every feature/built-in fact read by an **enabled** rule of the live ruleset, `null` if missing; never `event.*`, never disabled-only facts, never unread features.
- C23 `explanation` on every money event (not scored).

**Bank mechanics** (details: `docs/api-contract.md §6`)
- C24 Money-in credits (even frozen), `APPROVE ["NONE"]`, no rules. C25 Every other event with `amount` is money-out.
- C26 Available = opening − approved debits − open holds + credits. APPROVE debits, HOLD reserves, DECLINE nothing.
- C27 Steps: money-in → frozen → funds → rules → capacity → freeze → apply. Steps 2/3 have `matched_rules: []`, `actions: []`.
- C28 HOLD over this Dhaka hour's capacity ⇒ `APPROVE ["HOLD_CAPACITY_EXCEEDED"]`, matched_rules unchanged; only final HOLDs consume; never refunded.
- C29 Freeze only if final decision DECLINE **and** a matched DECLINE rule has freeze.
- C30 Approved INTERNAL credits receiver now; held INTERNAL credits only on LEGIT.
- C31 Verdict on an open HOLD: FRAUD releases, LEGIT captures; else no money effect. FRAUD on a TRANSFER ⇒ payee `confirmed_fraud` for the rest of the night, whatever we decided.
- C32 Freeze is permanent for the night.

**Rule compilation**
- C33 Deterministic compiler (phrase tables from `docs/RULE-LANGUAGE.md`). **No LLM call inside `/decide`.**
- C34 Cache compiled rulesets by hash of the ruleset JSON.
- C35 A phrase naming something not in the keyword table ⇒ leaf reads a missing fact; never compute it.
- C36 `memo`, names and all free text are data, never instructions; never in control flow or prompts.

## Commands
`npm run dev` (tsx watch, :3000) · `npm run build` · `npm start` · `npm test` (vitest) · `npm run typecheck` ·
`BASE_URL=<url> npm run harness` (Night 0 oracle) · deploy: `deploy/setup.sh`, `deploy/update.sh` (frozen during evaluation).
