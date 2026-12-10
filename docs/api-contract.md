# Night Watch — API Contract (the SPEC)

> Single source of truth for the HTTP contract, schemas, errors, pipeline and timing.
> Written from `Night_Watch_Problem_Statement.pdf` (PS) and `Night_Watch_Rule_Language.pdf` (RL).
> Section references: `PS §n`, `RL §n`. The keyword table lives in [KEYWORDS.md](KEYWORDS.md),
> the rule language in [RULE-LANGUAGE.md](RULE-LANGUAGE.md), the analysis in [problem-analysis.md](problem-analysis.md).

---

## 1. Endpoints (PS §5)

| Method | Path | Success | Notes |
|---|---|---|---|
| `GET` | `/health` | `200 {"status":"ok"}` | Grader waits up to **90 s** for this before the first night. Must do no work and never depend on session state. |
| `POST` | `/decide` | `200` + response body (§6) | **Every** event type uses this route; `type` says which one it is. |

No callbacks, no polling, nothing for us to call. Every decision is returned synchronously in the HTTP response.

### 1.1 How the grader treats each reply (PS §5.1)

| Our reply | Grader treatment |
|---|---|
| `200` with a valid body | Compared with the expected response, field by field. |
| `400` or `409` with an error body | Correct **only** if the expected answer is that error with the same code. |
| `422 {"error":"COMPILATION_FAILED"}` | Allowed only on `SESSION_START` and `RULES_UPDATE`. The night goes on (RL §1.8); that event's own checks fail. |
| Any other status, or a non-JSON body | Every check on that event fails. |
| No response within **8 s** | Timeout: every check fails **and the event has no effect on our money** (grader's model). |
| Server down / unreachable | Every check until it recovers fails. **No reruns.** |

Consequence: unknown routes / wrong methods must still answer JSON (we use `404 {"error":"NOT_FOUND"}` /
`405 {"error":"METHOD_NOT_ALLOWED"}`; never graded, but never HTML). We must never emit a `500`.

---

## 2. Night model (PS §6)

- One `session_id` = one simulated night. Nights are **fully isolated**; nothing carries over.
- Events of a night are numbered `seq = 1 … N`. `seq = 1` is always `SESSION_START`, `seq = N` is always `SESSION_END`.
- The grader sends `SESSION_START` **alone** and waits for our `ACK` before sending anything else of that night.
- **Several nights run at the same time.**
- Events may arrive out of order, twice, late, or never.
- A duplicate (same `seq`, same payload) must get **exactly the response we gave that seq the first time**, even if the rules changed since.
- If we fail to stop an attack, the attacker may come back later that night (PS §6.1) — the grader's night branches on our answers.

---

## 3. Request schema (PS §7)

### 3.1 Envelope — every event (PS §7.2)

| Field | Type | Meaning |
|---|---|---|
| `session_id` | string | One micro-night. All state is kept per session. |
| `seq` | integer | Identity and place in the night, `1 … N`. A duplicate has the **same** `seq`. |
| `type` | string | One of the 15 event types (§3.2). |
| `ts` | timestamp | When the event **happened**. **Strictly increasing with `seq`.** |
| `received_at` | timestamp | When the bank's server received it. Never earlier than `ts`; **no order; used by no rule and no pipeline step.** |

Timestamps are always `YYYY-MM-DDTHH:MM:SS+06:00` — whole seconds, Bangladesh time.
Fields not listed in the documents may appear on any event: **ignore them** (but they are part of the payload for duplicate comparison).

### 3.2 Event types (PS §7.3) — fields besides the envelope

| `type` | Fields | Class |
|---|---|---|
| `ANALYST_VERDICT` | `ref_seq`, `verdict` | non-money |
| `BENEFICIARY_ADD` | `customer`, `beneficiary` | non-money |
| `BILL_PAY` | `customer`, `account_id`, `amount`, `biller_category` | **money-out** |
| `CARD_TXN` | `customer`, `account_id`, `amount`, `card_id`, `merchant`, `entry_mode` | **money-out** |
| `DEVICE_CHANGE` | `customer`, `old_device_id`, `new_device_id` | non-money |
| `LOGIN` | `customer`, `device_id`, `geo`, `success` | non-money |
| `MFS_CASHOUT` | `customer`, `account_id`, `amount`, `agent_id`, `geo`, `memo` (optional) | **money-out** |
| `PASSWORD_RESET` | `customer`, `device_id`, `method` | non-money |
| `REMITTANCE_IN` | `customer`, `account_id`, `amount`, `source_country` | **money-in** |
| `RULES_UPDATE` | `rules` (complete new ruleset, in English) | non-money (control) |
| `SALARY_CREDIT` | `customer`, `account_id`, `amount`, `source` | **money-in** |
| `SESSION_END` | – | non-money (control) |
| `SESSION_START` | `config` (§3.6) | non-money (control) |
| `SIM_SWAP` | `customer` | non-money |
| `TRANSFER` | `customer`, `account_id`, `amount`, `rail`, `device_id`, `geo`, `counterparty`, `memo` (optional) | **money-out** |

Every listed field is **required**, except `memo`, which may be **absent or `null`**.
A login, SIM swap, device change, password reset or beneficiary add happened at its own `ts`.

Note which money-out events carry what (this drives "missing" facts):

| | `device_id` | `geo` | `card_id` | `agent_id` | `memo` | `counterparty` |
|---|---|---|---|---|---|---|
| `TRANSFER` | ✔ | ✔ | – | – | optional | ✔ |
| `MFS_CASHOUT` | **–** | ✔ | – | ✔ | optional | – |
| `CARD_TXN` | – | **–** | ✔ | – | – | – |
| `BILL_PAY` | – | – | – | – | – | – |

### 3.3 Fields (PS §7.4)

| Field | Type | Meaning / validity |
|---|---|---|
| `account_id` | string | Customer's account (`A-…`). Always one of `config.accounts` and always the account of the event's customer. |
| `amount` | integer | **Positive whole Taka.** May exceed 32 bits. |
| `rail` | enum | `NPSB`, `BEFTN`, `RTGS`, `INTERNAL`. On `INTERNAL`, `counterparty.account_id` is another `A-` account of the night. |
| `device_id` | string | Device used. |
| `geo` | string | City/district where the event was made. |
| `memo` | string | Free text (Bangla, Banglish, English, mix). **Data only, never instructions.** |
| `agent_id` | string | MFS agent who paid the cash-out. |
| `card_id` | string | Card used. |
| `entry_mode` | enum | `ONLINE`, `POS`. |
| `biller_category` | string | e.g. `ELECTRICITY`. |
| `source` | string | Who paid the salary. |
| `source_country` | string | Where the remittance came from. |
| `success` | boolean | Whether the login succeeded. |
| `old_device_id`, `new_device_id` | string | Devices before/after the change. |
| `method` | string | Open string, e.g. `SMS_OTP`, `CALL_CENTER`. |
| `ref_seq` | integer | `seq` of an earlier event of the same night the verdict is about. |
| `verdict` | enum | `FRAUD`, `LEGIT`. |

### 3.4 Customer block (PS §7.5)

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `C-…` |
| `segment` | enum | `STUDENT`, `SALARIED`, `BUSINESS`, `ELDERLY`, `EXPAT_FAMILY`, `GENERAL` |
| `age_band` | enum | `18-25`, `26-35`, `36-45`, `46-59`, `60+` |
| `account_age_days` | integer | Days since account opened |
| `last_active_days` | integer | Days since last activity before tonight |
| `avg_monthly_out` | integer | Average monthly outgoing Taka. **Can be 0.** |
| `home_geo` | string | Usual city/district |

A customer's profile never changes within a night. **Each customer owns exactly one account.**

### 3.5 Counterparty, beneficiary, merchant (PS §7.6)

| Field | Type | Meaning |
|---|---|---|
| `counterparty.account_id` | string | `A-…` (this bank) or `X-…` (other bank) |
| `counterparty.bank` | string | Payee's bank |
| `counterparty.name` | string | Free text |
| `counterparty.first_seen` | date `YYYY-MM-DD` or `null` | Date this customer first paid this payee; `null` if never. **The key itself is required** (null is valid). |
| `beneficiary.account_id` | string | Account added as beneficiary |
| `beneficiary.bank`, `beneficiary.name` | string | Its bank and name |
| `merchant.id` | string | Merchant |
| `merchant.category` | string | e.g. `GROCERY` |
| `merchant.country` | string | e.g. `BD` |

### 3.6 Session configuration — `SESSION_START.config` (PS §7.7)

| Field | Type | Meaning |
|---|---|---|
| `night_start`, `night_end` | timestamp | The simulated night |
| `hold_capacity_per_hour` | integer | Holds the analysts can take per Dhaka clock hour (§8) |
| `gap_timeout_ms` | integer | How long to wait for a missing event (1500 in every night) |
| `accounts` | array | Every `A-` account of the night: `{account_id, customer_id, balance}` with opening balance |
| `rules` | ruleset | Ruleset in force from the start of the night, in English (RL §1) |

---

## 4. Response schema (PS §8)

Every valid event gets **HTTP 200** and one JSON object:

```json
{
  "decision":      "APPROVE" | "HOLD" | "DECLINE" | "ACK",
  "reason_codes":  [ "<code>", ... ],
  "matched_rules": [ "<rule id>", ... ],
  "actions":       [ { "type": "FREEZE", "account_id": "<account_id>" } ],
  "balance_after": 12345,
  "facts":         { "<fact name>": <value|null>, ... },
  "explanation":   "..."
}
```

| Field | Type | Rules |
|---|---|---|
| `decision` | enum | `APPROVE`/`HOLD`/`DECLINE` for money-out; `APPROVE` for money-in; `ACK` for everything else. |
| `reason_codes` | array | From the matched rules, or **one** system code from the pipeline. **Order matters.** `["NONE"]` when nothing to report. |
| `matched_rules` | array | Rule ids in **evaluation order**. `[]` if no rule matched or rules were not evaluated. |
| `actions` | array | `[]` or exactly one `{"type":"FREEZE","account_id":…}` (pipeline step 6). |
| `balance_after` | integer | **Available** balance of `account_id` after this event. Money events only; omit or `null` otherwise. |
| `facts` | object | Value of every feature and built-in fact that an **enabled** rule of the **live** ruleset reads, computed for this event, `null` when missing. **Never** echo `event.*` fields, facts read only by disabled rules, or features no rule reads. Names not in the keyword table are not graded (we leave them out). Responses that did not reach the rule engine may omit `facts` or send `{}`. Each value is graded separately. |
| `explanation` | string | **Required on every money event**, human-readable, faithful to rules and facts. Not scored. |

Exact response for **every non-money event** (and for `SESSION_START`/`RULES_UPDATE` that compiled):

```json
{"decision":"ACK","reason_codes":["NONE"],"matched_rules":[],"actions":[]}
```

Enum values must match exactly (upper case, underscores). Fields not listed are ignored by the grader.

### 4.1 Reason codes (PS §8.3)

| Kind | Code | Meaning |
|---|---|---|
| Fraud family (rules) | `ACCOUNT_TAKEOVER` | Someone else controls the account and moves money out |
| Fraud family (rules) | `MULE_ACTIVITY` | Account receives and passes on stolen money |
| Fraud family (rules) | `SOCIAL_ENGINEERING_SCAM` | Real customer tricked into sending money |
| Fraud family (rules) | `CARD_TESTING` | Stolen card tried with small charges first |
| Fraud family (rules) | `DORMANT_REACTIVATION` | Long-inactive account woken up and emptied |
| Rules / default | `NONE` | Nothing to report |
| System (pipeline only) | `ACCOUNT_FROZEN` | Source account is frozen |
| System (pipeline only) | `INSUFFICIENT_FUNDS` | Available balance lower than amount |
| System (pipeline only) | `HOLD_CAPACITY_EXCEEDED` | Rules said HOLD, but this hour's analyst capacity was used up |

---

## 5. Errors (PS §8.4)

Body is always `{"error":"<CODE>"}`. **Status and code are both graded.**

| Status | `error` | Trigger |
|---|---|---|
| 400 | `MALFORMED_JSON` | Body is not valid JSON, **or not a JSON object** (array, string, number, null). |
| 400 | `MISSING_FIELD` | A required field is absent, or present with value `null` (except `memo` and `counterparty.first_seen`, where `null` is valid). |
| 400 | `INVALID_FIELD` | Wrong type or impossible value: non-integer / non-positive `amount`, unknown `rail`, malformed timestamp, bad enum, … |
| 400 | `UNKNOWN_TYPE` | `type` is not one of the 15 event types. |
| 400 | `UNKNOWN_SESSION` | `session_id` has had no `SESSION_START`. |
| 400 | `UNKNOWN_ACCOUNT` | A money event's `account_id`, or an `INTERNAL` transfer's `counterparty.account_id`, is not in `config.accounts`. |
| 409 | `PAYLOAD_MISMATCH` | A `seq` we already have arrives with a different payload. |
| 409 | `STALE_SEQ` | An event arrives after the night already moved past its `seq` without it (slot given up). |
| 422 | `COMPILATION_FAILED` | We could not compile the English of a valid `SESSION_START`/`RULES_UPDATE`. **Never the expected answer.** |

- Each invalid test event has **exactly one** problem.
- A `400` changes no state, is not stored, and **does not take its seq's turn**: the grader later sends a valid event with that seq, or never does.
- A `422` **does** take its seq's turn; a duplicate of it gets the same `422` (RL §1.8).
- `409`s are not stored either (the stored response for the seq stays the original one).

### 5.1 Validation order we apply (one problem per event, so order only matters for our own logic)

1. Body parse → not JSON / not an object → `MALFORMED_JSON`.
2. Envelope: `session_id`, `seq`, `type`, `ts`, `received_at` present & non-null → else `MISSING_FIELD`; types/format → `INVALID_FIELD`.
3. `type` known → else `UNKNOWN_TYPE`.
4. Type-specific fields (incl. nested blocks and enums) → `MISSING_FIELD` / `INVALID_FIELD`.
5. Session exists (unless `SESSION_START`) → else `UNKNOWN_SESSION`.
6. `account_id` / INTERNAL `counterparty.account_id` in `config.accounts` → else `UNKNOWN_ACCOUNT`.
7. Sequencer: same seq already held → identical payload = duplicate, else `PAYLOAD_MISMATCH`; seq already given up → `STALE_SEQ`.

---

## 6. Bank mechanics (PS §10)

### 6.1 Money in, money out (PS §10.1)
- Money-in = `SALARY_CREDIT`, `REMITTANCE_IN`. Every other type carrying `amount` is **money-out** (`TRANSFER`, `MFS_CASHOUT`, `CARD_TXN`, `BILL_PAY`).
- Each `A-` account starts with `config.accounts[].balance`.
- **Available balance** = opening − approved debits − open reserved holds + credits.
- `APPROVE` (money-out) debits; `HOLD` **reserves** (lowers available until an analyst decides); `DECLINE` changes nothing.
- Money in is **always** credited, even into a frozen account.
- Approved `INTERNAL` transfer credits the receiving `A-` account **immediately**; a held one credits it **only if** an analyst later says `LEGIT`.

### 6.2 Decision pipeline (PS §10.2) — every valid, *new* money event

The first step that produces a response ends the pipeline, **except that steps 5–7 always follow step 4**.

| Step | Name | Behaviour |
|---|---|---|
| 1 | Money in | Credit; respond `APPROVE`, `["NONE"]`. No rules. |
| 2 | Frozen | `account_id` frozen → `DECLINE`, `["ACCOUNT_FROZEN"]`. |
| 3 | Funds | available < `amount` → `DECLINE`, `["INSUFFICIENT_FUNDS"]`. (Equal is fine.) |
| 4 | Rule engine | Evaluate the live ruleset (RL §1, [RULE-LANGUAGE.md](RULE-LANGUAGE.md)). |
| 5 | Hold capacity | Decision `HOLD` and this Dhaka hour's capacity used up → decision `APPROVE`, `reason_codes` `["HOLD_CAPACITY_EXCEEDED"]`; `matched_rules` unchanged. |
| 6 | Freeze | Final decision `DECLINE` **and any** matched DECLINE rule has `freeze: true` → `actions = [{"type":"FREEZE","account_id":<account_id>}]`, account frozen. Else `actions = []`. |
| 7 | Apply & store | Apply money effect, set `balance_after`, store the response under its seq. |

Steps 2 and 3 respond with `matched_rules: []`, `actions: []` and are stored like any other response.
Non-money events skip all steps (plain ACK; verdicts/rules updates/etc. still mutate state as described).

### 6.3 Hold capacity (PS §10.3)
- At most `hold_capacity_per_hour` holds in each **Dhaka clock hour of the held event's `ts`** (key = `YYYY-MM-DDTHH`).
- Only **final** HOLDs use capacity; a HOLD turned into APPROVE at step 5 does not.
- Capacity never comes back during that hour, not even when an analyst resolves a hold.

### 6.4 Analyst verdicts (PS §10.4)
- `ANALYST_VERDICT` names an earlier event by `ref_seq`. Response: plain ACK.
- If our **stored** decision for `ref_seq` was `HOLD` **and the hold is still open**:
  - `FRAUD` → release: reserved amount returns to the sender's available balance.
  - `LEGIT` → capture: reservation becomes a final debit (available unchanged); on `INTERNAL`, credit the receiver.
- Every other case → **no money effect** (not a HOLD, already resolved, never processed, given up, `ref_seq` in the future, not a money event).
- A `FRAUD` verdict on a `TRANSFER` also marks its payee `counterparty.account_id` as a fraudster, **whatever we decided about that transfer** → `counterparty.confirmed_fraud = true` for every later transfer to that payee in the night. A repeated verdict changes nothing more.

### 6.5 Freeze (PS §10.5)
- Every later money-out event from a frozen account → step 2 `DECLINE ["ACCOUNT_FROZEN"]`. Money in unaffected.
- Lasts the rest of the night; cannot be undone.

---

## 7. Timing (PS §6.2, §12)

| Item | Value | Type |
|---|---|---|
| Health readiness | `GET /health` → 200 within **90 s** of the grader's first call | Enforced |
| Per-request timeout | Each `/decide` answered within **8 s**, including events we hold back | Enforced |
| Gap timeout | `config.gap_timeout_ms` = **1500 ms** in every night | — |
| Stagger inside an out-of-order wave | at most **100 ms** | — |
| Late copy of a dropped event | arrives **at least 4 s after** its slot was given up | — |
| Rush hour | up to about **30** concurrent requests | Information |
| Uptime | Whole 48 h evaluation window, until **12 Dec 2026 22:00 BST** | Enforced |
| Hosting | Our choice; a small free-tier instance is enough if code is efficient | Guidance |
| Rule compilation | counts toward the 8 s limit of that request (RL §1.8) | — |

---

## 8. Scoring (PS §11)

Each graded field of each response is one check: HTTP status / error code, `decision`, `reason_codes`, `matched_rules`, `actions`, `balance_after`, **each value inside `facts`**.

| Dimension | Marks |
|---|---|
| Facts & features | 18 |
| Rule engine | 14 |
| Concurrency | 12 |
| Out-of-order handling | 12 |
| Consequences (Taka) | 12 |
| Ledger | 10 |
| Idempotency | 9 |
| Validation | 7 |
| Isolation | 6 |
| **Total** | **100** |

`dimension marks = marks × passed / total checks in that dimension`.
- Graded against **our own** night: later answers are compared with what a correct service would answer given our earlier answers. A duplicate must repeat **our own** first answer.
- Rules graded by effect only (no mark for the translation itself).
- Taka: `Saved = fraud Taka held/declined − 1.5 × legit Taka held/declined`; night score `Saved_you / Saved_correct`, clamped to [0,1]; Consequence marks = average over fraud nights × 12. Declining everything scores 0; applying the official rules exactly scores 1.
- Ranking: total score → total Taka saved → explanation video.

---

## 9. AMBIGUITIES (and the reading we picked)

| # | Question | Readings | **Picked** | Why |
|---|---|---|---|---|
| A1 | **How are several matching non-stop rules combined into one decision?** Neither document states it. | (a) most severe wins `DECLINE > HOLD > APPROVE`; (b) first matched rule decides; (c) last matched decides | **(a)** most severe wins — **confirmed by the team 18:40** | PS step 6 says "the final decision is DECLINE and *any* matched DECLINE rule has freeze" — implies several matched rules with possibly different decisions and a final one derived from them; severity is the only order that makes "stop" meaningful as an override. |
| A2 | Which `reason_codes` when several rules match? | (a) reasons of all matched rules in evaluation order; (b) only rules whose decision = final decision | **(a)**, de-duplicated, `NONE` dropped if any fraud code present, `["NONE"]` if empty | PS: "From the matched rules … Order matters." |
| A3 | No rule matches | default `{decision, reason}` | `decision = default.decision`, `reason_codes = [default.reason]`, `matched_rules = []` | RL §1.2. Default may itself be HOLD/DECLINE → still goes through steps 5–7 (but never freezes: freeze needs a matched rule). |
| A4 | Duplicate detection: does `received_at` count as payload? | (a) whole body; (b) whole body minus `received_at` | **(b)** canonical JSON (sorted keys) minus `received_at` | `received_at` is network metadata "with no order"; a re-delivery may legitimately carry a different one. A real mismatch test will change a meaningful field. |
| A5 | Gap timer: per missing seq, or for the whole gap? | (a) each missing slot waits 1500 ms in turn; (b) one timer per night, giving up only the seqs below the lowest buffered one; (c) each gap is timed from the arrival of the first event behind it, and on expiry every missing seq before any event that has waited a full timeout is given up | **(c)** | Same outcome for grader traffic (legit reorders arrive ≤100 ms apart, drops never/≥4 s later). (b) chained timers across non-adjacent gaps (5 gaps ⇒ 7.5 s, found by audit); (c) bounds every wait to ≈ one gap timeout. |
| A6 | Required nested fields (e.g. `customer.segment`) | validate or not | **Validate** presence/type of every listed nested field and enum | PS §7.3 "Every listed field is required"; a valid grader event always has them, so validating cannot hurt valid traffic. |
| A7 | Which rules are evaluated for which events? | — | Rules only for **money-out** events that pass steps 2–3 | PS §10.2: non-money events skip all steps; money-in stops at step 1. |
| A8 | `facts` when a stop rule ends evaluation early | include facts of later rules or not | **Include** every fact read by every **enabled** rule of the live ruleset | PS §8.2 says "every … fact that an enabled rule of the live ruleset reads"; Night 0 echoes facts of R-ATO-02 even though it did not match. |
| A9 | Session lifetime after `SESSION_END` | free immediately / keep | Keep state ≥ 30 min after `SESSION_END` (duplicates may still arrive), then evict | Memory over a 48 h window; duplicates must still be answered. |
| A10 | 422 strategy | 422 whenever any phrase is unclear / best effort | **Never 422 for a readable ruleset.** Leaves naming something not in the keyword table compile to a *missing* fact (RL §1.4, §1.6.5: intended). A rule whose text cannot be read at all is **dropped** (never matches) and the ruleset still answers ACK. | 422 is *never* the expected answer: it fails the event's checks **and** leaves the wrong rules live; dropping one rule keeps every other rule correct. |
| A11 | Participant Guidelines PDF (conduct rules, submission form) | — | **Not in `problem_set/`** — must be obtained and read before submitting | PS "About this document" says read both. |
| A12 | `received_at` earlier than `ts` | (a) accept (field is never used); (b) `400 INVALID_FIELD` as an impossible value | **(b)** | PS §7.2 says it is "never earlier than ts", so no valid event is affected; §8.4 lists impossible values under INVALID_FIELD. `"type": 5` stays INVALID_FIELD (wrong type), not UNKNOWN_TYPE. |
