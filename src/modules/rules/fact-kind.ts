// The value type each keyword holds (docs/KEYWORDS.md). Used by the compiler only to spot misparses:
// "greater than"/"at least" on a text or yes/no fact is never what the desk meant.
import { FEATURES } from '../features/feature-table.js';

export type FactKind = 'number' | 'string' | 'boolean' | 'unknown';

const NUMBER_FACTS = new Set([
  'event.amount', 'event.customer.account_age_days', 'event.customer.last_active_days', 'event.customer.avg_monthly_out',
  'event.seq', 'event.ref_seq',
  'account.balance', 'txn.hour', 'txn.amount_pct_of_monthly_avg',
  'counterparty.first_seen_days', 'counterparty.mins_since_beneficiary_add',
]);
const BOOLEAN_FACTS = new Set(['event.success', 'counterparty.is_new', 'counterparty.confirmed_fraud', 'txn.geo_is_home']);

export function factKind(fact: string): FactKind {
  if (NUMBER_FACTS.has(fact)) return 'number';
  if (BOOLEAN_FACTS.has(fact)) return 'boolean';
  const f = FEATURES[fact];
  if (f !== undefined) return f.agg === 'latest' ? 'string' : 'number';
  if (fact.startsWith('event.')) return 'string';
  return 'unknown';
}
