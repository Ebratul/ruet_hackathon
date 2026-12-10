# Night Watch — Test Report

> Updated at the end of every phase. Harness: `tests/harness/night0.ts`; unit/adversarial: `npm test`.
> Always record results against the **deployed** URL as well as localhost.

## Phase log

| Phase | Time | Target | Night 0 checks (passed/total) | Unit / adversarial | p50 / max latency `/decide` | Commit |
|---|---|---|---|---|---|---|
| 0 Analysis | 18:22 | – | – | – | – | `b1a050b` |
| 1 Skeleton | 18:33 | localhost | 32/40 (ACK placeholder) | – | 2 ms / 35 ms | `da8120b` |
| 2–3 Sequencer, ledger, facts, features | 18:47 | localhost | 33/40 (no compiler yet) | – | 2 ms / 42 ms | `0441221` |
| 3 Facts & features | | | | | | |
| 4 Compiler | 18:53 | localhost | **40/40** | 2 compile tests | 2 ms / 49 ms | `97357b8` |
| 5 Mechanics | | | | | | |
| 6 Adversarial | 19:00 | localhost | 40/40 | **53/53** (unit + HTTP adversarial) | – | `3482969` |
| 7 Final (deployed) | | | | | | |

## Coverage checklist (one row per hidden-test family)

| Family | Test file | Status |
|---|---|---|
| Night 0 replay (7 deliveries, ooo `[4,3]`) | `tests/harness/night0.ts` | ☑ |
| 30 concurrent money-out on one account, total > balance | `tests/adversarial/http.test.ts` | ☑ |
| Two sessions, same account ids, interleaved | `tests/adversarial/http.test.ts` | ☑ |
| Duplicate after a RULES_UPDATE replays first answer byte-for-byte | `tests/adversarial/http.test.ts` | ☑ |
| Dropped seq → gap timeout → late copy → `STALE_SEQ` | `tests/adversarial/http.test.ts` | ☑ |
| Gap filled just before the timeout | `tests/adversarial/http.test.ts` | ☐ |
| 400 then valid copy of the same seq | `tests/adversarial/http.test.ts` | ☑ |
| Every 400 code + `PAYLOAD_MISMATCH` + non-object JSON | `tests/adversarial/http.test.ts` | ☑ |
| `neq`/`not_in` on missing (false), inside `not` (true), bool vs number, `contains_any` Bangla/case, empty lists/groups | `tests/unit/evaluate.test.ts` | ☑ |
| Every feature: window boundary, include-current, missing key | `tests/unit/features.test.ts` | ☑ |
| R-1 / R-2 compile to the RL §1.7 trees; paraphrases | `tests/unit/compile.test.ts`, `compile-paraphrases.test.ts` | ☑ |
| Hold capacity boundary; resolve in-hour doesn't refund; HOLD→APPROVE doesn't consume | `tests/adversarial/http.test.ts` | ☑ |
| Verdicts: release, capture, INTERNAL credit, no-effect cases, `confirmed_fraud` | `tests/adversarial/http.test.ts` | ☑ |
| Freeze then `ACCOUNT_FROZEN`; credits into frozen account | `tests/adversarial/http.test.ts` | ☑ |

## Known failures / open issues

- Gap filled just before the timeout: covered implicitly by the ooo test, no dedicated timing test.
- Deployed-URL runs pending (VPS deploy in progress).
