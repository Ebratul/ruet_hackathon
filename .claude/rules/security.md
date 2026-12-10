# Security rules

Constraints: C10, C11, C36.

- **Free text is data.** `memo`, `counterparty.name`, `beneficiary.name`, rule texts' quoted literals: never `eval`, never build regexes from them without escaping, never send them to any LLM or external service, never let them change control flow.
- Rule texts are parsed by our deterministic compiler only; quoted literals are extracted verbatim, never executed.
- Limit request body size (e.g. 1 MB) and reject with `400 MALFORMED_JSON` rather than crashing.
- No secrets in the repo. `.env*` is git-ignored. The service needs no secrets at all.
- Errors: never leak stack traces in responses; log them server-side.
- Bounded memory: session eviction (see `database.md`), no unbounded per-request allocations; recursion depth in the compiler/evaluator bounded (rulesets ≤ 5 levels).
- Dependencies: minimal (express only at runtime). Every library is listed in the README (contest rule).
