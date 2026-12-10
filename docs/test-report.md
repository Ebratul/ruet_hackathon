# Night Watch — Test Report

> Updated at the end of every phase. Harness: `tests/harness/night0.ts`; unit/adversarial: `npm test`.
> Always record results against the **deployed** URL as well as localhost.

## Phase log

| Phase | Time | Target | Night 0 checks (passed/total) | Unit / adversarial | p50 / max latency `/decide` | Commit |
|---|---|---|---|---|---|---|
| 0 Analysis | 18:50 | – | – | – | – | docs commit |
| 1 Skeleton | | | | | | |
| 2 Sequencer + ledger | | | | | | |
| 3 Facts & features | | | | | | |
| 4 Compiler | | | | | | |
| 5 Mechanics | | | | | | |
| 6 Adversarial | | | | | | |
| 7 Final (deployed) | | | | | | |

## Coverage checklist (one row per hidden-test family)

| Family | Test file | Status |
|---|---|---|
| Night 0 replay (7 deliveries, ooo `[4,3]`) | `tests/harness/night0.ts` | ☐ |
| 30 concurrent money-out on one account, total > balance | `tests/adversarial/concurrency.test.ts` | ☐ |
| Two sessions, same account ids, interleaved | `tests/adversarial/isolation.test.ts` | ☐ |
| Duplicate after a RULES_UPDATE replays first answer byte-for-byte | `tests/adversarial/idempotency.test.ts` | ☐ |
| Dropped seq → gap timeout → late copy → `STALE_SEQ` | `tests/adversarial/ordering.test.ts` | ☐ |
| Gap filled just before the timeout | `tests/adversarial/ordering.test.ts` | ☐ |
| 400 then valid copy of the same seq | `tests/adversarial/ordering.test.ts` | ☐ |
| Every 400 code + `PAYLOAD_MISMATCH` + non-object JSON | `tests/adversarial/validation.test.ts` | ☐ |
| `neq`/`not_in` on missing (false), inside `not` (true), bool vs number, `contains_any` Bangla/case, empty lists/groups | `tests/unit/evaluate.test.ts` | ☐ |
| Every feature: window boundary, include-current, missing key | `tests/unit/features.test.ts` | ☐ |
| R-1 / R-2 compile to the RL §1.7 trees; paraphrases | `tests/unit/compile.test.ts` | ☐ |
| Hold capacity boundary; resolve in-hour doesn't refund; HOLD→APPROVE doesn't consume | `tests/adversarial/holds.test.ts` | ☐ |
| Verdicts: release, capture, INTERNAL credit, no-effect cases, `confirmed_fraud` | `tests/adversarial/verdicts.test.ts` | ☐ |
| Freeze then `ACCOUNT_FROZEN`; credits into frozen account | `tests/adversarial/freeze.test.ts` | ☐ |

## Known failures / open issues

_None yet._
