# Night Watch: Byte City Bank's real-time rule engine

Submission for **Byte City AI Hackathon, Mission 01** (RUET CSE Fest 2K27).

One HTTPS service with two endpoints:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | `200 {"status":"ok"}` |
| `POST` | `/decide` | Takes one night event and returns one decision (ACK / APPROVE / HOLD / DECLINE), or a 400/409/422 error |

For each night, the service puts events in `seq` order. It buffers out-of-order deliveries and gives up on lost
ones after `gap_timeout_ms`. It keeps the night's ledger (balances, holds, freezes, history) in memory. It
compiles the risk desk's **spoken-English rules** into exact condition trees, evaluates them, and answers in
the same HTTP response.

> Status: **Phase 0, analysis complete.** Implementation follows `docs/implementation-plan.md`.

## Documentation
- [docs/problem-analysis.md](docs/problem-analysis.md): the problem, a Night 0 walk-through, scoring strategy and risks
- [docs/api-contract.md](docs/api-contract.md): the full API contract, including ambiguities and the readings we chose
- [docs/KEYWORDS.md](docs/KEYWORDS.md): every fact and feature keyword
- [docs/RULE-LANGUAGE.md](docs/RULE-LANGUAGE.md): the rule language and the compiler design
- [docs/implementation-plan.md](docs/implementation-plan.md): build order
- [docs/test-report.md](docs/test-report.md): test results for each phase

## Tech stack
TypeScript · Node.js 24 · Express 5 · Vitest · tsx. Single process, in-memory state, no database.
_(Setup and run instructions, example requests, the full list of libraries and the deployed URL will be added as the work lands.)_

## AI tools used
- **Claude Code** (model: Claude Opus 5.5): spec analysis, documentation, implementation, tests and review,
  directed and reviewed by the team. Its project instructions are in `CLAUDE.md` and `.claude/`.
