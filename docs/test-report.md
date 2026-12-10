# Night Watch — Test Report

> Updated at the end of every phase. Harness: `tests/harness/night0.ts`; unit/adversarial: `npm test`.
> Always record results against the **deployed** URL as well as localhost.

## Phase log

| Phase | Time | Target | Night 0 checks (passed/total) | Unit / adversarial | p50 / max latency `/decide` | Commit |
|---|---|---|---|---|---|---|
| 0 Analysis | 18:22 | – | – | – | – | `b1a050b` |
| 1 Skeleton | 18:33 | localhost | 32/40 (ACK placeholder) | – | 2 ms / 35 ms | `da8120b` |
| 2–3 Sequencer, ledger, facts, features | 18:47 | localhost | 33/40 (no compiler yet) | – | 2 ms / 42 ms | `0441221` |
| 4 Compiler | 18:53 | localhost | **40/40** | 2 compile tests | 2 ms / 49 ms | `97357b8` |
| 5 Mechanics (capacity, verdicts, freeze) | 18:53 | localhost | 40/40 | in HTTP adversarial suite | – | `97357b8` |
| 6 Adversarial | 19:00 | localhost | 40/40 | **53/53** (unit + HTTP adversarial) | – | `3482969` |
| 6b More adversarial + fuzz | 19:05 | localhost + `node dist/server.js` | 40/40 | 57/57 (adds gap-fill, buffered duplicate, 6 parallel nights, 400-event fuzz) | 2 ms / 29 ms | `22396ca` |
| 6c Independent audit fixes | 19:40 | localhost | 40/40 | **87/87** (multi-gap latency, 28 audit wordings, `received_at < ts`) | 2 ms / 50 ms | see git log |
| 6d Suite A + Suite B | 19:55 | localhost | 40/40 | **232/232** (87 existing + 138 corpus + 7 metamorphic properties over 300 nights) | 2 ms / 49 ms | see git log |
| 7 Final (deployed) | | VPS URL | _run `BASE_URL=<url> npm run harness` after deploy_ | | | |

## Coverage checklist (one row per hidden-test family)

| Family | Test file | Status |
|---|---|---|
| Night 0 replay (7 deliveries, ooo `[4,3]`) | `tests/harness/night0.ts` | ☑ |
| 30 concurrent money-out on one account, total > balance | `tests/adversarial/http.test.ts` | ☑ |
| Two sessions, same account ids, interleaved | `tests/adversarial/http.test.ts` | ☑ |
| Duplicate after a RULES_UPDATE replays first answer byte-for-byte | `tests/adversarial/http.test.ts` | ☑ |
| Dropped seq → gap timeout → late copy → `STALE_SEQ` | `tests/adversarial/http.test.ts` | ☑ |
| Gap filled just before the timeout | `tests/adversarial/http.test.ts` | ☑ |
| Several non-adjacent gaps: every answer within ≈ one gap timeout | `tests/adversarial/http.test.ts` | ☑ |
| Mutated events never give 5xx / HTML / hang (fuzz, 400 events) | `tests/adversarial/fuzz.test.ts` | ☑ |
| Compiler wordings from the independent audit (28) | `tests/unit/compile-audit.test.ts` | ☑ |
| 400 then valid copy of the same seq | `tests/adversarial/http.test.ts` | ☑ |
| Every 400 code + `PAYLOAD_MISMATCH` + non-object JSON | `tests/adversarial/http.test.ts` | ☑ |
| `neq`/`not_in` on missing (false), inside `not` (true), bool vs number, `contains_any` Bangla/case, empty lists/groups | `tests/unit/evaluate.test.ts` | ☑ |
| Every feature: window boundary, include-current, missing key | `tests/unit/features.test.ts` | ☑ |
| R-1 / R-2 compile to the RL §1.7 trees; paraphrases | `tests/unit/compile.test.ts`, `compile-paraphrases.test.ts` | ☑ |
| Hold capacity boundary; resolve in-hour doesn't refund; HOLD→APPROVE doesn't consume | `tests/adversarial/http.test.ts` | ☑ |
| Verdicts: release, capture, INTERNAL credit, no-effect cases, `confirmed_fraud` | `tests/adversarial/http.test.ts` | ☑ |
| Freeze then `ACCOUNT_FROZEN`; credits into frozen account | `tests/adversarial/http.test.ts` | ☑ |

## Independent audit (19:10)

A read-only reviewer compared the code with both PDFs. Clean: all 49 feature rows, the 8 built-ins, the
ledger, verdicts and freeze. Fixed:
- **Latency:** non-adjacent gaps were given up one timer after another (5 gaps ⇒ 7.5 s). Each gap is now
  timed from the first event behind it (A5).
- **Compiler:** 28 wordings that compiled wrongly or to an unknown fact (glued clauses, "not counting this
  one", amount filters after "whose amount is", plain-word enums in lists, more stop/freeze forms, empty
  "at least one of" group). A deterministic per-ruleset step budget now bounds compile time (≈ 3.7 s worst).
- **Validation:** `received_at` earlier than `ts` ⇒ `400 INVALID_FIELD` (A12).

## Suite A — rule-language corpus (`tests/unit/compile-corpus.test.ts`)

138 cases in `tests/fixtures/rule-corpus.json`, texts **and** expected trees written by an independent author
from the two PDFs only (no access to `src/`, our tests or docs; nothing derived by running the compiler).
Compared after decision-preserving normalisation (flatten same-kind groups, one-child group = child, child
order ignored, `is_missing` value ignored, undefined facts = one missing fact).
First run 126/138. Root causes fixed in the compiler (expected trees unchanged): equality with a unit
("is 9999 Taka"); "usual city **or** district" split as two conditions; whitespace inside quoted values
collapsed; "if all of these **hold**:" read as the decision; no cues for `event.success`, `event.verdict`,
`event.ref_seq`, `event.old_device_id`, `event.new_device_id`, `event.beneficiary.*`; plain event-type and
verdict words in lists/equality; an ordering on a text field now reads an undefined fact. Now **138/138**.

## Suite B — metamorphic nights (`tests/metamorphic/`)

300 seeded valid nights (seeds 20261210–20261509; 75 with dropped seqs; ~43 000 requests). Each night is
delivered ordered, in shuffled waves with duplicates, as a burst, interleaved with a night reusing its
account ids, and twice. Properties P1–P7 (identical responses, byte-identical resends, STALE_SEQ for late
copies, independent ledger model + money conservation, no 5xx / >8 s / non-JSON) all pass; slowest request
≈ 0.3 s. Mutation check: a planted ledger bug (P6) and a planted sequencer bug (P1, P4) are caught.
Reproduce one night: `METAMORPHIC_SEED=<seed> METAMORPHIC_NIGHTS=1 npx vitest run tests/metamorphic`.

## Known failures / open issues

- Deployed-URL run pending: the user deploys with `deploy/setup.sh` on their VPS.
- Rule wordings outside the desk conventions can still compile to an unknown (always-missing) fact; such a
  leaf is false, so the rule simply does not match.
