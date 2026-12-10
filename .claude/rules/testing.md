---
paths:
  - "tests/**"
---
# Testing rules

- **Oracle:** `tests/fixtures/night0.json` (copy of `Night_Watch_Night_0.json`). The harness `tests/harness/night0.ts` replays it against `BASE_URL`, honouring `waves` (ooo blocks sent concurrently in file order with a small stagger), and compares status + every body field + each `facts` key separately. Prints mismatches, `passed/total`, p50/max latency.
- Run the harness after every phase, **against the deployed URL** as well as localhost. Record results in `docs/test-report.md`.
- TDD for pure modules (`evaluate`, `feature-engine`, `builtin-facts`, `compile`, `time`): write the failing test from the docs first.
- Never special-case Night 0 data in `src/`. Tests use their own session ids, accounts and thresholds.
- Feature tests: boundary at exactly W minutes (included), W minutes + 1 s (excluded), include-current rows, missing key ⇒ `undefined`.
- Adversarial families to cover: see the checklist in `docs/test-report.md`.
- Tests must be deterministic: no reliance on wall-clock except the sequencer's gap timer (use small `gap_timeout_ms` or fake timers).
