# Night Watch: Byte City Bank's real-time rule engine

Submission for **Byte City AI Hackathon, Mission 01** (RUET CSE Fest 2K27).

Night Watch is one HTTPS service. For every event of a simulated banking night it:
1. puts the event in its place in the night's `seq` order. Out-of-order deliveries are buffered, and a lost event's slot is given up after `gap_timeout_ms`.
2. keeps that night's bank state in memory: balances, holds, freezes and the full history.
3. compiles the risk desk's **spoken-English rules** into exact condition trees and evaluates them.
4. returns the one correct JSON response synchronously.

**Base URL:** https://nightwatch.82-112-237-249.sslip.io (`GET /health`, `POST /decide`)

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | `200 {"status":"ok"}` |
| `POST` | `/decide` | One event in, one decision out (`ACK` / `APPROVE` / `HOLD` / `DECLINE`), or a `400`/`409` error |

Example request (seq 6 of the practice night):
```bash
curl -s -X POST "$BASE_URL/decide" -H 'content-type: application/json' -d '{
  "session_id":"S-014","seq":6,"type":"TRANSFER",
  "ts":"2026-12-10T23:20:00+06:00","received_at":"2026-12-10T23:20:03+06:00",
  "customer":{"id":"C-113","segment":"SALARIED","age_band":"26-35","account_age_days":1460,
              "last_active_days":1,"avg_monthly_out":30000,"home_geo":"Rajshahi"},
  "account_id":"A-113","amount":15000,"rail":"NPSB","device_id":"D-ff02","geo":"Dhaka",
  "counterparty":{"account_id":"X-771","bank":"Eastern Bank","name":"Rakib Traders","first_seen":null},
  "memo":"invest bonus"}'
```
Response:
```json
{"decision":"HOLD","reason_codes":["ACCOUNT_TAKEOVER"],"matched_rules":["R-ATO-03"],"actions":[],
 "balance_after":65000,
 "facts":{"f.mins_since_sim_swap":15,"counterparty.is_new":true,"f.out_count_10m":0,"f.failed_logins_45m":2},
 "explanation":"HOLD by R-ATO-03 (ACCOUNT_TAKEOVER); facts: ..."}
```
Errors are `{"error":"<CODE>"}`: `400` `MALFORMED_JSON` · `MISSING_FIELD` · `INVALID_FIELD` · `UNKNOWN_TYPE` · `UNKNOWN_SESSION` · `UNKNOWN_ACCOUNT`, `409` `PAYLOAD_MISMATCH` · `STALE_SEQ`.

## How it works

```
POST /decide → raw body → JSON object? → validate (400s) → session (per session_id)
            → sequencer: wait for this seq's turn (buffer, gap timeout, duplicates, STALE_SEQ)
            → process-event (fully synchronous): money-in → frozen → funds → rules → hold capacity
              → freeze → apply money effect → store the response under its seq
```

- **Rules in English → trees.** A deterministic compiler, with no LLM at runtime. It removes the outcome phrases (decision, reason, freeze, stop) and parses the grouping ("both … and …", "either … or …", "all of these: …", "it is not the case that …") with a backtracking, cost-minimising splitter. It resolves each subject to a keyword of the published keyword table by *signature* (aggregate, event types, key, window, whether the current event counts, filter). Anything the table does not define becomes a *missing* fact, as the rule language requires.
- **Features** are 49 declarative rows (`src/modules/features/feature-table.ts`) evaluated by one generic engine over the night's history.
- **Concurrency.** One Node.js process. The money critical section contains no `await`, so concurrent requests can never overdraw an account.
- **Idempotency.** Every response is stored as the exact bytes sent, and a duplicate gets those bytes back.

Full analysis and design: [docs/problem-analysis.md](docs/problem-analysis.md) · [docs/api-contract.md](docs/api-contract.md) (including the ambiguities and the readings we chose) · [docs/KEYWORDS.md](docs/KEYWORDS.md) · [docs/RULE-LANGUAGE.md](docs/RULE-LANGUAGE.md) · [docs/implementation-plan.md](docs/implementation-plan.md) · [docs/test-report.md](docs/test-report.md)

## Run locally

Requires Node.js 22 or newer (developed on 24).
```bash
npm ci
npm run dev                                         # http://localhost:3000 (tsx watch)
npm test                                            # unit + adversarial tests (vitest)
BASE_URL=http://localhost:3000 npm run harness      # replay the Night 0 oracle, print passed/total
npm run build && npm start                          # production build: node dist/server.js
```

## Deploy (single always-on VPS)

`deploy/setup.sh` installs Node 24, builds the app, runs it as **one** systemd service and puts Caddy in front for automatic HTTPS:
```bash
sudo bash deploy/setup.sh your.domain.com   # or leave the domain off to use <ip>.sslip.io
```
`deploy/update.sh` redeploys the latest `main`. It refuses to run during the evaluation window, because a restart wipes the in-memory nights.

## Project layout
```
src/app.ts, src/server.ts            Express app and the single-process server
src/middlewares/                     raw JSON body → MALFORMED_JSON, JSON-only 404/405/errors
src/modules/validation/              400 checks
src/modules/session/                 per-night state + store with eviction
src/modules/sequencer/               ordering, gap timeout, duplicates
src/modules/pipeline/                synchronous decision pipeline, explanations
src/modules/ledger/                  available balance, holds, capacity, freezes
src/modules/facts/, features/        built-in facts, 49-row feature table + engine
src/modules/rules/                   compiler (outcome, grouping, leaves, subject resolver) + evaluator
tests/harness/night0.ts              Night 0 oracle replay   ·   tests/unit/, tests/adversarial/
```

## Libraries used (all open source)

| Library | Version | Use |
|---|---|---|
| [Express](https://expressjs.com) | 5.3.0 | HTTP server (runtime dependency) |
| [TypeScript](https://www.typescriptlang.org) | 7.0.2 | Language and compiler (dev) |
| [tsx](https://github.com/privatenumber/tsx) | 4.23.15 | Run TypeScript in development and for the harness (dev) |
| [Vitest](https://vitest.dev) | 5.1.2 | Tests (dev) |
| `@types/express`, `@types/node` | 5.0.6, 26.6.12 | Type definitions (dev) |
| [Caddy](https://caddyserver.com) | stable | HTTPS reverse proxy on the VPS (deployment only) |

Node.js built-ins used: `node:http` (through Express), `node:crypto` (ruleset cache hash), `node:fs` (tests).

## AI tools used

- **Claude Code** with the model **Claude Opus 5.5** (Anthropic): analysis of the problem statement and rule language, the documentation in `docs/`, implementation, tests and code review. The team directed and reviewed the work. Claude Code's project instructions are in `CLAUDE.md` and `.claude/` (rules, specialist agent definitions, skills and hook scripts).
- No AI model is called by the running service. Rule compilation is deterministic code.
