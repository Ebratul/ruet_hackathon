---
name: api-testing
description: Run and extend the Night Watch test suite — Night 0 oracle harness, unit tests and adversarial hidden-test scenarios — locally or against the deployed URL, and record results. Use at the end of every phase and before submission.
---
# API testing

Commands (defined in `package.json` in Phase 1):
- `npm test` — vitest unit + adversarial suites.
- `BASE_URL=http://localhost:3000 npm run harness` — Night 0 oracle replay.
- `BASE_URL=https://<deployed> npm run harness` — same against production.

Steps:
1. Start the server (`npm run dev`) if testing locally.
2. Run the harness; capture `passed/total`, every mismatch line, p50/max latency.
3. Run `npm test`; capture failures.
4. For each failure: is the expectation justified by a doc line? If yes → bug (hand to `api-development`); if no → fix the test.
5. Add missing families from the checklist in `docs/test-report.md` (concurrency 30, isolation, idempotency after update, drops + STALE_SEQ, every 400, operator edge cases, feature boundaries, capacity, verdicts, freeze).
6. Update the phase row and checklist in `docs/test-report.md`.
