# Night Watch — Rule Language & Compiler Design

> From `Night_Watch_Rule_Language.pdf` §1. Fact keywords are in [KEYWORDS.md](KEYWORDS.md).
> Compiler code: `src/modules/rules/` (compile = English → tree, evaluate = tree × facts → outcome).

## 1. What arrives vs. what we build (RL §1.1–§1.2)

Received (JSON): `ruleset { version, default:{decision, reason}, rules:[{id, priority, enabled, text}] }`.
Only `version`, `default`, `id`, `priority`, `enabled` are JSON. Condition, outcome and stop flag are **inside `text`**.

Compiled:
```
rule      { id, when: condition, then: { decision, reason, freeze }, stop }
condition { fact, op, value } | { all: [condition…] } | { any: [condition…] } | { not: condition }
```

| Field | Meaning |
|---|---|
| `version` | Name, for logs only |
| `default` | `{decision, reason}` used when no rule matches |
| `id` | Unique in ruleset; echoed in `matched_rules`; **never mentioned in a text** |
| `priority` | **Lower first**; ties by `id` ascending **codepoint** order (plain `<` on JS strings compares UTF-16 units — use a codepoint compare) |
| `enabled` | `false` ⇒ skipped completely (not evaluated, its facts not echoed) |
| `then.decision` | `APPROVE`, `HOLD`, `DECLINE` |
| `then.reason` | a fraud family or `NONE` |
| `then.freeze` | only on DECLINE rules; not said ⇒ `false` |
| `stop` | if this rule **matches**, no later rule is evaluated; non-matching stop rule has no effect; **always said** |

Rulesets from the grader are always well-formed, ≤ 5 nesting levels, follow §1.7. We never validate rulesets.
**A rule may on purpose mention something the keyword table does not define** ⇒ that leaf reads a missing fact.

## 2. Conditions and operators (RL §1.3–§1.4)

| Form | True when |
|---|---|
| `{fact, op, value}` | comparison is true |
| `{all:[…]}` | every child true; **empty `all` is true** |
| `{any:[…]}` | at least one true; **empty `any` is false** |
| `{not:c}` | child false |

Every condition is exactly true or false; nothing raises.

| Operator | `value` type | True when |
|---|---|---|
| `eq`, `neq` | same JSON type as the fact | equal / not equal; strings exact (case-sensitive, no trim) |
| `gt`, `gte`, `lt`, `lte` | integer | numeric comparison; fact must be a number |
| `in`, `not_in` | array | fact equals one / none of the elements; empty: `in` false, `not_in` true; element of a different type never equals |
| `contains_any` | array of strings | after **NFC + lower-case on both sides**, fact contains some element as substring; empty array false; `""` element matches any present string; non-string fact ⇒ false |
| `is_missing` | ignored | fact missing or `null` |

**Missing / type-mismatch rule (the trap):** for every operator except `is_missing`, the leaf is **false** if the fact is missing, `null`, or of a type the operator/value does not accept — **including `neq` and `not_in`**. A surrounding `not` turns that false into true (intended). Booleans are not numbers: `counterparty.is_new eq 1` never matches.

Evaluation algorithm (`evaluate.ts`):
```
leaf(f, op, v):
  x = facts[f]                                 // undefined ⇒ missing
  if op == is_missing: return x is undefined or null
  if x is undefined or null: return false
  eq/neq:     typeof x == typeof v (and neither is array/object) ? (x === v) / (x !== v) : false
  gt..lte:    typeof x == number && typeof v == number ? compare : false
  in/not_in:  Array.isArray(v) ? some(e => sameType(e,x) && e === x) / !some(...) : false
              (not_in with a mismatched fact type still false via the missing/type rule: fact must be a scalar)
  contains_any: typeof x == string && Array.isArray(v) ? v.some(e => typeof e == string && norm(x).includes(norm(e))) : false
```

## 3. Running a ruleset (RL §1.1, PS §10.2 step 4)

1. Take **enabled** rules, sort by `(priority asc, id codepoint asc)`.
2. For each rule: evaluate `when`. If true ⇒ append `id` to `matched_rules`, remember its `then`; if `stop` ⇒ break.
3. If nothing matched ⇒ `decision = default.decision`, `reason_codes = [default.reason]`.
4. Else ⇒ `decision` = most severe of the matched decisions (`DECLINE > HOLD > APPROVE`) — **see AMBIGUITY A1 in [api-contract.md](api-contract.md#9-ambiguities-and-the-reading-we-picked)**; `reason_codes` = matched reasons in evaluation order, de-duplicated, `NONE` dropped when any fraud code exists, `["NONE"]` if empty (A2).
5. `freeze` candidate = final decision is DECLINE and any matched DECLINE rule has `freeze: true` (PS step 6).
6. `facts` = every non-`event.*` keyword read by **any enabled rule** (whether or not it was reached), computed for this event, `null` when missing; keywords not in the table are left out.

## 4. How the desk speaks (RL §1.7) — conventions we can rely on

| What | Convention |
|---|---|
| Names | Never a code name, rule id, field or event-type keyword. Everything named by its **meaning**, with enough detail that exactly **one** keyword fits. Outgoing payments always said with their four kinds. The phrasing follows the "Meaning" column of the keyword table. |
| Numbers | Digits, exactly as in the rule (`50000`, `60`, `-5`); never spelled out, rounded, abbreviated (`50k`, "an hour") or with separators. "Taka"/"minutes" may follow. |
| Open text values | Memo words, names, places, merchant/biller categories, reset methods: **in double quotes, exact** (case, spacing, Bangla kept). |
| Published enum values | Rails, segments, age bands, entry modes, verdicts may be said in plain words that fit exactly one value: "sent by RTGS", "elderly customers", "aged 60 or more" ⇒ `"60+"`. |
| Types | Booleans `true`/`false`; `null` is `null`. If the value's type differs from the fact's, the type is named: "the number 1", "the string \"7000\"". |
| Boundaries | `gte`: "X or more", "at least X" · `lte`: "X or less", "no more than X" · `gt`: "more than X" · `lt`: "less than X". **Never** over/under/above/below/up to/within/between/around/about. |
| Not & missing | `neq`: "is not equal to", "is something other than" · `not`: "it is not the case that …", said once over the whole group · `is_missing`: "is missing or null" · "unless" never used. |
| Lists | Every element in order: "is one of", "is none of" (also for one element: "is none of these: \"BD\"") · "is not equal to" is only ever `neq` · `contains_any`: "contains any of these, ignoring case: …" · empties said explicitly: "one of an empty list of values, which is never true", "all of an empty list of conditions are met, which is always true". |
| Grouping | Never a bare "A and B or C". Nested groups: "both … and …", "either … or …", "all of these: …", "any one of these: …", or a spoken list ("three things: …"). |
| Nothing extra | Every condition part is said, nothing else: no purpose statement, no extra condition. |
| Wording varies | Outcome first or last, one sentence or two; the same rule is reworded after an update. Only meaning is fixed. |

### Outcome vocabulary (form may vary, never the word)

| Part | Words ⇒ value |
|---|---|
| Decision | "approve it" ⇒ `APPROVE` · "hold it (for the analysts)" ⇒ `HOLD` · "decline it" ⇒ `DECLINE` (said even when equal to default) |
| Reason | "as an account takeover" ⇒ `ACCOUNT_TAKEOVER` · "as mule activity" ⇒ `MULE_ACTIVITY` · "as a social engineering scam" ⇒ `SOCIAL_ENGINEERING_SCAM` · "as card testing" ⇒ `CARD_TESTING` · "as a dormant reactivation" ⇒ `DORMANT_REACTIVATION` · "with no fraud reason" ⇒ `NONE` |
| Freeze | "(and) freeze the account" ⇒ `freeze: true`; absent ⇒ `false` |
| Stop | "(and) don't check any further rules" ⇒ `true` · "(and) keep checking the rest" ⇒ `false` — always said |

"stop", "block", "reject", "flag", "allow" are never used for an outcome.

## 5. Phrase → structure table (compiler input)

| Phrase pattern | Structure |
|---|---|
| "X or more", "at least X" | `gte X` |
| "X or less", "no more than X" | `lte X` |
| "more than X" | `gt X` |
| "less than X" | `lt X` |
| "is X", "equals X", "is equal to X" | `eq X` |
| "is not equal to X", "is something other than X" | `neq X` |
| "is one of A, B, C" | `in [A,B,C]` |
| "is none of (these:) A, B" | `not_in [A,B]` |
| "contains any of these, ignoring case: A, B" | `contains_any [A,B]` |
| "is missing or null" | `is_missing` |
| "it is not the case that …" | `not { … }` over the whole following group |
| "both A and B", "all of these: …", "N things (come together): …", top-level "A, and B" | `all` |
| "either A or B", "any one of these: …" | `any` |
| "on top of both of those …" | the following clause is one more child of the enclosing `all` |
| "X minutes ago or less" (SIM swap, reset, device change, login, fail, out) | `f.mins_since_* lte X` |
| "has done N or more <things> in the W minutes before this one" | count feature `gte N` |
| affirmative boolean predicate ("it's a transfer to a payee they have never paid before") | `<bool fact> eq true` |
| "the number 1", "the string \"7000\"" | value typed as named |
| `true` / `false` / `null` | JSON literal |
| quoted text `"…"` | string literal, exact |
| plain-word enums ("sent by RTGS", "elderly customers", "aged 60 or more") | `event.rail eq "RTGS"`, `event.customer.segment eq "ELDERLY"`, `event.customer.age_band eq "60+"` |

### Subject → keyword resolution (signature matching, not string lookup)
Each keyword gets a **semantic signature**; the compiler extracts the signature from the subject phrase and looks up the **unique** keyword whose signature equals it. No match ⇒ the leaf reads an *undefined* fact (always missing) — **not** a compile failure.

| Signature slot | Extracted from |
|---|---|
| aggregate | "number of / how many / N or more times / sent N…" ⇒ count · "different / distinct" ⇒ distinct(X) · "total / sum" ⇒ sum · "largest / biggest / highest" ⇒ max · "minutes ago / since" ⇒ mins_since · "the memo / method / new device of the latest …" ⇒ latest |
| event types | "outgoing payments (transfers, MFS cash-outs, card payments or bill payments)" ⇒ OUT4 · "failed to log in / failed logins" ⇒ LOGIN + success=false · "card payments" ⇒ CARD_TXN · "cash-outs" ⇒ MFS_CASHOUT · "bill payments" ⇒ BILL_PAY · "SIM swap" ⇒ SIM_SWAP … |
| filter | "of 10000 or more" ⇒ amount ≥ 10000 · "of 100 or less / at most 100" ⇒ amount ≤ 100 · "to payees never paid before" ⇒ first_seen null · "failed" / "successful" |
| key | "same / this account" ⇒ account_id · "customer" ⇒ customer.id · "card" ⇒ card_id · "device" ⇒ device_id · "payee / receiving account" ⇒ counterparty.account_id |
| window | "in the W minutes before" ⇒ W |
| include current | "including this one / counting this one" ⇒ yes; "before this one" ⇒ no |

Worked example (Night 0, ruleset R-2) — must compile to exactly:
```json
[{ "id":"R-ATO-02",
   "when":{"all":[{"fact":"f.mins_since_sim_swap","op":"lte","value":60},
                  {"fact":"counterparty.is_new","op":"eq","value":true},
                  {"any":[{"fact":"event.amount","op":"gte","value":50000},
                          {"fact":"f.out_count_10m","op":"gte","value":1}]}]},
   "then":{"decision":"DECLINE","reason":"ACCOUNT_TAKEOVER","freeze":true}, "stop":true },
 { "id":"R-ATO-03",
   "when":{"all":[{"fact":"f.failed_logins_45m","op":"gte","value":2},
                  {"fact":"f.mins_since_sim_swap","op":"lte","value":60}]},
   "then":{"decision":"HOLD","reason":"ACCOUNT_TAKEOVER","freeze":false}, "stop":false }]
```
Both R-1's and R-2's wordings of R-ATO-02 must compile to the same tree (outcome-last with "then …" vs. outcome-first with "when three things come together: …").

## 6. Compiler pipeline (deterministic — no LLM in `/decide`)

1. **Normalise**: NFC, unify quotes (`“”` ⇒ `"`), protect quoted literals with placeholders so their content is never parsed.
2. **Split outcome from condition**: find decision verb + reason phrase + optional freeze + stop phrase (outcome may be first or last, may be its own sentence: "Once that matches, don't check any further rules.").
3. **Parse grouping** into a tree using the grouping markers above (bounded recursion ≤ 5 levels).
4. **Parse each leaf**: subject phrase · comparator phrase · value (number / typed literal / quoted string / list / enum word).
5. **Resolve subject** via signatures → keyword or `undefined-fact`.
6. **Cache** the compiled ruleset by a hash of its JSON (repeated rulesets are not recompiled).
7. A rule whose outcome/structure cannot be read is **dropped** (never matches) and the ruleset still answers ACK (AMBIGUITY A10). Unknown subjects are *not* failures; they read missing facts. 422 is only left for a ruleset that cannot be processed at all.

## 7. 422 COMPILATION_FAILED (RL §1.8)

- Success ⇒ plain ACK.
- Failure ⇒ `422 {"error":"COMPILATION_FAILED"}`; the event **still takes its seq's turn**; a duplicate gets the same 422.
- After a failed `SESSION_START`: night exists with config and accounts but **no rules** ⇒ every event reaching the engine gets the ruleset's `default`.
- After a failed `RULES_UPDATE`: the **previous** ruleset stays in force.
- The expected answer is always ACK ⇒ a 422 fails that event's checks and every later decision is graded against the correct rules. Compiling counts toward the 8 s limit.

## 8. Street tip (RL §1.7 box)

Reason codes and memos may *suggest* what a rule is for; **the text decides**. Where they seem to differ, enforce the text exactly even if it looks like a mistake. **Adding fraud checks of our own makes answers wrong.**
