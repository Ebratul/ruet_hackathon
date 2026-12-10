import type { CompiledRuleset } from '../rules/types.js';

/** One processed event, as the feature engine sees it (history, RL §1.6 item 1). */
export interface HistoryEvent {
  seq: number;
  type: string;
  /** ts as epoch seconds. */
  t: number;
  event: Record<string, unknown>;
}

export interface Hold {
  accountId: string;
  amount: number;
  open: boolean;
  /** Receiving A- account of a held INTERNAL transfer (credited on LEGIT). */
  internalTo: string | null;
}

/** A response exactly as sent: replayed byte-for-byte for duplicates (C15). */
export interface StoredResponse {
  status: number;
  body: string;
  payloadKey: string;
}

export interface PendingEvent {
  event: Record<string, unknown>;
  payloadKey: string;
  waiters: Array<(r: StoredResponse) => void>;
  /** Monotonic arrival time (ms), used only to time the gap wait — never by rules (C5). */
  arrivedAt: number;
}

export interface Session {
  id: string;
  holdCapacityPerHour: number;
  gapTimeoutMs: number;
  accounts: Set<string>;
  available: Map<string, number>;
  frozen: Set<string>;
  holds: Map<number, Hold>;
  holdsUsed: Map<string, number>;
  confirmedFraudPayees: Set<string>;
  history: HistoryEvent[];
  ruleset: CompiledRuleset;
  responses: Map<number, StoredResponse>;
  // sequencer
  nextSeq: number;
  buffer: Map<number, PendingEvent>;
  gapTimer: NodeJS.Timeout | null;
  /** performance.now() when SESSION_END was processed (for eviction only, never graded). */
  endedAt: number | null;
  /** performance.now() of the latest request (eviction only). */
  lastActivity: number;
}

export function createSession(
  id: string,
  config: Record<string, unknown>,
  ruleset: CompiledRuleset,
): Session {
  const accounts = config.accounts as Array<{ account_id: string; balance: number }>;
  return {
    id,
    holdCapacityPerHour: config.hold_capacity_per_hour as number,
    gapTimeoutMs: config.gap_timeout_ms as number,
    accounts: new Set(accounts.map((a) => a.account_id)),
    available: new Map(accounts.map((a) => [a.account_id, a.balance])),
    frozen: new Set(),
    holds: new Map(),
    holdsUsed: new Map(),
    confirmedFraudPayees: new Set(),
    history: [],
    ruleset,
    responses: new Map(),
    nextSeq: 1,
    buffer: new Map(),
    gapTimer: null,
    endedAt: null,
    lastActivity: performance.now(),
  };
}
