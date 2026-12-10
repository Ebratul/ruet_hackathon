# Data & state rules (no database)

Constraints: C2, C3, C14, C26–C32. There is **no database** — all state is in memory in one process.

Per-session `Session` holds exactly:
| Field | Purpose |
|---|---|
| `config` | night_start/end, `holdCapacityPerHour`, `gapTimeoutMs`, account list |
| `available: Map<accountId, number>` | available balance (opening − debits − open holds + credits) |
| `frozen: Set<accountId>` | permanent freezes |
| `holds: Map<seq, {accountId, amount, open, internalTo?}>` | open/closed reservations |
| `holdsUsed: Map<"YYYY-MM-DDTHH", number>` | final HOLDs per Dhaka hour, never decremented |
| `confirmedFraudPayees: Set<accountId>` | payees of FRAUD-verdict transfers |
| `history: ProcessedEvent[]` | every processed event in seq order (feature input) |
| `responses: Map<seq, {status, body, payloadKey}>` | idempotent replay |
| `ruleset` | live compiled ruleset (or "no rules" after a failed SESSION_START) |
| sequencer fields | `nextSeq`, buffer, `givenUp`, gap timer |

- Never share any of these between sessions. Same account ids in two nights are two different accounts.
- Evict a session ≥ 30 min after its `SESSION_END` was processed (AMBIGUITY A9). A restart loses state — hosting must not restart.
- Money effects are applied only in pipeline step 7 / verdict handling, never elsewhere.
