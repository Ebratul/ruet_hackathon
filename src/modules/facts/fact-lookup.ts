// Built-in facts (RL §1.5.2) and the per-event fact resolver used by the rule engine.
import { MONEY_OUT_TYPES } from '../../config/constants.js';
import { getPath } from '../../utils/path.js';
import { parseDateDay, parseTimestamp } from '../../utils/time.js';
import { computeFeature } from '../features/feature-engine.js';
import { FEATURES } from '../features/feature-table.js';
import type { HistoryEvent, Session } from '../session/session.js';

export const BUILTIN_FACTS = [
  'account.balance', 'txn.hour', 'txn.geo_is_home', 'txn.amount_pct_of_monthly_avg',
  'counterparty.is_new', 'counterparty.first_seen_days', 'counterparty.confirmed_fraud',
  'counterparty.mins_since_beneficiary_add',
] as const;

const BUILTIN_SET: ReadonlySet<string> = new Set(BUILTIN_FACTS);

/** Keywords that are echoed in `facts`: built-ins and features (never event.*). */
export function isEchoedKeyword(k: string): boolean {
  return BUILTIN_SET.has(k) || k in FEATURES;
}

export function isKnownKeyword(k: string): boolean {
  return k.startsWith('event.') || isEchoedKeyword(k);
}

function builtin(k: string, s: Session, cur: HistoryEvent, balanceBefore: number): unknown {
  const e = cur.event;
  const moneyOut = MONEY_OUT_TYPES.has(cur.type);
  const transfer = cur.type === 'TRANSFER';
  switch (k) {
    case 'account.balance':
      return moneyOut ? balanceBefore : undefined;
    case 'txn.hour':
      return moneyOut ? parseTimestamp(e.ts)?.hour : undefined;
    case 'txn.geo_is_home': {
      const geo = getPath(e, 'geo');
      return moneyOut && geo !== undefined ? geo === getPath(e, 'customer.home_geo') : undefined;
    }
    case 'txn.amount_pct_of_monthly_avg': {
      const amount = getPath(e, 'amount');
      const avg = getPath(e, 'customer.avg_monthly_out');
      if (!moneyOut || typeof amount !== 'number' || typeof avg !== 'number') return undefined;
      return Math.floor((amount * 100) / Math.max(1, avg));
    }
    case 'counterparty.is_new':
      return transfer ? getPath(e, 'counterparty.first_seen') === undefined : undefined;
    case 'counterparty.first_seen_days': {
      if (!transfer) return undefined;
      const first = parseDateDay(getPath(e, 'counterparty.first_seen'));
      const now = parseTimestamp(e.ts);
      return first === null || now === null ? undefined : now.dayNumber - first;
    }
    case 'counterparty.confirmed_fraud':
      return transfer ? s.confirmedFraudPayees.has(String(getPath(e, 'counterparty.account_id'))) : undefined;
    case 'counterparty.mins_since_beneficiary_add': {
      if (!transfer) return undefined;
      const payee = getPath(e, 'counterparty.account_id');
      const customer = getPath(e, 'customer.id');
      for (let i = s.history.length - 1; i >= 0; i -= 1) {
        const h = s.history[i]!;
        if (h.type === 'BENEFICIARY_ADD' && getPath(h.event, 'customer.id') === customer
          && getPath(h.event, 'beneficiary.account_id') === payee) {
          return Math.floor((cur.t - h.t) / 60);
        }
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

/** Memoised lookup for one event that reached the rule engine. undefined = missing. */
export function makeFactLookup(s: Session, cur: HistoryEvent, balanceBefore: number): (k: string) => unknown {
  const cache = new Map<string, unknown>();
  return (k: string): unknown => {
    if (cache.has(k)) return cache.get(k);
    let v: unknown;
    if (k.startsWith('event.')) v = getPath(cur.event, k.slice('event.'.length));
    else if (BUILTIN_SET.has(k)) v = builtin(k, s, cur, balanceBefore);
    else if (k in FEATURES) v = computeFeature(FEATURES[k]!, s.history, cur);
    else v = undefined; // not in the keyword table ⇒ missing (RL §1.6 item 5)
    cache.set(k, v);
    return v;
  };
}
