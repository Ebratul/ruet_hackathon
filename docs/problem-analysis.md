# Night Watch — Problem Analysis

> Byte City AI Hackathon, Mission 01 (RUET CSE Fest 2K27). Build window **10 Dec 2026 18:00–22:00 BST**;
> evaluation **10 Dec 22:00 → 12 Dec 22:00** (service must stay up). Contract details: [api-contract.md](api-contract.md).

## 1. The problem in one paragraph

We run **Night Watch**, a bank's real-time fraud **rule engine**, as one HTTPS service with `GET /health` and
`POST /decide`. A grader streams many small simulated "nights" (sessions) concurrently. Each event must be put
in `seq` order, applied to per-night bank state (balances, holds, freezes, history), judged against a
ruleset that arrives as **spoken English** and can be **replaced mid-night**, and answered synchronously with
the **one** correct JSON response. Delivery is messy: out of order, duplicated, late, or lost.

## 2. The four hard parts (PS §3) and what each one means for the code

| Twist | Engineering consequence |
|---|---|
| Rules are spoken and change | A deterministic English → rule-tree compiler driven by the keyword table; history recorded from seq 1 so a feature first read after a `RULES_UPDATE` still sees the whole night. |
| Money is real | A per-account ledger of *available* balance; HOLD reserves; a fully **synchronous** critical section so 30 concurrent requests can't overdraw. |
| Delivery is messy | A per-session sequencer: buffer early seqs, wait ≤ `gap_timeout_ms` for gaps, give up slots, `STALE_SEQ` for late copies, idempotent replay of stored responses, `PAYLOAD_MISMATCH`. |
| Mistakes have consequences | Nothing special to build — the grader branches the night on our answers. Applying the official rules **exactly** scores Taka 1.0 even when the rules are "wrong". |

## 3. Night 0 (P-03, session S-014) walked through

Deliveries in grader order; waves: one out-of-order wave `[4, 3]`.

| seq | type | ts | delivered | expected | What it proves |
|---|---|---|---|---|---|
| 1 | `SESSION_START` | 22:30 | alone | ACK | Ruleset R-1 (one rule, R-ATO-02) compiles. Account A-113 opens at 80000. Capacity 5/h. |
| 2 | `LOGIN` fail, D-ff02, Dhaka | 22:40 | seq | ACK | Non-money: ACK, but **recorded in history**. |
| 4 | `SIM_SWAP` | 23:05 | ooo, **first** | ACK | Arrives before seq 3 ⇒ must be **buffered** until 3 arrives (≤100 ms later), not processed early. |
| 3 | `LOGIN` fail | 23:03 | ooo, second | ACK | Fills the gap; then 3 and 4 are processed in seq order and both requests are answered. |
| 5 | `RULES_UPDATE` (R-2) | 23:10 | seq | ACK | Complete replacement: R-ATO-02 reworded (outcome-first) + new R-ATO-03 reading `f.failed_logins_45m` — a feature **no earlier rule read**, yet it must count logins from seq 2–3. |
| 6 | `TRANSFER` 15000 NPSB to X-771 (`first_seen: null`) | 23:20 | seq | **HOLD** `["ACCOUNT_TAKEOVER"]` `["R-ATO-03"]` `[]` `balance_after: 65000` | See below. |
| 7 | `SESSION_END` | 23:30 | seq | ACK | |

Seq 6 in detail:
- `f.mins_since_sim_swap = floor((23:20 − 23:05)/1 min) = 15` (needs seq 4 processed in order).
- `counterparty.is_new = true` (`first_seen` null).
- `f.out_count_10m = 0` (no earlier outgoing payments).
- `f.failed_logins_45m = 2` (22:40 and 23:03 both in `[22:35, 23:20]`).
- R-ATO-02: `15 ≤ 60 ✔`, `is_new ✔`, `any(15000 ≥ 50000 ✘, 0 ≥ 1 ✘) = ✘` ⇒ no match.
- R-ATO-03: `2 ≥ 2 ✔`, `15 ≤ 60 ✔` ⇒ HOLD / ACCOUNT_TAKEOVER, continue. No more rules.
- Capacity: hour 23 has 0/5 used ⇒ stays HOLD; uses 1.
- Ledger: HOLD reserves ⇒ available 80000 − 15000 = **65000**.
- `facts` = exactly the 4 non-`event.*` keywords read by enabled rules: `event.amount` is read by R-ATO-02 but **not echoed**; `f.mins_since_sim_swap` is read twice but echoed once; R-ATO-02's facts are echoed although it did not match.

Night 0 metadata: `saved_reference = -22500 = −1.5 × 15000` ⇒ this transfer was actually **legitimate**, and
the correct service still holds it. Lesson: never "improve" on the rules (RL street tip). `night_taka: null`
because P-03 has no fraud (Taka is scored only on fraud nights).

## 4. Scoring strategy

| Dimension | Marks | What earns it | Needs compiler? |
|---|---|---|---|
| Facts & features | 18 | every value in `facts` (49 features + 8 built-ins, null rules, inclusion flags) | partly (which keywords are echoed) |
| Rule engine | 14 | decision, reason_codes, matched_rules, actions | yes |
| Concurrency | 12 | ledger correctness under bursts of ~30 | no |
| Out-of-order | 12 | buffering, gap timeout, STALE_SEQ | no |
| Consequences (Taka) | 12 | exact rule application | yes |
| Ledger | 10 | balance_after, holds, verdicts, INTERNAL credits | no |
| Idempotency | 9 | byte-identical replay, PAYLOAD_MISMATCH | no |
| Validation | 7 | 400 codes | no |
| Isolation | 6 | per-session state | no |

**43 marks (Concurrency + Out-of-order + Idempotency + Ledger) need no compiler at all** — they come first.
A service that returns the default for everything but never crashes, never times out and keeps perfect
ordering/ledger beats a half-built compiler that 500s.

## 5. What the hidden nights will probably test (author's view)

- **Concurrency:** a rush of ~30 money-out events on one account whose total exceeds the balance; correct = exactly the ones that fit *in seq order* are approved.
- **Out-of-order:** waves like `[7,5,6]`; a dropped seq (wait 1500 ms then give up); a late copy ≥ 4 s later ⇒ `409 STALE_SEQ`; an invalid 400 followed by the valid copy of the same seq.
- **Idempotency:** duplicate after a `RULES_UPDATE` that would decide differently ⇒ replay the first answer; duplicates of 400s are not stored (re-validate), duplicates of 422 ⇒ 422 again; same seq, different amount ⇒ `PAYLOAD_MISMATCH`.
- **Ledger:** HOLD then `ANALYST_VERDICT` FRAUD (release) / LEGIT (capture); verdict on a non-HOLD / on an already resolved hold / on a future seq ⇒ no money effect; INTERNAL transfers crediting the other account immediately vs. on LEGIT; credits into a frozen account.
- **Facts:** each feature at window boundaries (exactly W minutes ⇒ included), include-current features, missing keys (card features on a transfer ⇒ `null`), declined events still counting in history, features first used after an update.
- **Rule engine:** `neq`/`not_in` on missing facts (false) and inside `not` (true); boolean vs number; Bangla + mixed case in `contains_any`; empty lists/groups; priority ties broken by id; disabled rules; stop semantics; hold-capacity exhaustion (`HOLD_CAPACITY_EXCEEDED`, matched_rules unchanged); freeze then `ACCOUNT_FROZEN`.
- **Validation:** one test per 400 code; non-object JSON body; `memo: null` and `first_seen: null` are **valid**.
- **Isolation:** two nights with the same account ids and different balances, interleaved.

## 6. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Compiler misses a hidden wording | Rule engine 14 + Taka 12 + some facts | Signature-based subject resolution built from the keyword-table *meanings*; many paraphrase tests; unknown subject ⇒ missing fact, never crash; 422 only on structural failure. |
| Hosting sleeps / restarts | All dimensions during downtime; restart wipes in-memory nights | Single always-on instance (no auto-sleep, no autoscale); external uptime monitor on `/health` for 48 h. |
| An `await` inside the money critical section | Overdrafts under bursts (Concurrency 12, Ledger 10) | Sequencer awaits happen **before** a fully synchronous `processEvent()`; code review rule + test with 30 concurrent requests. |
| Timezone bugs (`new Date`, local TZ) | `txn.hour`, windows, capacity hour | Parse the fixed `+06:00` format with a regex into epoch seconds; never use local time; hook greps for `new Date(`. |
| A crash / 500 | Every check on that event (and a stuck sequencer) | Compute the whole decision first, mutate state in one place at the end (step 7), so a thrown error leaves state untouched; top-level catch still answers JSON and lets the sequencer advance; log loudly. |
| Time (4 h build window) | Unfinished phases | Phase priority list in [implementation-plan.md](implementation-plan.md); deploy in Phase 1. |

## 7. Decisions taken

- **TypeScript on Node.js 24, Express 5**, single process, in-memory state, no database. Body read as raw text and parsed by us (exact `MALFORMED_JSON` control).
- **Deterministic compiler**, no LLM call inside `/decide` (determinism + 8 s limit + no external dependency during the 48 h window).
- Ambiguities and the readings we picked: [api-contract.md §9](api-contract.md#9-ambiguities-and-the-reading-we-picked).
