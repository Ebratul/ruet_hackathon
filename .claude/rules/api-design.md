---
paths:
  - "src/app.ts"
  - "src/middlewares/**"
  - "src/modules/decide/**"
  - "src/modules/validation/**"
  - "src/modules/sequencer/**"
---
# API design rules

The contract is `docs/api-contract.md` — do not re-specify it here. Constraints: C10–C23.

- Body is read as **raw text for any content type** and parsed by us; never rely on the framework's JSON parser (its error body has the wrong shape).
- Every response is JSON with an explicit status. Error body is exactly `{"error":"<CODE>"}`.
- Response key order (for byte-identical replay and readable diffs): `decision, reason_codes, matched_rules, actions, balance_after?, facts?, explanation?`.
- Store the **serialized** response (status + body string) per seq; replay sends those exact bytes (C15).
- Validation returns the single first problem found, in the order of `api-contract.md §5.1`.
- `null` is valid only for `memo` and `counterparty.first_seen`; everywhere else `null` ⇒ `MISSING_FIELD`.
- Unknown extra fields are ignored for logic but kept for payload comparison (except `received_at`, see AMBIGUITY A4).
- 422 is returned only for `SESSION_START` / `RULES_UPDATE` structural compile failures and is stored like a response.
