# Night Watch — Keyword Table (machine-readable)

> Transcribed from `Night_Watch_Rule_Language.pdf` §1.5, §1.6 and §2. **This is the 18-mark block.**
> `src/modules/features/feature-table.ts` must match the feature table here **row for row**.
> Anything a rule mentions that is not a row of this file reads a **missing** fact (never compute it yourself).

## 0. Shared semantics (RL §1.4–§1.6)

| # | Rule |
|---|---|
| S1 | **History** = every valid, non-duplicate event **already processed** in this night, in `seq` order, **whatever decision it got** (declined, frozen, insufficient-funds and held events all count). Lost, invalid (400) and duplicate deliveries are not in it. "Earlier" = in the history. |
| S2 | A feature sees **everything that already happened tonight**, including events from before the `RULES_UPDATE` whose rule first reads it ⇒ we record history for every event from seq 1, independent of which rules are live. Decisions already made never change. |
| S3 | **Key match:** a past event counts only if its value at the feature's key equals the current event's value at that key (same account / customer / card / device / payee account). If the **current** event has no value at the key ⇒ the feature is **missing** (`null` in facts). A **past** event with no value at the key never counts. |
| S4 | **Window** "in the W minutes before this event (both ends included)" ⇒ past `ts ∈ [t − W·60 s, t]`, `t` = current `ts`. Since `ts` strictly increases with `seq`, earlier events always have `ts < t`. |
| S5 | "Minutes since" = **whole minutes, rounded down**: `floor((t − t_past) / 60 s)`. |
| S6 | A rule that names something the table does not define (risk score, a window the table doesn't have, e.g. failed logins in 50 minutes) reads a **missing** fact. |
| S7 | Features are only computed for events that **reach the rule engine** (step 4) — i.e. money-out events not stopped at steps 2–3. |
| S8 | "values of different types differ" (distinct counts): the distinct key is `typeof v + ":" + JSON.stringify(v)`. |
| S9 | Missing = path absent **or** value `null`. Empty string `""` is **present**. |
| S10 | All numbers are whole and may exceed 32 bits — plain JS `number` (exact to 2^53). |

Event-type groups used below:
- **OUT4** = `TRANSFER`, `MFS_CASHOUT`, `CARD_TXN`, `BILL_PAY` ("outgoing payments (transfers, MFS cash-outs, card payments or bill payments)" — always said with the four kinds).
- **MONEY_OUT** = OUT4. **MONEY_IN** = `SALARY_CREDIT`, `REMITTANCE_IN`.

---

## 1. Event fields — `event.<path>` (RL §1.5.1, §2)

Any field of the **current** event by dotted path. Absent or `null` ⇒ missing. Arrays cannot be addressed.
**Never echoed in `facts`.** Generic dotted-path lookup covers every row (and envelope fields such as `event.seq`).

| Keyword | Meaning | Present on |
|---|---|---|
| `event.type` | Event type | all |
| `event.amount` | Amount in whole Taka | money events |
| `event.account_id` | Customer's own account | money events |
| `event.customer.id` | Customer | events with `customer` |
| `event.customer.segment` | `STUDENT`, `SALARIED`, `BUSINESS`, `ELDERLY`, `EXPAT_FAMILY`, `GENERAL` | events with `customer` |
| `event.customer.age_band` | `18-25`, `26-35`, `36-45`, `46-59`, `60+` | events with `customer` |
| `event.customer.account_age_days` | Days since account opened | events with `customer` |
| `event.customer.last_active_days` | Days since last active before tonight | events with `customer` |
| `event.customer.avg_monthly_out` | Average monthly outgoing Taka | events with `customer` |
| `event.customer.home_geo` | Usual city/district | events with `customer` |
| `event.geo` | Where the event was made | `TRANSFER`, `MFS_CASHOUT`, `LOGIN` |
| `event.device_id` | Device used | `TRANSFER`, `LOGIN`, `PASSWORD_RESET` |
| `event.rail` | `NPSB`, `BEFTN`, `RTGS`, `INTERNAL` | `TRANSFER` |
| `event.memo` | Free text; may be absent or null | `TRANSFER`, `MFS_CASHOUT` |
| `event.counterparty.account_id` | Payee's account | `TRANSFER` |
| `event.counterparty.bank` | Payee's bank | `TRANSFER` |
| `event.counterparty.name` | Payee's name | `TRANSFER` |
| `event.counterparty.first_seen` | Date first paid, or null (⇒ missing) | `TRANSFER` |
| `event.agent_id` | MFS agent | `MFS_CASHOUT` |
| `event.card_id` | Card | `CARD_TXN` |
| `event.merchant.id` | Merchant | `CARD_TXN` |
| `event.merchant.category` | e.g. `GROCERY` | `CARD_TXN` |
| `event.merchant.country` | e.g. `BD` | `CARD_TXN` |
| `event.entry_mode` | `ONLINE`, `POS` | `CARD_TXN` |
| `event.biller_category` | e.g. `ELECTRICITY` | `BILL_PAY` |
| `event.source` | Who paid the salary | `SALARY_CREDIT` |
| `event.source_country` | Remittance origin | `REMITTANCE_IN` |
| `event.success` | Login worked | `LOGIN` |
| `event.old_device_id` | Device before change | `DEVICE_CHANGE` |
| `event.new_device_id` | Device after change | `DEVICE_CHANGE` |
| `event.method` | Reset method, e.g. `SMS_OTP`, `CALL_CENTER` | `PASSWORD_RESET` |
| `event.beneficiary.account_id` | Account saved as payee | `BENEFICIARY_ADD` |
| `event.beneficiary.bank` | Saved payee's bank | `BENEFICIARY_ADD` |
| `event.beneficiary.name` | Saved payee's name | `BENEFICIARY_ADD` |
| `event.ref_seq` | Seq the verdict is about | `ANALYST_VERDICT` |
| `event.verdict` | `FRAUD` or `LEGIT` | `ANALYST_VERDICT` |

> Rules only run on money-out events, so in practice `event.success`, `event.method`, … are always missing there.

---

## 2. Built-in facts (RL §1.5.2) — **echoed in `facts`**

| Keyword | Type | Exact value | Applies to | Missing when |
|---|---|---|---|---|
| `account.balance` | integer | Available balance of `account_id` **just before** this event (after steps 2–3, i.e. unchanged by them) | money-out | not money-out |
| `txn.hour` | integer | Hour on a Dhaka clock when the event happened, `0–23` = `HH` of `ts` (already `+06:00`) | money-out | not money-out |
| `txn.geo_is_home` | boolean | `event.geo === event.customer.home_geo` (exact, case-sensitive) | money-out events **that carry `geo`** = `TRANSFER`, `MFS_CASHOUT` | `CARD_TXN`, `BILL_PAY`, non-money |
| `txn.amount_pct_of_monthly_avg` | integer | `floor(amount × 100 / max(1, avg_monthly_out))` | money-out | not money-out |
| `counterparty.is_new` | boolean | `counterparty.first_seen === null` | `TRANSFER` only | every other event |
| `counterparty.first_seen_days` | integer | Calendar days in Dhaka from `first_seen` (date) to the date part of `ts` | `TRANSFER` only | `first_seen` is null; non-transfers |
| `counterparty.confirmed_fraud` | boolean | `true` iff an earlier `ANALYST_VERDICT` `FRAUD` referenced a processed `TRANSFER` whose `counterparty.account_id` equals this one (whatever we decided on it); else `false` | `TRANSFER` only | non-transfers |
| `counterparty.mins_since_beneficiary_add` | integer | `floor((t − t_add)/60 s)` for the **latest** earlier `BENEFICIARY_ADD` of the **same customer** (`customer.id`) with `beneficiary.account_id === counterparty.account_id` | `TRANSFER` only | never added; non-transfers |

---

## 3. Features — `f.<name>` (RL §2) — **echoed in `facts`**

Legend — **Agg**: `count` · `distinct(X)` = number of different values of X · `sum(amount)` (events without amount skipped) · `max(amount)` · `latest(X)` = X of the latest earlier qualifying event (missing if none, or if that event has no X) · `mins_since` = S5 from the latest earlier qualifying event.
**Cur?** = does the current event also count if it qualifies. **Empty** = value when nothing counts.

### 3.1 Windowed aggregates

| Keyword | Agg | Event types counted | Extra filter | Key | Window (min) | Cur? | Empty |
|---|---|---|---|---|---|---|---|
| `f.agents_90m` | distinct(`event.agent_id`) | `MFS_CASHOUT` | – | `account_id` | 90 | **YES** | 0 |
| `f.bills_20m` | count | `BILL_PAY` | – | `account_id` | 20 | no | 0 |
| `f.card_30m` | count | `CARD_TXN` | – | `card_id` | 30 | no | 0 |
| `f.card_cnt_5m` | count | `CARD_TXN` | – | `card_id` | 5 | no | 0 |
| `f.card_count_10m` | count | `CARD_TXN` | – | `card_id` | 10 | no | 0 |
| `f.card_max_120m` | max(amount) | `CARD_TXN` | – | `card_id` | 120 | **YES** | missing |
| `f.card_max_30m` | max(amount) | `CARD_TXN` | – | `card_id` | 30 | no | missing |
| `f.card_txn_15m` | count | `CARD_TXN` | – | `card_id` | 15 | no | 0 |
| `f.cash_count_60m` | count | `MFS_CASHOUT` | – | `customer.id` | 60 | no | 0 |
| `f.cash_max_45m` | max(amount) | `MFS_CASHOUT` | – | `account_id` | 45 | no | missing |
| `f.cashouts_10m` | count | `MFS_CASHOUT` | – | `account_id` | 10 | no | 0 |
| `f.cp_senders_30m` | distinct(`event.account_id`) | `TRANSFER` | – | `counterparty.account_id` | 30 | **YES** | 0 |
| `f.cust_amt_60m` | sum(amount) | `TRANSFER`, `LOGIN` | – (logins have no amount ⇒ skipped) | `customer.id` | 60 | no | 0 |
| `f.dev_big_60m` | count | `TRANSFER`, `MFS_CASHOUT` | `amount >= 10000` | `device_id` | 60 | no | 0 |
| `f.dev_fail_30m` | count | `LOGIN` | `success === false` | `device_id` | 30 | no | 0 |
| `f.dev_people_60m` | distinct(`event.customer.id`) | `LOGIN`, `TRANSFER` | – | `device_id` | 60 | no | 0 |
| `f.devices_60m` | distinct(`event.device_id`) | `LOGIN` | – | `customer.id` | 60 | no | 0 |
| `f.failed_25m` | count | `LOGIN` | `success === false` | `customer.id` | 25 | no | 0 |
| `f.failed_logins_20m` | count | `LOGIN` | `success === false` | `customer.id` | 20 | no | 0 |
| `f.failed_logins_30m` | count | `LOGIN` | `success === false` | `customer.id` | 30 | no | 0 |
| `f.failed_logins_45m` | count | `LOGIN` | `success === false` | `customer.id` | 45 | no | 0 |
| `f.failed_logins_60m` | count | `LOGIN` | `success === false` | `customer.id` | 60 | no | 0 |
| `f.out_cnt_60m` | count | OUT4 | – | `account_id` | 60 | no | 0 |
| `f.out_count_10m` | count | OUT4 | – | `account_id` | 10 | no | 0 |
| `f.out_count_15m` | count | OUT4 | – | `account_id` | 15 | no | 0 |
| `f.out_count_20m` | count | OUT4 | – | `account_id` | 20 | no | 0 |
| `f.out_count_25m` | count | OUT4 | – | `account_id` | 25 | no | 0 |
| `f.out_count_30m` | count | OUT4 | – | `account_id` | 30 | no | 0 |
| `f.out_new_sum_90m` | sum(amount) | `TRANSFER` | `counterparty.first_seen` missing or null | `account_id` | 90 | no | 0 |
| `f.out_sum_15m` | sum(amount) | OUT4 | – | `account_id` | 15 | no | 0 |
| `f.out_sum_30m` | sum(amount) | OUT4 | – | `account_id` | 30 | no | 0 |
| `f.out_sum_30m_inc` | sum(amount) | OUT4 | – | `account_id` | 30 | **YES** | 0 |
| `f.out_sum_60m` | sum(amount) | OUT4 | – | `account_id` | 60 | no | 0 |
| `f.out_sum_90m` | sum(amount) | OUT4 | – | `account_id` | 90 | no | 0 |
| `f.payers_60m` | distinct(`event.account_id`) | `TRANSFER` | – | `counterparty.account_id` | 60 | no | 0 |
| `f.senders_15m` | distinct(`event.account_id`) | `TRANSFER` | – | `counterparty.account_id` | 15 | **YES** | 0 |
| `f.senders_to_cp_60m` | distinct(`event.account_id`) | `TRANSFER` | – | `counterparty.account_id` | 60 | **YES** | 0 |
| `f.small_card_10m` | count | `CARD_TXN` | `amount <= 100` ("at most 100") | `card_id` | 10 | no | 0 |
| `f.tr_max_60m` | max(amount) | `TRANSFER` | – | `account_id` | 60 | no | missing |

### 3.2 Latest-value and minutes-since (whole history, no window, current never counts)

| Keyword | Agg | Event types | Extra filter | Key | Empty |
|---|---|---|---|---|---|
| `f.last_memo` | latest(`event.memo`) | `TRANSFER` | – | `account_id` | missing (none, or latest has no memo) |
| `f.last_out_memo` | latest(`event.memo`) | `TRANSFER`, `MFS_CASHOUT` | – | `account_id` | missing (none, or latest has no memo) |
| `f.last_reset_method` | latest(`event.method`) | `PASSWORD_RESET` | – | `customer.id` | missing |
| `f.new_device` | latest(`event.new_device_id`) | `DEVICE_CHANGE` | – | `customer.id` | missing |
| `f.mins_since_device_change` | mins_since | `DEVICE_CHANGE` | – | `customer.id` | missing |
| `f.mins_since_fail` | mins_since | `LOGIN` | `success === false` | `customer.id` | missing |
| `f.mins_since_login` | mins_since | `LOGIN` | `success === true` | `customer.id` | missing |
| `f.mins_since_out` | mins_since | OUT4 | – | `account_id` | missing |
| `f.mins_since_reset` | mins_since | `PASSWORD_RESET` | – | `customer.id` | missing |
| `f.mins_since_sim_swap` | mins_since | `SIM_SWAP` | – | `customer.id` | missing |

**Total: 49 feature keywords** (39 windowed + 10 latest/mins-since). `latest(memo)` takes the memo of **the latest** qualifying event; if *that* event has no memo the feature is missing even if an older one had one.

### 3.3 The six features that INCLUDE the current event

`f.agents_90m`, `f.card_max_120m`, `f.cp_senders_30m`, `f.out_sum_30m_inc`, `f.senders_15m`, `f.senders_to_cp_60m`.
"Qualifies" = the current event is of a counted type and passes the filter (window always contains `t`).
Example: on a `TRANSFER`, `f.agents_90m` counts only earlier cash-outs (the transfer is not an `MFS_CASHOUT`).

### 3.4 Traps — keywords that must NOT be collapsed

| Look-alikes | Only difference |
|---|---|
| `f.card_cnt_5m` / `f.card_count_10m` / `f.card_txn_15m` / `f.card_30m` | window 5 / 10 / 15 / 30 (all count, same card, exclude current) |
| `f.card_max_30m` / `f.card_max_120m` | window **and** include-current |
| `f.small_card_10m` vs `f.card_count_10m` | `amount <= 100` filter |
| `f.failed_25m` vs `f.failed_logins_{20,30,45,60}m` | window only (25 has its own name) |
| `f.out_cnt_60m` vs `f.out_count_{10,15,20,25,30}m` | window only (60 has its own name) |
| `f.out_sum_30m` vs `f.out_sum_30m_inc` | include-current |
| `f.payers_60m` vs `f.senders_to_cp_60m` | include-current (both distinct senders to same payee, 60 min) |
| `f.senders_15m` / `f.cp_senders_30m` / `f.senders_to_cp_60m` | window (all include current) |
| `f.cash_count_60m` (key **customer**) vs `f.cashouts_10m` (key **account**) | key and window |
| `f.last_memo` (TRANSFER) vs `f.last_out_memo` (TRANSFER + MFS_CASHOUT) | event types |
| `f.out_new_sum_90m` vs `f.out_sum_90m` | TRANSFER only + payee-new filter |
| Undefined windows (e.g. `out_count_12m`, `failed_logins_50m`, `out_sum_45m`) | **not keywords ⇒ missing**, never round to a near window |

### 3.5 Key availability on the current money-out event (⇒ missing features)

| Current event | `account_id` | `customer.id` | `card_id` | `device_id` | `counterparty.account_id` |
|---|---|---|---|---|---|
| `TRANSFER` | ✔ | ✔ | **missing** | ✔ | ✔ |
| `MFS_CASHOUT` | ✔ | ✔ | **missing** | **missing** | **missing** |
| `CARD_TXN` | ✔ | ✔ | ✔ | **missing** | **missing** |
| `BILL_PAY` | ✔ | ✔ | **missing** | **missing** | **missing** |

Past events lacking the key never count: e.g. `MFS_CASHOUT` has no `device_id`, so it never counts in `f.dev_big_60m` even though the type is listed; `LOGIN` has no `account_id`.

---

## 4. Outcome words (RL §1.7, §2)

| Keyword | Said as |
|---|---|
| `APPROVE` | "approve" |
| `HOLD` | "hold" (optionally "for the analysts") |
| `DECLINE` | "decline" |
| `ACCOUNT_TAKEOVER` | "account takeover" |
| `MULE_ACTIVITY` | "mule activity" |
| `SOCIAL_ENGINEERING_SCAM` | "social engineering scam" |
| `CARD_TESTING` | "card testing" |
| `DORMANT_REACTIVATION` | "dormant reactivation" |
| `NONE` | "no fraud reason" |
| freeze | "freeze the account" |
| stop | "don't check any further rules" |
| continue | "keep checking the rest" |
