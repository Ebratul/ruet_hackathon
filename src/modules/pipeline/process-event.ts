// Processes ONE event of a night, in seq order. Fully synchronous (C1): no await anywhere here.
// Computes the whole response first, then mutates state in one place (step 7).
import { ACK_BODY, MONEY_IN_TYPES, MONEY_OUT_TYPES, type Decision } from '../../config/constants.js';
import { errorBody } from '../../utils/http-error.js';
import { getPath } from '../../utils/path.js';
import { parseTimestamp } from '../../utils/time.js';
import { makeFactLookup } from '../facts/fact-lookup.js';
import {
  availableBalance, credit, debit, freeze, isFrozen, reserve, resolveHold, takeHoldCapacity,
} from '../ledger/ledger.js';
import { CompileError, compileRuleset } from '../rules/compile.js';
import { runRuleset } from '../rules/evaluate.js';
import type { HistoryEvent, Session } from '../session/session.js';
import { explain } from './explanation.js';

export interface Outcome {
  status: number;
  body: string;
}

const ACK: Outcome = { status: 200, body: ACK_BODY };

interface MoneyBody {
  decision: Decision;
  reason_codes: string[];
  matched_rules: string[];
  actions: Array<{ type: 'FREEZE'; account_id: string }>;
  balance_after: number;
  facts?: Record<string, unknown>;
  explanation: string;
}

function respond(b: MoneyBody): Outcome {
  // Key order fixed by api-design rules: decision, reason_codes, matched_rules, actions, balance_after, facts, explanation.
  return { status: 200, body: JSON.stringify(b) };
}

/** Compiles a ruleset; on failure returns null (caller answers 422). */
function tryCompile(raw: unknown): ReturnType<typeof compileRuleset> | null {
  try {
    return compileRuleset(raw as Record<string, unknown>);
  } catch (err) {
    if (err instanceof CompileError) {
      console.warn('[compile] failed:', err.message);
      return null;
    }
    console.error('[compile] crashed:', err);
    return null;
  }
}

export function processEvent(s: Session, event: Record<string, unknown>): Outcome {
  const type = event.type as string;
  const seq = event.seq as number;
  const cur: HistoryEvent = { seq, type, t: parseTimestamp(event.ts)!.epochSec, event };
  const outcome = decide(s, cur);
  s.history.push(cur); // every processed event is history, whatever it got (RL §1.6 item 1)
  return outcome;
}

function decide(s: Session, cur: HistoryEvent): Outcome {
  const e = cur.event;
  switch (cur.type) {
    case 'SESSION_START': {
      // The session (accounts, default) already exists; only the compile result decides the answer.
      const compiled = tryCompile((e.config as Record<string, unknown>).rules);
      if (compiled === null) return { status: 422, body: errorBody('COMPILATION_FAILED') };
      s.ruleset = compiled;
      return ACK;
    }
    case 'RULES_UPDATE': {
      const compiled = tryCompile(e.rules);
      if (compiled === null) return { status: 422, body: errorBody('COMPILATION_FAILED') };
      s.ruleset = compiled;
      return ACK;
    }
    case 'SESSION_END':
      s.endedAt = performance.now();
      return ACK;
    case 'ANALYST_VERDICT':
      applyVerdict(s, e.ref_seq as number, e.verdict as string);
      return ACK;
    default:
      if (MONEY_IN_TYPES.has(cur.type)) return moneyIn(s, cur);
      if (MONEY_OUT_TYPES.has(cur.type)) return moneyOut(s, cur);
      return ACK;
  }
}

function applyVerdict(s: Session, refSeq: number, verdict: string): void {
  resolveHold(s, refSeq, verdict);
  if (verdict !== 'FRAUD') return;
  const ref = s.history.find((h) => h.seq === refSeq);
  if (ref !== undefined && ref.type === 'TRANSFER') {
    const payee = getPath(ref.event, 'counterparty.account_id');
    if (typeof payee === 'string') s.confirmedFraudPayees.add(payee);
  }
}

function moneyIn(s: Session, cur: HistoryEvent): Outcome {
  const account = cur.event.account_id as string;
  const amount = cur.event.amount as number;
  credit(s, account, amount); // step 1: always credited, even into a frozen account
  return respond({
    decision: 'APPROVE', reason_codes: ['NONE'], matched_rules: [], actions: [],
    balance_after: availableBalance(s, account),
    explanation: `${cur.type} of ${amount} Taka credited to ${account}; incoming money is always approved and no rules are evaluated.`,
  });
}

function moneyOut(s: Session, cur: HistoryEvent): Outcome {
  const e = cur.event;
  const account = e.account_id as string;
  const amount = e.amount as number;
  const before = availableBalance(s, account);

  // Step 2 — frozen account.
  if (isFrozen(s, account)) {
    return respond({
      decision: 'DECLINE', reason_codes: ['ACCOUNT_FROZEN'], matched_rules: [], actions: [],
      balance_after: before, explanation: `DECLINE: account ${account} is frozen; rules were not evaluated.`,
    });
  }
  // Step 3 — funds.
  if (before < amount) {
    return respond({
      decision: 'DECLINE', reason_codes: ['INSUFFICIENT_FUNDS'], matched_rules: [], actions: [],
      balance_after: before,
      explanation: `DECLINE: available balance ${before} is lower than the amount ${amount}; rules were not evaluated.`,
    });
  }

  // Step 4 — rule engine.
  const lookup = makeFactLookup(s, cur, before);
  const result = runRuleset(s.ruleset, lookup);
  const facts: Record<string, unknown> = {};
  for (const k of s.ruleset.factKeys) facts[k] = lookup(k) ?? null;

  let decision = result.decision;
  let reasons = result.reasonCodes;
  // Step 5 — hold capacity (by the Dhaka clock hour of the held event's ts).
  if (decision === 'HOLD' && !takeHoldCapacity(s, parseTimestamp(e.ts)!.hourKey)) {
    decision = 'APPROVE';
    reasons = ['HOLD_CAPACITY_EXCEEDED'];
  }
  // Step 6 — freeze.
  const doFreeze = decision === 'DECLINE' && result.freeze;
  const actions = doFreeze ? [{ type: 'FREEZE' as const, account_id: account }] : [];

  // Step 7 — apply the money effect.
  const internalTo = e.rail === 'INTERNAL' ? (getPath(e, 'counterparty.account_id') as string) : null;
  if (decision === 'APPROVE') {
    debit(s, account, amount);
    if (internalTo !== null) credit(s, internalTo, amount);
  } else if (decision === 'HOLD') {
    reserve(s, cur.seq, account, amount, internalTo);
  }
  if (doFreeze) freeze(s, account);

  return respond({
    decision, reason_codes: reasons, matched_rules: result.matchedRules, actions,
    balance_after: availableBalance(s, account), facts,
    explanation: explain(decision, reasons, result.matchedRules, facts, doFreeze),
  });
}
